package com.applebatch.activator.usb

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbManager
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.applebatch.activator.MainActivity
import com.applebatch.activator.config.AppPrefsStore
import com.applebatch.activator.config.AutomationConfig
import com.applebatch.activator.model.ActivationResultCode
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.DeviceStatus
import com.applebatch.activator.model.NativeDeviceInfoPayload
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.model.RecoveryDeviceInfo
import com.applebatch.activator.nativebridge.AppleNativeBridge
import com.applebatch.activator.nativebridge.CertBundleExporter
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.io.File
import java.util.ArrayDeque
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/**
 * Foreground Service responsável pela camada Android USB Host multi-dispositivo (sem root):
 *  - Filtra exclusivamente dispositivos Apple (Vendor ID 0x05AC) em modo Normal, Recovery (0x1281) e DFU (0x1227).
 *  - Gerencia fila serializada de pedidos `UsbManager.requestPermission` para Hubs USB-C energizados.
 *  - Executa automação estilo 3uTools: Auto-Pair (confiança automática), Auto-Activate, Skip Setup Assistant
 *    e disparo de eventos Auto-Sync ERP.
 */
class AppleUsbService : Service() {

    companion object {
        const val APPLE_VENDOR_ID = 0x05AC
        const val SAMSUNG_VENDOR_ID = 0x04E8
        private val SAMSUNG_ODIN_PIDS = setOf(0x685D, 0x6601, 0x68C3)
        private const val PID_RECOVERY = 0x1281
        private const val PID_DFU = 0x1227
        private const val PID_WTF = 0x1280
        private const val PID_MUX_RANGE_LOW = 0x1290
        private const val PID_MUX_RANGE_HIGH = 0x12AF

        const val ACTION_USB_PERMISSION = "com.applebatch.activator.USB_PERMISSION"
        private const val NOTIFICATION_CHANNEL_ID = "apple_usb_hub_channel"
        private const val NOTIFICATION_ID = 1001

        private val USB_PATH_REGEX = Regex("""/dev/bus/usb/(\d+)/(\d+)""")

        fun isSamsungDownloadMode(device: UsbDevice): Boolean =
            device.vendorId == SAMSUNG_VENDOR_ID && device.productId in SAMSUNG_ODIN_PIDS
    }

    /**
     * Sessão isolada de um único iPhone na camada Kotlin.
     * Mantém a referência forte a `UsbDeviceConnection` viva enquanto o C++ usa o FD.
     */
    private data class ActiveUsbSession(
        val usbDeviceName: String,
        val device: UsbDevice,
        val connection: UsbDeviceConnection,
        val fileDescriptor: Int,
        val busNum: Int,
        val devAddr: Int,
        val udid: String
    )

    private data class ActiveRecoverySession(
        val usbDeviceName: String,
        val device: UsbDevice,
        val connection: UsbDeviceConnection,
        val fileDescriptor: Int,
        val busNum: Int,
        val devAddr: Int,
        val info: RecoveryDeviceInfo
    )

    private data class ActiveAndroidSession(
        val usbDeviceName: String,
        val device: UsbDevice,
        val connection: UsbDeviceConnection,
        val fileDescriptor: Int,
        val busNum: Int,
        val devAddr: Int,
        val info: AndroidDeviceInfo
    )

    private data class ActiveOdinSession(
        val usbDeviceName: String,
        val device: UsbDevice,
        val connection: UsbDeviceConnection,
        val fileDescriptor: Int,
        val busNum: Int,
        val devAddr: Int
    )

    inner class LocalBinder : Binder() {
        fun getService(): AppleUsbService = this@AppleUsbService
    }

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val jsonParser = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private lateinit var usbManager: UsbManager
    private var wakeLock: PowerManager.WakeLock? = null

    // Pools isolados indexados por usbDeviceName, UDID e fileDescriptor
    private val sessionsByDeviceName = ConcurrentHashMap<String, ActiveUsbSession>()
    private val sessionsByUdid = ConcurrentHashMap<String, ActiveUsbSession>()
    private val sessionsByFd = ConcurrentHashMap<Int, ActiveUsbSession>()
    private val recoverySessionsByDeviceName = ConcurrentHashMap<String, ActiveRecoverySession>()
    private val androidSessionsByDeviceName = ConcurrentHashMap<String, ActiveAndroidSession>()
    private val odinSessionsByDeviceName = ConcurrentHashMap<String, ActiveOdinSession>()

    // Controle de automação por UDID (Auto-Pair & Auto-Activate)
    private val autoPairJobsByUdid = ConcurrentHashMap<String, Job>()
    private val autoActivatedUdids: MutableSet<String> = Collections.newSetFromMap(ConcurrentHashMap())

    // Fila serializada de permissão USB para Hubs multi-porta
    private val permissionMutex = Mutex()
    private val pendingPermissionQueue = ArrayDeque<UsbDevice>()
    private val queuedDeviceNames = HashSet<String>()
    private var currentPermissionRequestDevice: String? = null

    private val _devices = MutableStateFlow<Map<String, AppleDeviceUiState>>(emptyMap())
    val devices: StateFlow<Map<String, AppleDeviceUiState>> = _devices.asStateFlow()

    private val _nativeReady = MutableStateFlow(false)
    val nativeReady: StateFlow<Boolean> = _nativeReady.asStateFlow()

    private val _automationConfig = MutableStateFlow(AutomationConfig())
    val automationConfig: StateFlow<AutomationConfig> = _automationConfig.asStateFlow()

    // Eventos (udid, eventName) para sincronização automática com ERP quando habilitada
    private val _erpAutoSyncEvents = MutableSharedFlow<Pair<String, String>>(extraBufferCapacity = 32)
    val erpAutoSyncEvents: SharedFlow<Pair<String, String>> = _erpAutoSyncEvents.asSharedFlow()

    private var receiversRegistered = false
    @Volatile
    private var isForegroundActive = false

    private fun isSupportedVendor(vendorId: Int): Boolean =
        vendorId == APPLE_VENDOR_ID || AndroidUsbInspector.isSupportedAndroidVendor(vendorId)

    private val usbSystemReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val device = extractUsbDevice(intent) ?: return
            if (!isSupportedVendor(device.vendorId)) return

            when (intent.action) {
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    val label = if (device.vendorId == APPLE_VENDOR_ID) "Apple" else AndroidUsbInspector.resolveBrandFromVid(device.vendorId, device.manufacturerName)
                    AppleNativeBridge.emitAppLog(
                        NativeLogLevel.INFO,
                        "UsbHost",
                        "Dispositivo $label conectado no Hub: ${device.deviceName} " +
                            "(VID=0x${device.vendorId.toString(16).uppercase()} PID=0x${device.productId.toString(16).uppercase()})"
                    )
                    handleAttachedAppleDevice(device)
                }

                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    AppleNativeBridge.emitAppLog(
                        NativeLogLevel.WARN,
                        "UsbHost",
                        "Dispositivo USB desconectado: ${device.deviceName}"
                    )
                    serviceScope.launch {
                        detachDevice(device.deviceName)
                    }
                }
            }
        }
    }

    private val usbPermissionReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != ACTION_USB_PERMISSION) return
            val device = extractUsbDevice(intent)
            val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)

            serviceScope.launch {
                if (device != null && isSupportedVendor(device.vendorId)) {
                    if (granted) {
                        AppleNativeBridge.emitAppLog(
                            NativeLogLevel.SUCCESS,
                            "UsbPerm",
                            "Permissão USB concedida para ${device.deviceName}"
                        )
                        openAndRegisterDevice(device)
                    } else {
                        AppleNativeBridge.emitAppLog(
                            NativeLogLevel.WARN,
                            "UsbPerm",
                            "Permissão USB negada pelo operador para ${device.deviceName}"
                        )
                        updateDeviceState(device.deviceName) { existing ->
                            existing?.copy(
                                status = DeviceStatus.ERROR,
                                statusDetail = "Permissão USB negada"
                            )
                        }
                    }
                }

                permissionMutex.withLock {
                    currentPermissionRequestDevice = null
                    device?.let { queuedDeviceNames.remove(it.deviceName) }
                    pumpNextPermissionRequestLocked()
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        usbManager = getSystemService(Context.USB_SERVICE) as UsbManager
        _automationConfig.value = runCatching { AppPrefsStore.loadAutomation(applicationContext) }
            .getOrDefault(AutomationConfig())
        runCatching { createNotificationChannel() }
        promoteToForegroundSafely()
        runCatching { acquirePartialWakeLock() }
        runCatching { registerUsbReceivers() }
            .onFailure { err ->
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.ERROR,
                    "UsbHost",
                    "Falha ao registrar BroadcastReceivers USB: ${err.message}"
                )
            }

        serviceScope.launch {
            initializeNativeStack()
            scanConnectedAppleDevices()
        }
    }

    fun updateAutomationConfig(config: AutomationConfig) {
        _automationConfig.value = config
        runCatching { AppPrefsStore.saveAutomation(applicationContext, config) }
        AppleNativeBridge.emitAppLog(
            NativeLogLevel.INFO,
            "Automação",
            "Opções 3uTools atualizadas | Auto-Pair=${config.autoPairOnAttach} | " +
                "Auto-Ativar=${config.autoActivateOnAttach} | Pular Setup=${config.skipSetupOnActivate}"
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!isForegroundActive) {
            promoteToForegroundSafely()
        }
        // Caso o MainActivity encaminhe um USB_DEVICE_ATTACHED recebido via intent-filter
        intent?.let { extractUsbDevice(it) }?.let { attached ->
            if (attached.vendorId == APPLE_VENDOR_ID) {
                handleAttachedAppleDevice(attached)
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        super.onDestroy()
        unregisterUsbReceivers()
        releaseAllSessionsBlocking()
        if (AppleNativeBridge.isNativeLibraryLoaded) {
            AppleNativeBridge.nativeShutdown()
        }
        wakeLock?.takeIf { it.isHeld }?.release()
        serviceScope.cancel()
    }

    // --------------------- Inicialização da Stack Nativa ---------------------

    private suspend fun initializeNativeStack() = withContext(Dispatchers.IO) {
        if (!AppleNativeBridge.isNativeLibraryLoaded) {
            _nativeReady.value = false
            return@withContext
        }

        val socketFile = File(filesDir, "usbmuxd.sock")
        val lockdownDir = File(filesDir, "lockdown").apply { mkdirs() }
        val caBundleFile = runCatching {
            CertBundleExporter.ensureCaBundleFile(applicationContext)
        }.onFailure { err ->
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.WARN,
                "TLS",
                "Falha ao exportar AndroidCAStore: ${err.message}"
            )
        }.getOrNull()

        val rc = AppleNativeBridge.nativeInitialize(
            socketPath = socketFile.absolutePath,
            lockdownDir = lockdownDir.absolutePath,
            caBundlePath = caBundleFile?.absolutePath.orEmpty()
        )
        _nativeReady.value = (rc == 0)
        if (rc != 0) {
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.ERROR,
                "NativeInit",
                "Erro ao inicializar usbmuxd embarcado (rc=$rc)"
            )
        }
    }

    // ------------------- Descoberta e Fila de Permissões ---------------------

    private fun isRecoveryOrDfuPid(pid: Int): Boolean =
        pid == PID_RECOVERY || pid == PID_DFU || pid == PID_WTF

    private suspend fun reconcileStaleSessions() = withContext(Dispatchers.IO) {
        val currentNames = usbManager.deviceList.keys
        val staleNames = (
            sessionsByDeviceName.keys +
                recoverySessionsByDeviceName.keys +
                androidSessionsByDeviceName.keys +
                odinSessionsByDeviceName.keys
            )
            .filter { it !in currentNames }
            .distinct()
        staleNames.forEach { staleName ->
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.WARN,
                "UsbHost",
                "Limpando sessão USB obsoleta após re-enumeração: $staleName"
            )
            detachDevice(staleName)
        }
    }

    fun scanConnectedAppleDevices(requestAccess: Boolean = false) {
        serviceScope.launch {
            reconcileStaleSessions()
            val supportedDevices = usbManager.deviceList.values
                .filter { isSupportedVendor(it.vendorId) }
                .sortedBy { it.deviceName }

            val appleCount = supportedDevices.count { it.vendorId == APPLE_VENDOR_ID }
            val odinCount = supportedDevices.count { isSamsungDownloadMode(it) }
            val androidCount = supportedDevices.size - appleCount - odinCount
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "UsbHub",
                "Varredura do Hub concluída: $appleCount Apple + $androidCount Android + $odinCount Odin detectado(s)."
            )
            supportedDevices.forEach { handleAttachedAppleDevice(it, requestAccess) }
        }
    }

    fun handleAttachedAppleDevice(device: UsbDevice, requestAccess: Boolean = false) {
        if (!isSupportedVendor(device.vendorId)) return
        if (sessionsByDeviceName.containsKey(device.deviceName) ||
            recoverySessionsByDeviceName.containsKey(device.deviceName) ||
            androidSessionsByDeviceName.containsKey(device.deviceName) ||
            odinSessionsByDeviceName.containsKey(device.deviceName)
        ) return

        val (busNum, devAddr) = parseBusAndAddress(device)
        val isApple = device.vendorId == APPLE_VENDOR_ID
        val isRecovery = isApple && isRecoveryOrDfuPid(device.productId)
        val isOdin = isSamsungDownloadMode(device)

        if (isApple && !isRecovery && device.productId !in PID_MUX_RANGE_LOW..PID_MUX_RANGE_HIGH) {
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.WARN,
                "UsbHost",
                "PID Apple 0x${device.productId.toString(16).uppercase()} fora da faixa iOS padrão " +
                    "(Normal/Recovery/DFU); ignorando acessório/hub."
            )
            return
        }

        // Pré-cria card na UI para feedback imediato ao plugar no Hub
        _devices.update { current ->
            if (current.values.any { it.usbDeviceName == device.deviceName }) {
                current
            } else {
                val modeName = when (device.productId) {
                    PID_DFU -> "DFU"
                    PID_RECOVERY -> "Recovery"
                    PID_WTF -> "WTF"
                    else -> ""
                }
                val androidBrand = if (!isApple) AndroidUsbInspector.resolveBrandFromVid(device.vendorId, device.manufacturerName) else ""
                current + (device.deviceName to AppleDeviceUiState(
                    sessionKey = device.deviceName,
                    udid = "",
                    usbDeviceName = device.deviceName,
                    busNum = busNum,
                    devAddr = devAddr,
                    fileDescriptor = -1,
                    productId = device.productId,
                    status = when {
                        isOdin -> DeviceStatus.SAMSUNG_ODIN
                        !isApple -> DeviceStatus.ANDROID_USB
                        isRecovery -> DeviceStatus.RECOVERY_OR_DFU
                        usbManager.hasPermission(device) -> DeviceStatus.CONNECTED
                        else -> DeviceStatus.PENDING_PERMISSION
                    },
                    statusDetail = when {
                        isOdin -> "Samsung Download Mode (Odin/LOKE) • Bus $busNum:$devAddr"
                        !isApple -> "$androidBrand USB • Bus $busNum:$devAddr"
                        isRecovery -> "Modo $modeName detectado • Bus $busNum:$devAddr"
                        else -> "Bus $busNum • Addr $devAddr"
                    }
                ))
            }
        }

        serviceScope.launch {
            reconcileStaleSessions()
            // O seletor do Android concede o acesso ao entregar o intent de conexão.
            // Nunca disputar esse diálogo com um segundo pedido durante a varredura.
            val fresh = usbManager.deviceList[device.deviceName] ?: return@launch
            if (sessionsByDeviceName.containsKey(fresh.deviceName) ||
                recoverySessionsByDeviceName.containsKey(fresh.deviceName) ||
                androidSessionsByDeviceName.containsKey(fresh.deviceName) ||
                odinSessionsByDeviceName.containsKey(fresh.deviceName)
            ) return@launch

            if (usbManager.hasPermission(fresh)) {
                openAndRegisterDevice(fresh)
            } else if (requestAccess) {
                enqueuePermissionRequest(fresh)
            } else {
                updateDeviceState(fresh.deviceName) { state ->
                    if (usbManager.hasPermission(fresh)) state else state?.copy(
                        status = DeviceStatus.PENDING_PERMISSION,
                        statusDetail = "Escolha Phone Center Tools no Android ou toque em ↻ para autorizar USB."
                    )
                }
            }
        }
    }

    private suspend fun enqueuePermissionRequest(device: UsbDevice) {
        permissionMutex.withLock {
            if (queuedDeviceNames.add(device.deviceName)) {
                pendingPermissionQueue.addLast(device)
            }
            if (currentPermissionRequestDevice == null) {
                pumpNextPermissionRequestLocked()
            }
        }
    }

    private fun pumpNextPermissionRequestLocked() {
        while (pendingPermissionQueue.isNotEmpty()) {
            val next = pendingPermissionQueue.removeFirst()
            // Verifica se o dispositivo ainda está fisicamente plugado no Hub
            val fresh = usbManager.deviceList[next.deviceName]
            if (fresh == null) {
                queuedDeviceNames.remove(next.deviceName)
                continue
            }
            if (usbManager.hasPermission(fresh)) {
                queuedDeviceNames.remove(fresh.deviceName)
                serviceScope.launch { openAndRegisterDevice(fresh) }
                continue
            }

            currentPermissionRequestDevice = fresh.deviceName
            val intent = Intent(ACTION_USB_PERMISSION).apply {
                setPackage(packageName)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val pendingIntent = PendingIntent.getBroadcast(
                this,
                fresh.deviceId,
                intent,
                flags
            )
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "UsbPerm",
                "Solicitando permissão USB para ${fresh.deviceName}..."
            )
            usbManager.requestPermission(fresh, pendingIntent)
            return
        }
    }

    // ------------------ Abertura de FD e Registro no Pool JNI ----------------

    private suspend fun openAndRegisterDevice(device: UsbDevice) = withContext(Dispatchers.IO) {
        if (!_nativeReady.value) {
            initializeNativeStack()
        }

        // Resolve sempre a instância atual do UsbManager (evita parcelable obsoleto após re-enumeração)
        var target = usbManager.deviceList[device.deviceName]
        if (target == null) {
            val (origBus, _) = parseBusAndAddress(device)
            target = usbManager.deviceList.values.firstOrNull { cand ->
                cand.vendorId == APPLE_VENDOR_ID &&
                    (isRecoveryOrDfuPid(cand.productId) || cand.productId in PID_MUX_RANGE_LOW..PID_MUX_RANGE_HIGH) &&
                    !sessionsByDeviceName.containsKey(cand.deviceName) &&
                    !recoverySessionsByDeviceName.containsKey(cand.deviceName) &&
                    parseBusAndAddress(cand).first == origBus
            }
            if (target == null) {
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.WARN,
                    "UsbHost",
                    "Dispositivo ${device.deviceName} já foi substituído ou desconectado antes de abrir."
                )
                return@withContext
            }
        }
        if (sessionsByDeviceName.containsKey(target.deviceName) ||
            recoverySessionsByDeviceName.containsKey(target.deviceName) ||
            androidSessionsByDeviceName.containsKey(target.deviceName) ||
            odinSessionsByDeviceName.containsKey(target.deviceName)
        ) return@withContext

        if (!usbManager.hasPermission(target)) {
            // A conexão mudou enquanto abríamos o dispositivo.
            return@withContext
        }

        val (busNum, devAddr) = parseBusAndAddress(target)
        var connection: UsbDeviceConnection? = null
        for (attempt in 1..3) {
            val liveTarget = usbManager.deviceList[target.deviceName] ?: break
            connection = usbManager.openDevice(liveTarget)
            if (connection != null) break
            if (attempt < 3) delay(250)
        }

        if (connection == null) {
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.ERROR,
                "UsbHost",
                "usbManager.openDevice() retornou null para ${target.deviceName} após 3 tentativas"
            )
            updateDeviceState(target.deviceName) { existing ->
                existing?.copy(
                    status = DeviceStatus.ERROR,
                    statusDetail = "Falha ao abrir conexão USB (openDevice == null)"
                )
            }
            return@withContext
        }

        val fd = connection.fileDescriptor
        if (fd < 0) {
            connection.close()
            return@withContext
        }

        // Fluxo dedicado para Samsung Download Mode (Odin/LOKE — NÃO envia comandos AT!)
        if (isSamsungDownloadMode(target)) {
            val odinSession = ActiveOdinSession(
                usbDeviceName = target.deviceName,
                device = target,
                connection = connection,
                fileDescriptor = fd,
                busNum = busNum,
                devAddr = devAddr
            )
            odinSessionsByDeviceName[target.deviceName] = odinSession
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.SUCCESS,
                "OdinUSB",
                "Samsung Download Mode pronto: ${target.deviceName} (PID=0x${target.productId.toString(16).uppercase()}, fd=$fd). Abra a aba Samsung Odin."
            )
            _devices.update { current ->
                current + (target.deviceName to AppleDeviceUiState(
                    sessionKey = target.deviceName,
                    udid = "",
                    usbDeviceName = target.deviceName,
                    busNum = busNum,
                    devAddr = devAddr,
                    fileDescriptor = fd,
                    productId = target.productId,
                    status = DeviceStatus.SAMSUNG_ODIN,
                    statusDetail = "Odin/LOKE pronto (fd=$fd) • Bus $busNum:$devAddr"
                ))
            }
            updateForegroundNotification()
            return@withContext
        }

        // Fluxo dedicado para aparelhos Android (Samsung AT / ADB USB / Descriptors)
        if (target.vendorId != APPLE_VENDOR_ID) {
            val androidInfo = AndroidUsbInspector.inspect(applicationContext, target, connection)
            val aSession = ActiveAndroidSession(
                usbDeviceName = target.deviceName,
                device = target,
                connection = connection,
                fileDescriptor = fd,
                busNum = busNum,
                devAddr = devAddr,
                info = androidInfo
            )
            androidSessionsByDeviceName[target.deviceName] = aSession
            _devices.update { current ->
                current + (target.deviceName to AppleDeviceUiState(
                    sessionKey = target.deviceName,
                    udid = "",
                    usbDeviceName = target.deviceName,
                    busNum = busNum,
                    devAddr = devAddr,
                    fileDescriptor = fd,
                    productId = target.productId,
                    status = DeviceStatus.ANDROID_USB,
                    statusDetail = "${androidInfo.readMethod} • IMEI ${androidInfo.imei.ifBlank { "—" }}",
                    androidInfo = androidInfo
                ))
            }
            updateForegroundNotification()
            return@withContext
        }

        // Fluxo dedicado para Recovery (0x1281) / DFU (0x1227) via libusb_wrap_sys_device + ponte libirecovery
        if (isRecoveryOrDfuPid(target.productId)) {
            AppleNativeBridge.nativeSetRecoveryUsbFd(fd)
            val rawJson = AppleNativeBridge.nativeInspectRecoveryDevice(fd)
            val recInfo = runCatching {
                jsonParser.decodeFromString<RecoveryDeviceInfo>(rawJson)
            }.getOrElse {
                RecoveryDeviceInfo(
                    mode = if (target.productId == PID_DFU) "DFU" else "Recovery",
                    productId = target.productId,
                    error = it.message
                )
            }
            val recSession = ActiveRecoverySession(
                usbDeviceName = target.deviceName,
                device = target,
                connection = connection,
                fileDescriptor = fd,
                busNum = busNum,
                devAddr = devAddr,
                info = recInfo
            )
            recoverySessionsByDeviceName[target.deviceName] = recSession
            _devices.update { current ->
                current + (target.deviceName to AppleDeviceUiState(
                    sessionKey = target.deviceName,
                    udid = "",
                    usbDeviceName = target.deviceName,
                    busNum = busNum,
                    devAddr = devAddr,
                    fileDescriptor = fd,
                    productId = target.productId,
                    status = DeviceStatus.RECOVERY_OR_DFU,
                    statusDetail = "${recInfo.mode} • ECID ${recInfo.ecidHex.ifBlank { "—" }} • CPID ${recInfo.cpid.ifBlank { "—" }}",
                    recoveryInfo = recInfo
                ))
            }
            updateForegroundNotification()
            return@withContext
        }

        val udid = AppleNativeBridge.nativeRegisterUsbDevice(fd, busNum, devAddr)
        if (udid.isBlank()) {
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.ERROR,
                "JNI",
                "nativeRegisterUsbDevice falhou para fd=$fd (${target.deviceName})"
            )
            connection.close()
            updateDeviceState(target.deviceName) { existing ->
                existing?.copy(
                    status = DeviceStatus.ERROR,
                    statusDetail = "Falha ao injetar FD=$fd no usbmuxd"
                )
            }
            return@withContext
        }

        // Se o mesmo iPhone re-enumerou (ex.: 002/002 -> 002/003), encerra a conexão antiga mantendo a nova ativa
        val prevSession = sessionsByUdid[udid]
        if (prevSession != null && prevSession.usbDeviceName != target.deviceName) {
            sessionsByDeviceName.remove(prevSession.usbDeviceName)
            sessionsByFd.remove(prevSession.fileDescriptor)
            runCatching { prevSession.connection.close() }
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "UsbHost",
                "Sessão USB atualizada para $udid (${prevSession.usbDeviceName} -> ${target.deviceName})"
            )
        }

        val session = ActiveUsbSession(
            usbDeviceName = target.deviceName,
            device = target,
            connection = connection,
            fileDescriptor = fd,
            busNum = busNum,
            devAddr = devAddr,
            udid = udid
        )

        sessionsByDeviceName[target.deviceName] = session
        sessionsByUdid[udid] = session
        sessionsByFd[fd] = session

        // Promove chave do card na UI de deviceName -> UDID real
        _devices.update { current ->
            val mutable = current.toMutableMap()
            mutable.remove(target.deviceName)
            mutable.remove(device.deviceName)
            val prevInfo = mutable[udid]?.info
            mutable[udid] = AppleDeviceUiState(
                sessionKey = udid,
                udid = udid,
                usbDeviceName = target.deviceName,
                busNum = busNum,
                devAddr = devAddr,
                fileDescriptor = fd,
                productId = target.productId,
                status = DeviceStatus.READING_INFO,
                statusDetail = "Handshake lockdownd em andamento...",
                info = prevInfo
            )
            mutable
        }

        updateForegroundNotification()

        // Dispara leitura assíncrona de diagnóstico lockdownd + AppleSmartBattery completa
        refreshDeviceInfo(udid)
    }

    // ---------------- Diagnóstico lockdownd e Ativação Individual ------------

    fun refreshDeviceInfo(udid: String): Job = serviceScope.launch {
        if (!sessionsByUdid.containsKey(udid)) return@launch

        updateDeviceState(udid) {
            it?.copy(
                status = DeviceStatus.READING_INFO,
                statusDetail = "Consultando lockdownd & GasGauge..."
            )
        }

        val rawJson = AppleNativeBridge.nativeGetDeviceInfo(udid)
        val parsed = runCatching {
            jsonParser.decodeFromString<NativeDeviceInfoPayload>(rawJson)
        }.getOrElse { err ->
            NativeDeviceInfoPayload(udid = udid, error = "JSON inválido: ${err.message}")
        }

        if (!parsed.error.isNullOrBlank()) {
            updateDeviceState(udid) {
                it?.copy(
                    status = DeviceStatus.ERROR,
                    statusDetail = parsed.error,
                    lastUpdatedMs = System.currentTimeMillis()
                )
            }
            return@launch
        }

        val nextStatus = when {
            parsed.security.activationState.equals("Activated", ignoreCase = true) ||
                parsed.security.activationState.equals("WildcardActivated", ignoreCase = true) ->
                DeviceStatus.ACTIVATED

            parsed.security.activationState.equals("Unactivated", ignoreCase = true) ->
                DeviceStatus.READY_UNACTIVATED

            else -> DeviceStatus.CONNECTED
        }

        val detail = buildString {
            append("iOS ${parsed.iosVersion.ifBlank { "?" }}")
            if (parsed.security.mdmSupervised) append(" • MDM Supervisionado")
            if (parsed.security.icloudFmiStatus.startsWith("ON")) append(" • Find My ON")
            if (!parsed.paired && nextStatus != DeviceStatus.READY_UNACTIVATED) append(" • Não Pareado")
        }

        updateDeviceState(udid) {
            it?.copy(
                info = parsed,
                status = nextStatus,
                statusDetail = detail,
                lastUpdatedMs = System.currentTimeMillis()
            )
        }

        val cfg = _automationConfig.value
        if (cfg.autoPairOnAttach && !parsed.paired && nextStatus != DeviceStatus.READY_UNACTIVATED) {
            startAutoPairLoop(udid)
        } else if (parsed.paired) {
            autoPairJobsByUdid.remove(udid)?.cancel()
        }

        if (cfg.autoSyncErpOnRead) {
            _erpAutoSyncEvents.tryEmit(udid to "device_read")
        }

        if (cfg.autoActivateOnAttach &&
            nextStatus == DeviceStatus.READY_UNACTIVATED &&
            autoActivatedUdids.add(udid)
        ) {
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "Automação",
                "Ativação automática iniciada para $udid"
            )
            serviceScope.launch {
                activateSingleDevice(udid)
            }
        }
    }

    private fun startAutoPairLoop(udid: String) {
        if (autoPairJobsByUdid[udid]?.isActive == true) return
        autoPairJobsByUdid[udid] = serviceScope.launch {
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "AutoPair",
                "Pareamento automático ativo para $udid (aguardando confirmação no aparelho)..."
            )
            for (attempt in 1..6) {
                if (!isActive || !sessionsByUdid.containsKey(udid)) break
                val rc = AppleNativeBridge.nativePairDevice(udid)
                if (rc == 0) {
                    AppleNativeBridge.emitAppLog(
                        NativeLogLevel.SUCCESS,
                        "AutoPair",
                        "Dispositivo $udid pareado na tentativa $attempt"
                    )
                    autoPairJobsByUdid.remove(udid)
                    refreshDeviceInfo(udid)
                    return@launch
                }
                delay(2500)
            }
            autoPairJobsByUdid.remove(udid)
        }
    }

    /**
     * Executa ativação oficial via libideviceactivation contra albert.apple.com
     * para um único UDID (chamada isolada por worker paralelo do BatchActivationCoordinator).
     */
    suspend fun activateSingleDevice(udid: String): ActivationResultCode = withContext(Dispatchers.IO) {
        if (!sessionsByUdid.containsKey(udid)) {
            return@withContext ActivationResultCode.NOT_REGISTERED
        }

        updateDeviceState(udid) {
            it?.copy(
                status = DeviceStatus.ACTIVATING,
                statusDetail = "drmHandshake → albert.apple.com..."
            )
        }

        val rawCode = AppleNativeBridge.nativeActivateDevice(udid)
        val result = ActivationResultCode.fromCode(rawCode)

        val finalStatus = when (result) {
            ActivationResultCode.OK,
            ActivationResultCode.ALREADY_ACTIVATED -> DeviceStatus.ACTIVATED
            ActivationResultCode.ACTIVATION_LOCKED -> DeviceStatus.LOCKED_ICLOUD_OR_MDM
            else -> DeviceStatus.ERROR
        }

        var detailMsg = result.message
        val cfg = _automationConfig.value
        if ((result == ActivationResultCode.OK || result == ActivationResultCode.ALREADY_ACTIVATED) &&
            cfg.skipSetupOnActivate
        ) {
            updateDeviceState(udid) {
                it?.copy(
                    status = DeviceStatus.ACTIVATING,
                    statusDetail = "Ativado • Configurando Setup Assistant (${cfg.setupLanguage})..."
                )
            }
            val skipRc = skipSetupAssistant(udid)
            detailMsg = if (skipRc == 0) {
                "${result.message} • Setup configurado"
            } else {
                "${result.message} • Setup rc=$skipRc"
            }
        }

        updateDeviceState(udid) {
            it?.copy(
                status = finalStatus,
                statusDetail = detailMsg,
                lastUpdatedMs = System.currentTimeMillis()
            )
        }

        if (cfg.autoSyncErpOnActivate &&
            (result == ActivationResultCode.OK || result == ActivationResultCode.ALREADY_ACTIVATED)
        ) {
            _erpAutoSyncEvents.tryEmit(udid to "device_activated")
        }

        // Re-lê lockdownd após ativação bem-sucedida; se caiu no barramento USB, reconcilia automaticamente
        if (result == ActivationResultCode.OK) {
            refreshDeviceInfo(udid)
        } else if (result == ActivationResultCode.DEVICE_NOT_FOUND) {
            scanConnectedAppleDevices()
        }

        result
    }

    suspend fun skipSetupAssistant(udid: String): Int = withContext(Dispatchers.IO) {
        if (!sessionsByUdid.containsKey(udid)) return@withContext -2
        val cfg = _automationConfig.value
        val rc = AppleNativeBridge.nativeSkipSetupAssistant(
            udid,
            cfg.setupLanguage,
            cfg.restartAfterSkipSetup
        )
        AppleNativeBridge.emitAppLog(
            if (rc == 0) NativeLogLevel.SUCCESS else NativeLogLevel.WARN,
            "Setup",
            "Configuração do Setup Assistant para $udid retornou rc=$rc"
        )
        rc
    }

    suspend fun exitRecoveryMode(sessionKey: String): Int = withContext(Dispatchers.IO) {
        val rec = recoverySessionsByDeviceName[sessionKey] ?: return@withContext -2
        val rc = AppleNativeBridge.nativeExitRecoveryMode(rec.fileDescriptor)
        if (rc == 0) {
            recoverySessionsByDeviceName.remove(sessionKey)
            runCatching { rec.connection.close() }
            _devices.update { it - sessionKey }
            updateForegroundNotification()
        }
        rc
    }

    // ------------------- Operações Nativas Estilo 3uTools --------------------

    suspend fun getDetailedBattery(udid: String): com.applebatch.activator.model.DetailedBatteryPayload =
        withContext(Dispatchers.IO) {
            val raw = AppleNativeBridge.nativeGetBatteryDetails(udid)
            val parsed = runCatching {
                jsonParser.decodeFromString<com.applebatch.activator.model.DetailedBatteryPayload>(raw)
            }.getOrElse {
                com.applebatch.activator.model.DetailedBatteryPayload(udid = udid, error = it.message)
            }
            if (parsed.error?.contains("usbmux", ignoreCase = true) == true) {
                scanConnectedAppleDevices()
            }
            parsed
        }

    suspend fun getFullDeviceDetails(udid: String): com.applebatch.activator.model.FullDetailsPayload =
        withContext(Dispatchers.IO) {
            val raw = AppleNativeBridge.nativeGetFullDeviceDetails(udid)
            val parsed = runCatching {
                jsonParser.decodeFromString<com.applebatch.activator.model.FullDetailsPayload>(raw)
            }.getOrElse {
                com.applebatch.activator.model.FullDetailsPayload(error = it.message)
            }
            if (parsed.error?.contains("usbmux", ignoreCase = true) == true) {
                scanConnectedAppleDevices()
            }
            parsed
        }

    suspend fun listInstalledApps(udid: String): com.applebatch.activator.model.InstalledAppsPayload =
        withContext(Dispatchers.IO) {
            val raw = AppleNativeBridge.nativeListInstalledApps(udid)
            runCatching {
                jsonParser.decodeFromString<com.applebatch.activator.model.InstalledAppsPayload>(raw)
            }.getOrElse {
                com.applebatch.activator.model.InstalledAppsPayload(error = it.message)
            }
        }

    suspend fun uninstallApp(udid: String, bundleId: String): Int = withContext(Dispatchers.IO) {
        AppleNativeBridge.nativeUninstallApp(udid, bundleId)
    }

    suspend fun listAfcDirectory(udid: String, path: String): com.applebatch.activator.model.AfcDirectoryPayload =
        withContext(Dispatchers.IO) {
            val raw = AppleNativeBridge.nativeListAfcDirectory(udid, path)
            runCatching {
                jsonParser.decodeFromString<com.applebatch.activator.model.AfcDirectoryPayload>(raw)
            }.getOrElse {
                com.applebatch.activator.model.AfcDirectoryPayload(path = path, error = it.message)
            }
        }

    suspend fun pairDevice(udid: String): Int = withContext(Dispatchers.IO) {
        val rc = AppleNativeBridge.nativePairDevice(udid)
        if (rc == 0) {
            refreshDeviceInfo(udid)
        } else if (rc == -2) {
            scanConnectedAppleDevices()
        }
        rc
    }

    suspend fun deactivateDevice(udid: String): Int = withContext(Dispatchers.IO) {
        val rc = AppleNativeBridge.nativeDeactivateDevice(udid)
        if (rc == 0) refreshDeviceInfo(udid)
        rc
    }

    suspend fun restartDevice(udid: String): Int = withContext(Dispatchers.IO) {
        AppleNativeBridge.nativeRestartDevice(udid)
    }

    suspend fun shutdownDevice(udid: String): Int = withContext(Dispatchers.IO) {
        AppleNativeBridge.nativeShutdownDevice(udid)
    }

    suspend fun enterRecovery(udid: String): Int = withContext(Dispatchers.IO) {
        AppleNativeBridge.nativeEnterRecovery(udid)
    }

    suspend fun startSyslog(udid: String): Int = withContext(Dispatchers.IO) {
        AppleNativeBridge.nativeStartSyslog(udid)
    }

    suspend fun stopSyslog() = withContext(Dispatchers.IO) {
        AppleNativeBridge.nativeStopSyslog()
    }

    // --------------------- Desconexão e Limpeza Segura -----------------------

    private suspend fun detachDevice(usbDeviceName: String) = withContext(Dispatchers.IO) {
        permissionMutex.withLock {
            queuedDeviceNames.remove(usbDeviceName)
            if (currentPermissionRequestDevice == usbDeviceName) {
                currentPermissionRequestDevice = null
                pumpNextPermissionRequestLocked()
            }
        }

        val session = sessionsByDeviceName.remove(usbDeviceName)
        if (session != null) {
            autoPairJobsByUdid.remove(session.udid)?.cancel()
            autoActivatedUdids.remove(session.udid)
            sessionsByUdid.remove(session.udid)
            sessionsByFd.remove(session.fileDescriptor)

            // Desregistra primeiro no C++ (cancela URBs e fecha dup(fd)) ANTES de fechar UsbDeviceConnection
            AppleNativeBridge.nativeUnregisterUsbDevice(session.fileDescriptor)
            runCatching { session.connection.close() }

            _devices.update { current -> current - session.udid - usbDeviceName }
        } else {
            val rec = recoverySessionsByDeviceName.remove(usbDeviceName)
            if (rec != null) {
                val nextFd = recoverySessionsByDeviceName.values.firstOrNull()?.fileDescriptor ?: -1
                AppleNativeBridge.nativeSetRecoveryUsbFd(nextFd)
                runCatching { rec.connection.close() }
            }
            val andr = androidSessionsByDeviceName.remove(usbDeviceName)
            if (andr != null) {
                runCatching { andr.connection.close() }
            }
            val odin = odinSessionsByDeviceName.remove(usbDeviceName)
            if (odin != null) {
                runCatching { odin.connection.close() }
            }
            _devices.update { current -> current - usbDeviceName }
        }

        updateForegroundNotification()
    }

    fun getRecoveryFd(sessionKey: String): Int =
        recoverySessionsByDeviceName[sessionKey]?.fileDescriptor ?: -1

    fun getOdinFd(sessionKey: String): Int =
        odinSessionsByDeviceName[sessionKey]?.fileDescriptor
            ?: odinSessionsByDeviceName.values.firstOrNull()?.fileDescriptor
            ?: -1

    suspend fun odinReboot(sessionKey: String): Int = withContext(Dispatchers.IO) {
        val fd = getOdinFd(sessionKey)
        if (fd < 0) -1 else AppleNativeBridge.nativeOdinReboot(fd)
    }

    fun refreshAndroidDevice(sessionKey: String) {
        serviceScope.launch {
            val existing = androidSessionsByDeviceName[sessionKey] ?: return@launch
            val refreshed = AndroidUsbInspector.inspect(applicationContext, existing.device, existing.connection)
            androidSessionsByDeviceName[sessionKey] = existing.copy(info = refreshed)
            updateDeviceState(sessionKey) { cur ->
                cur?.copy(
                    statusDetail = "${refreshed.readMethod} • IMEI ${refreshed.imei.ifBlank { "—" }}",
                    androidInfo = refreshed,
                    lastUpdatedMs = System.currentTimeMillis()
                )
            }
        }
    }

    private fun releaseAllSessionsBlocking() {
        autoPairJobsByUdid.values.forEach { it.cancel() }
        autoPairJobsByUdid.clear()
        autoActivatedUdids.clear()
        runCatching { AppleNativeBridge.nativeSetRecoveryUsbFd(-1) }

        val snapshot = sessionsByDeviceName.values.toList()
        sessionsByDeviceName.clear()
        sessionsByUdid.clear()
        sessionsByFd.clear()
        snapshot.forEach { session ->
            runCatching { AppleNativeBridge.nativeUnregisterUsbDevice(session.fileDescriptor) }
            runCatching { session.connection.close() }
        }

        val recSnapshot = recoverySessionsByDeviceName.values.toList()
        recoverySessionsByDeviceName.clear()
        recSnapshot.forEach { rec ->
            runCatching { rec.connection.close() }
        }

        val andrSnapshot = androidSessionsByDeviceName.values.toList()
        androidSessionsByDeviceName.clear()
        andrSnapshot.forEach { andr ->
            runCatching { andr.connection.close() }
        }

        val odinSnapshot = odinSessionsByDeviceName.values.toList()
        odinSessionsByDeviceName.clear()
        odinSnapshot.forEach { odin ->
            runCatching { odin.connection.close() }
        }
        _devices.value = emptyMap()
    }

    // ---------------------------- Utilitários --------------------------------

    private fun parseBusAndAddress(device: UsbDevice): Pair<Int, Int> {
        val match = USB_PATH_REGEX.matchEntire(device.deviceName)
        if (match != null) {
            val bus = match.groupValues[1].toIntOrNull() ?: 0
            val addr = match.groupValues[2].toIntOrNull() ?: 0
            return bus to addr
        }
        val busFallback = (device.deviceId ushr 8) and 0xFF
        val addrFallback = device.deviceId and 0xFF
        return busFallback to addrFallback
    }

    private fun extractUsbDevice(intent: Intent): UsbDevice? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
        }
    }

    private fun updateDeviceState(
        key: String,
        transform: (AppleDeviceUiState?) -> AppleDeviceUiState?
    ) {
        _devices.update { current ->
            val updated = transform(current[key]) ?: return@update current
            current + (key to updated)
        }
    }

    private fun registerUsbReceivers() {
        if (receiversRegistered) return

        val systemFilter = IntentFilter().apply {
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        ContextCompat.registerReceiver(
            this,
            usbSystemReceiver,
            systemFilter,
            ContextCompat.RECEIVER_EXPORTED
        )

        val permFilter = IntentFilter(ACTION_USB_PERMISSION)
        ContextCompat.registerReceiver(
            this,
            usbPermissionReceiver,
            permFilter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        receiversRegistered = true
    }

    private fun unregisterUsbReceivers() {
        if (!receiversRegistered) return
        runCatching { unregisterReceiver(usbSystemReceiver) }
        runCatching { unregisterReceiver(usbPermissionReceiver) }
        receiversRegistered = false
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            "Apple USB Hub & Batch Activation",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Mantém sessões USB OTG / Hub energizado ativas sem interrupção"
        }
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(deviceCount: Int): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, NOTIFICATION_CHANNEL_ID)
            .setContentTitle("Apple Batch Activator (ARM64)")
            .setContentText("Hub USB-C ativo • $deviceCount iPhone(s) conectado(s)")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setOngoing(true)
            .setContentIntent(openAppIntent)
            .build()
    }

    private fun promoteToForegroundSafely() {
        val notification = buildNotification(sessionsByUdid.size)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            // Android 14/15/16: tenta connectedDevice primeiro; faz fallback para dataSync
            // e, em último caso, opera como Bound Service sem jamais derrubar o app.
            val started = runCatching {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
                )
            }.isSuccess || runCatching {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            }.isSuccess

            isForegroundActive = started
            if (!started) {
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.WARN,
                    "Service",
                    "Executando em modo Bound Service (ForegroundService adiado pela política Android 14+)."
                )
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            isForegroundActive = runCatching {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
                )
            }.isSuccess
        } else {
            isForegroundActive = runCatching {
                startForeground(NOTIFICATION_ID, notification)
            }.isSuccess
        }
    }

    private fun updateForegroundNotification() {
        if (!isForegroundActive) return
        runCatching {
            val nm = getSystemService(NotificationManager::class.java)
            nm.notify(NOTIFICATION_ID, buildNotification(sessionsByUdid.size))
        }
    }

    private fun acquirePartialWakeLock() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "AppleBatchActivator::UsbHubBatchLock"
        ).apply {
            setReferenceCounted(false)
            acquire(60 * 60 * 1000L) // Até 1h de operação contínua em bancada
        }
    }
}
