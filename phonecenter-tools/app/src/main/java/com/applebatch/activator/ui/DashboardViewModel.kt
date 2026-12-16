package com.applebatch.activator.ui

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.applebatch.activator.batch.BatchActivationCoordinator
import com.applebatch.activator.config.AppPrefsStore
import com.applebatch.activator.config.AutomationConfig
import com.applebatch.activator.config.ErpApiConfig
import com.applebatch.activator.erp.ErpApiClient
import com.applebatch.activator.erp.ErpSyncRecord
import com.applebatch.activator.erp.PhoneCenterClient
import com.applebatch.activator.erp.PhoneCenterConfig
import com.applebatch.activator.erp.PhoneCenterDeviceLookup
import com.applebatch.activator.erp.PhoneCenterHistoryEntry
import com.applebatch.activator.erp.PhoneCenterNormalizer
import com.applebatch.activator.erp.PhoneCenterStockStatus
import com.applebatch.activator.erp.PhoneCenterStore
import com.applebatch.activator.flash.IpswDownloadState
import com.applebatch.activator.flash.IpswFirmwareEntry
import com.applebatch.activator.flash.IpswFlashManager
import com.applebatch.activator.flash.IpswTssVerificationResult
import com.applebatch.activator.flash.OdinFlashStatus
import com.applebatch.activator.flash.OdinPitResponse
import com.applebatch.activator.flash.OdinSlotFile
import com.applebatch.activator.flash.OdinSlotType
import com.applebatch.activator.flash.OdinValidationReport
import com.applebatch.activator.flash.SamsungOdinManager
import com.applebatch.activator.flash.SmartFlashMode
import com.applebatch.activator.model.AfcDirectoryPayload
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.BatchActivationProgress
import com.applebatch.activator.model.ConsoleLogEntry
import com.applebatch.activator.model.DetailedBatteryPayload
import com.applebatch.activator.model.DeviceDetailRow
import com.applebatch.activator.model.InstalledAppInfo
import com.applebatch.activator.model.VerificationReport
import com.applebatch.activator.model.VerificationReportBuilder
import com.applebatch.activator.model.formatBytes
import com.applebatch.activator.nativebridge.AppleNativeBridge
import com.applebatch.activator.usb.AppleUsbService
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File

enum class MainNavTab(val label: String) {
    IDEVICE("iDevice"),
    BATCH_HUB("Lote Hub"),
    FLASH("Smart Flash"),
    ODIN("Samsung Odin"),
    APPS("Apps"),
    FILES("Arquivos"),
    TOOLBOX("Toolbox"),
    ERP_API("Phone Center")
}

enum class IDeviceSideSection(val label: String) {
    INFO("Info"),
    VERIFICATION("Verificação"),
    BATTERY("Bateria"),
    DETAILS("Detalhes"),
    REALTIME_LOG("Log Ao Vivo")
}

class DashboardViewModel(application: Application) : AndroidViewModel(application) {

    private val ipswFlashManager = IpswFlashManager(application.applicationContext)

    private val batchCoordinator = BatchActivationCoordinator(
        scope = viewModelScope,
        maxConcurrentWorkers = 8
    )

    private var usbService: AppleUsbService? = null
    private var devicesCollectorJob: Job? = null
    private var nativeReadyCollectorJob: Job? = null
    private var automationCollectorJob: Job? = null
    private var erpAutoSyncCollectorJob: Job? = null
    private var ipswDownloadJob: Job? = null

    private val _devices = MutableStateFlow<List<AppleDeviceUiState>>(emptyList())
    val devices: StateFlow<List<AppleDeviceUiState>> = _devices.asStateFlow()

    private val _selectedUdid = MutableStateFlow<String?>(null)
    val selectedUdid: StateFlow<String?> = _selectedUdid.asStateFlow()

    private val _activeTab = MutableStateFlow(MainNavTab.IDEVICE)
    val activeTab: StateFlow<MainNavTab> = _activeTab.asStateFlow()

    private val _activeSection = MutableStateFlow(IDeviceSideSection.INFO)
    val activeSection: StateFlow<IDeviceSideSection> = _activeSection.asStateFlow()

    private val _isDarkTheme = MutableStateFlow(true) // Padrão: tema Midnight Navy Pro (PhoneCenterTools)
    val isDarkTheme: StateFlow<Boolean> = _isDarkTheme.asStateFlow()

    private val _showWebErpMode = MutableStateFlow(false)
    val showWebErpMode: StateFlow<Boolean> = _showWebErpMode.asStateFlow()

    fun toggleWebErpMode() {
        _showWebErpMode.value = !_showWebErpMode.value
    }

    fun setWebErpMode(enabled: Boolean) {
        _showWebErpMode.value = enabled
    }

    private val _deviceWallpapers = MutableStateFlow<Map<String, android.graphics.Bitmap>>(emptyMap())
    val deviceWallpapers: StateFlow<Map<String, android.graphics.Bitmap>> = _deviceWallpapers.asStateFlow()
    private val wallpaperRequestedUdids = mutableSetOf<String>()

    private val _appleWarranties = MutableStateFlow<Map<String, com.applebatch.activator.erp.AppleWarrantyResult>>(emptyMap())
    val appleWarranties: StateFlow<Map<String, com.applebatch.activator.erp.AppleWarrantyResult>> = _appleWarranties.asStateFlow()
    private val warrantyQueriedKeys = mutableSetOf<String>()

    private val _nativeReady = MutableStateFlow(false)
    val nativeReady: StateFlow<Boolean> = _nativeReady.asStateFlow()

    private val _logs = MutableStateFlow<List<ConsoleLogEntry>>(emptyList())
    val logs: StateFlow<List<ConsoleLogEntry>> = _logs.asStateFlow()

    private val _syslogRunning = MutableStateFlow(false)
    val syslogRunning: StateFlow<Boolean> = _syslogRunning.asStateFlow()

    // Automação estilo 3uTools (persistida em SharedPreferences)
    private val _automationConfig = MutableStateFlow(
        runCatching { AppPrefsStore.loadAutomation(application.applicationContext) }.getOrDefault(AutomationConfig())
    )
    val automationConfig: StateFlow<AutomationConfig> = _automationConfig.asStateFlow()

    // Integração Nativa ERP Phone Center (Token seguro, consulta IMEI automática e MCP 1-clique)
    private val _phoneCenterConfig = MutableStateFlow(
        runCatching { PhoneCenterStore.loadConfig(application.applicationContext) }.getOrDefault(PhoneCenterConfig())
    )
    val phoneCenterConfig: StateFlow<PhoneCenterConfig> = _phoneCenterConfig.asStateFlow()

    private val _showPhoneCenterModal = MutableStateFlow(false)
    val showPhoneCenterModal: StateFlow<Boolean> = _showPhoneCenterModal.asStateFlow()

    private val _phoneCenterConnectBusy = MutableStateFlow(false)
    val phoneCenterConnectBusy: StateFlow<Boolean> = _phoneCenterConnectBusy.asStateFlow()

    private val _phoneCenterConnectError = MutableStateFlow<String?>(null)
    val phoneCenterConnectError: StateFlow<String?> = _phoneCenterConnectError.asStateFlow()

    private val _phoneCenterLookups = MutableStateFlow<Map<String, PhoneCenterDeviceLookup>>(emptyMap())
    val phoneCenterLookups: StateFlow<Map<String, PhoneCenterDeviceLookup>> = _phoneCenterLookups.asStateFlow()

    private val _phoneCenterSendingKeys = MutableStateFlow<Set<String>>(emptySet())
    val phoneCenterSendingKeys: StateFlow<Set<String>> = _phoneCenterSendingKeys.asStateFlow()

    private val _phoneCenterHistory = MutableStateFlow(
        runCatching { PhoneCenterStore.loadHistory(application.applicationContext) }.getOrDefault(emptyList())
    )
    val phoneCenterHistory: StateFlow<List<PhoneCenterHistoryEntry>> = _phoneCenterHistory.asStateFlow()

    // Modal "+ Outro Aparelho (Android / Código de Barras IMEI)"
    private val _showManualAddModal = MutableStateFlow(false)
    val showManualAddModal: StateFlow<Boolean> = _showManualAddModal.asStateFlow()

    private val _manualLookupState = MutableStateFlow(PhoneCenterDeviceLookup())
    val manualLookupState: StateFlow<PhoneCenterDeviceLookup> = _manualLookupState.asStateFlow()

    private val _manualSending = MutableStateFlow(false)
    val manualSending: StateFlow<Boolean> = _manualSending.asStateFlow()

    // Smart Flash Fase 2: Pre-Flight nativo + Execução completa idevicerestore ARM64
    private val _flashPreFlightJson = MutableStateFlow<String?>(null)
    val flashPreFlightJson: StateFlow<String?> = _flashPreFlightJson.asStateFlow()

    private val _flashPreFlightBusy = MutableStateFlow(false)
    val flashPreFlightBusy: StateFlow<Boolean> = _flashPreFlightBusy.asStateFlow()

    private val _flashStatus = MutableStateFlow(FlashExecutionStatus())
    val flashStatus: StateFlow<FlashExecutionStatus> = _flashStatus.asStateFlow()
    private var flashPollingJob: Job? = null

    private val flashJson = kotlinx.serialization.json.Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    // Integração API / ERP Genérica (REST / Webhook)
    private val _erpConfig = MutableStateFlow(
        runCatching { AppPrefsStore.loadErpConfig(application.applicationContext) }.getOrDefault(ErpApiConfig())
    )
    val erpConfig: StateFlow<ErpApiConfig> = _erpConfig.asStateFlow()

    private val _erpSyncHistory = MutableStateFlow<List<ErpSyncRecord>>(emptyList())
    val erpSyncHistory: StateFlow<List<ErpSyncRecord>> = _erpSyncHistory.asStateFlow()

    private val _erpBusy = MutableStateFlow(false)
    val erpBusy: StateFlow<Boolean> = _erpBusy.asStateFlow()

    private val _erpTestResult = MutableStateFlow<Pair<Boolean, String>?>(null)
    val erpTestResult: StateFlow<Pair<Boolean, String>?> = _erpTestResult.asStateFlow()

    // Smart Flash (IPSW + TSS SHSH2 + Recovery/DFU)
    private val _flashCatalog = MutableStateFlow<List<IpswFirmwareEntry>>(emptyList())
    val flashCatalog: StateFlow<List<IpswFirmwareEntry>> = _flashCatalog.asStateFlow()

    private val _flashCatalogLoading = MutableStateFlow(false)
    val flashCatalogLoading: StateFlow<Boolean> = _flashCatalogLoading.asStateFlow()

    private val _flashCatalogError = MutableStateFlow<String?>(null)
    val flashCatalogError: StateFlow<String?> = _flashCatalogError.asStateFlow()

    private val _flashMode = MutableStateFlow(SmartFlashMode.QUICK_FLASH)
    val flashMode: StateFlow<SmartFlashMode> = _flashMode.asStateFlow()

    private val _downloadedIpsws = MutableStateFlow<List<File>>(ipswFlashManager.listDownloadedIpsws())
    val downloadedIpsws: StateFlow<List<File>> = _downloadedIpsws.asStateFlow()

    private val _selectedLocalIpswFile = MutableStateFlow<File?>(null)
    val selectedLocalIpswFile: StateFlow<File?> = _selectedLocalIpswFile.asStateFlow()

    private val _selectedLocalIpswUri = MutableStateFlow<Uri?>(null)
    val selectedLocalIpswUri: StateFlow<Uri?> = _selectedLocalIpswUri.asStateFlow()

    private val _selectedLocalIpswLabel = MutableStateFlow<String?>(null)
    val selectedLocalIpswLabel: StateFlow<String?> = _selectedLocalIpswLabel.asStateFlow()

    val downloadState: StateFlow<IpswDownloadState> = ipswFlashManager.downloadState

    private val _tssResult = MutableStateFlow<IpswTssVerificationResult?>(null)
    val tssResult: StateFlow<IpswTssVerificationResult?> = _tssResult.asStateFlow()

    private val _tssVerifying = MutableStateFlow(false)
    val tssVerifying: StateFlow<Boolean> = _tssVerifying.asStateFlow()

    // Estados carregados sob demanda por UDID (padrão 3uTools)
    private val _batteryDetails = MutableStateFlow<DetailedBatteryPayload?>(null)
    val batteryDetails: StateFlow<DetailedBatteryPayload?> = _batteryDetails.asStateFlow()

    private val _batteryLoading = MutableStateFlow(false)
    val batteryLoading: StateFlow<Boolean> = _batteryLoading.asStateFlow()

    private val _fullDetails = MutableStateFlow<List<DeviceDetailRow>>(emptyList())
    val fullDetails: StateFlow<List<DeviceDetailRow>> = _fullDetails.asStateFlow()

    private val _detailsLoading = MutableStateFlow(false)
    val detailsLoading: StateFlow<Boolean> = _detailsLoading.asStateFlow()

    private val _installedApps = MutableStateFlow<List<InstalledAppInfo>>(emptyList())
    val installedApps: StateFlow<List<InstalledAppInfo>> = _installedApps.asStateFlow()

    private val _appsError = MutableStateFlow<String?>(null)
    val appsError: StateFlow<String?> = _appsError.asStateFlow()

    private val _appsLoading = MutableStateFlow(false)
    val appsLoading: StateFlow<Boolean> = _appsLoading.asStateFlow()

    private val _afcDirectory = MutableStateFlow(AfcDirectoryPayload(path = "/"))
    val afcDirectory: StateFlow<AfcDirectoryPayload> = _afcDirectory.asStateFlow()

    private val _afcLoading = MutableStateFlow(false)
    val afcLoading: StateFlow<Boolean> = _afcLoading.asStateFlow()

    private val _actionBanner = MutableStateFlow<String?>(null)
    val actionBanner: StateFlow<String?> = _actionBanner.asStateFlow()

    val batchProgress: StateFlow<BatchActivationProgress> = batchCoordinator.progress

    init {
        viewModelScope.launch {
            AppleNativeBridge.logEvents.collect { entry ->
                _logs.update { current ->
                    val next = current + entry
                    if (next.size > MAX_LOG_LINES) next.takeLast(MAX_LOG_LINES) else next
                }
            }
        }
    }

    fun attachUsbService(service: AppleUsbService) {
        if (usbService === service) return
        usbService = service

        devicesCollectorJob?.cancel()
        devicesCollectorJob = viewModelScope.launch {
            service.devices.collect { map ->
                val sorted = map.values.sortedWith(
                    compareBy<AppleDeviceUiState> { it.busNum }.thenBy { it.devAddr }
                )
                _devices.value = sorted

                val currentSel = _selectedUdid.value
                val validKeys = sorted.map { it.sessionKey }.toSet()
                if (currentSel == null || currentSel !in validKeys) {
                    _selectedUdid.value = sorted.firstOrNull()?.sessionKey
                }

                // Hidrata imediatamente a aba Bateria com a telemetria AppleSmartBattery lida na conexão inicial
                val activeDev = sorted.firstOrNull { it.sessionKey == _selectedUdid.value }
                val activeInfo = activeDev?.info
                if (activeDev != null && activeInfo != null && activeInfo.battery.hasTelemetry) {
                    val curBat = _batteryDetails.value
                    if (curBat == null || curBat.udid != activeDev.udid || curBat.error != null) {
                        _batteryDetails.value = activeInfo.battery.toDetailedPayload(activeDev.udid)
                    }
                }

                // Verificação automática no ERP Phone Center assim que qualquer aparelho (iPhone ou Android) é reconhecido
                if (_phoneCenterConfig.value.isReady) {
                    sorted.forEach { dev ->
                        val imei = PhoneCenterNormalizer.cleanImeiOrSerial(dev)
                        if ((dev.info != null || dev.androidInfo != null) && imei.isNotBlank()) {
                            val existing = _phoneCenterLookups.value[dev.sessionKey]
                            if (existing == null || (existing.imeiQueried != imei && existing.status != PhoneCenterStockStatus.LOADING)) {
                                lookupPhoneCenterImei(dev, force = false)
                            }
                        }
                    }
                }

                // Consulta automática de Garantia Apple quando ativada nas configurações de Automação
                if (_automationConfig.value.autoCheckAppleWarranty) {
                    sorted.forEach { dev ->
                        val info = dev.info
                        if (!dev.isAndroid && !dev.isSamsungDownloadMode && info != null &&
                            (info.imei.isNotBlank() || info.serialNumber.isNotBlank())
                        ) {
                            val wKey = dev.udid.ifBlank { dev.sessionKey }
                            if (wKey !in warrantyQueriedKeys && !_appleWarranties.value.containsKey(wKey)) {
                                checkAppleWarranty(dev, force = false)
                            }
                        }
                    }
                }
            }
        }

        nativeReadyCollectorJob?.cancel()
        nativeReadyCollectorJob = viewModelScope.launch {
            service.nativeReady.collect { ready ->
                _nativeReady.value = ready
            }
        }

        automationCollectorJob?.cancel()
        automationCollectorJob = viewModelScope.launch {
            service.automationConfig.collect { cfg ->
                _automationConfig.value = cfg
            }
        }

        erpAutoSyncCollectorJob?.cancel()
        erpAutoSyncCollectorJob = viewModelScope.launch {
            service.erpAutoSyncEvents.collect { (udid, eventName) ->
                if (_erpConfig.value.enabled && _erpConfig.value.endpointUrl.isNotBlank()) {
                    syncDeviceToErp(udid, eventName)
                }
            }
        }
    }

    fun detachUsbService() {
        devicesCollectorJob?.cancel()
        nativeReadyCollectorJob?.cancel()
        automationCollectorJob?.cancel()
        erpAutoSyncCollectorJob?.cancel()
        usbService = null
    }

    fun selectDevice(sessionKey: String) {
        if (_selectedUdid.value == sessionKey) return
        _selectedUdid.value = sessionKey
        val selected = _devices.value.firstOrNull { it.sessionKey == sessionKey }
        val initBat = selected?.info?.battery
        _batteryDetails.value = if (selected != null && initBat != null && initBat.hasTelemetry) {
            initBat.toDetailedPayload(selected.udid)
        } else {
            null
        }
        _fullDetails.value = emptyList()
        _installedApps.value = emptyList()
        _afcDirectory.value = AfcDirectoryPayload(path = "/")
        if (_syslogRunning.value) {
            stopSyslog()
        }
        loadActiveContextData()
    }

    fun selectMainTab(tab: MainNavTab) {
        _activeTab.value = tab
        loadActiveContextData()
    }

    fun selectIDeviceSection(section: IDeviceSideSection) {
        _activeTab.value = MainNavTab.IDEVICE
        _activeSection.value = section
        loadActiveContextData()
    }

    fun toggleTheme() {
        _isDarkTheme.value = !_isDarkTheme.value
    }

    fun dismissBanner() {
        _actionBanner.value = null
    }

    fun showBanner(msg: String) {
        _actionBanner.value = msg
    }

    private fun currentUdid(): String? {
        val key = _selectedUdid.value ?: return null
        return _devices.value.firstOrNull { it.sessionKey == key }?.udid?.takeIf { it.isNotBlank() }
    }

    private fun loadActiveContextData() {
        val udid = currentUdid() ?: return
        when (_activeTab.value) {
            MainNavTab.IDEVICE -> when (_activeSection.value) {
                IDeviceSideSection.BATTERY, IDeviceSideSection.VERIFICATION -> {
                    val cur = _batteryDetails.value
                    if (cur == null || cur.udid != udid || cur.error != null) {
                        loadBatteryDetails(udid)
                    }
                }
                IDeviceSideSection.DETAILS -> {
                    if (_fullDetails.value.isEmpty()) loadFullDeviceDetails(udid)
                }
                else -> Unit
            }
            MainNavTab.FLASH -> {
                val productType = _devices.value.firstOrNull { it.udid == udid }?.info?.productType.orEmpty()
                if (productType.isNotBlank() && _flashCatalog.value.isEmpty() && !_flashCatalogLoading.value) {
                    loadFirmwareCatalog(productType)
                }
            }
            MainNavTab.APPS -> if (_installedApps.value.isEmpty()) loadInstalledApps(udid)
            MainNavTab.FILES -> if (_afcDirectory.value.entries.isEmpty() && _afcDirectory.value.error == null) {
                browseAfcDirectory(udid, "/")
            }
            else -> Unit
        }
    }

    fun buildVerificationReport(device: AppleDeviceUiState?): VerificationReport? {
        if (device == null) return null
        val bat = _batteryDetails.value?.takeIf { it.udid == device.udid && it.error == null }
        return VerificationReportBuilder.build(device, bat)
    }

    fun buildExportableReportText(device: AppleDeviceUiState): String {
        val info = device.info
        val report = buildVerificationReport(device)
        return buildString {
            appendLine("==========================================")
            appendLine("  3uBatch Pro ARM64 — Relatório Técnico")
            appendLine("==========================================")
            appendLine("Modelo       : ${device.displayModel} (${info?.productType.orEmpty()})")
            appendLine("iOS / Build  : ${info?.iosVersion.orEmpty()} (${info?.buildVersion.orEmpty()})")
            appendLine("UDID         : ${device.udid}")
            appendLine("Serial       : ${info?.serialNumber.orEmpty()}")
            appendLine("IMEI         : ${info?.imei.orEmpty()}")
            appendLine("ECID         : ${info?.ecidHex.orEmpty()}")
            appendLine("Origem/Região: ${info?.fullSalesModel.orEmpty()} — ${info?.modelOriginLabel.orEmpty()} (${info?.salesRegionLabel.orEmpty()})")
            appendLine("Armazenamento: ${formatBytes(info?.storage?.totalDiskBytes ?: -1L)}")
            appendLine("Ativação     : ${info?.security?.activationState.orEmpty()}")
            appendLine("iCloud FMI   : ${info?.security?.icloudFmiStatus.orEmpty()}")
            appendLine("MDM          : ${if (info?.security?.mdmSupervised == true) "Supervisionado (${info.security.mdmOrganization})" else "Não"}")
            if (report != null) {
                appendLine("------------------------------------------")
                appendLine("VERIFICATION SCORE: ${report.score}/100")
                appendLine(report.summary)
                report.items.forEach { item ->
                    appendLine("• [${item.status}] ${item.category}: ${item.currentValue} (${item.note})")
                }
            }
        }
    }

    // ------------------- Ações USB / Diagnóstico / Toolbox -------------------

    fun rescanUsbHub() {
        usbService?.scanConnectedAppleDevices()
        showBanner("Varredura do barramento USB-C executada.")
    }

    fun refreshDevice(udid: String) {
        usbService?.refreshDeviceInfo(udid)
    }

    fun loadBatteryDetails(udid: String? = currentUdid()) {
        val target = udid ?: return
        val svc = usbService ?: return
        viewModelScope.launch {
            _batteryLoading.value = true
            val fresh = svc.getDetailedBattery(target)
            if (fresh.error != null) {
                val fallback = _devices.value.firstOrNull { it.udid == target }?.info?.battery
                if (fallback != null && fallback.hasTelemetry) {
                    _batteryDetails.value = fallback.toDetailedPayload(target)
                    showBanner("Exibindo última leitura de bateria (${fresh.error})")
                } else {
                    _batteryDetails.value = fresh
                }
            } else {
                _batteryDetails.value = fresh
            }
            _batteryLoading.value = false
        }
    }

    fun loadFullDeviceDetails(udid: String? = currentUdid()) {
        val target = udid ?: return
        val svc = usbService ?: return
        viewModelScope.launch {
            _detailsLoading.value = true
            val payload = svc.getFullDeviceDetails(target)
            _fullDetails.value = payload.items.sortedBy { it.key.lowercase() }
            payload.error?.let { showBanner(it) }
            _detailsLoading.value = false
        }
    }

    fun loadInstalledApps(udid: String? = currentUdid()) {
        val target = udid ?: return
        val svc = usbService ?: return
        viewModelScope.launch {
            _appsLoading.value = true
            _appsError.value = null
            val payload = svc.listInstalledApps(target)
            if (payload.error != null) {
                _appsError.value = payload.error
            } else {
                _installedApps.value = payload.apps.sortedWith(
                    compareBy<InstalledAppInfo> { it.appType != "User" }.thenBy { it.name.lowercase() }
                )
            }
            _appsLoading.value = false
        }
    }

    fun uninstallApp(bundleId: String) {
        val target = currentUdid() ?: return
        val svc = usbService ?: return
        viewModelScope.launch {
            val rc = svc.uninstallApp(target, bundleId)
            if (rc == 0) {
                showBanner("Aplicativo removido: $bundleId")
                loadInstalledApps(target)
            } else {
                showBanner("Falha ao remover $bundleId (code=$rc)")
            }
        }
    }

    fun browseAfcDirectory(udid: String? = currentUdid(), path: String) {
        val target = udid ?: return
        val svc = usbService ?: return
        viewModelScope.launch {
            _afcLoading.value = true
            val payload = svc.listAfcDirectory(target, path)
            _afcDirectory.value = payload.copy(
                entries = payload.entries.sortedWith(
                    compareByDescending<com.applebatch.activator.model.AfcFileEntry> { it.isDirectory }
                        .thenBy { it.name.lowercase() }
                )
            )
            _afcLoading.value = false
        }
    }

    fun navigateAfcUp() {
        val cur = _afcDirectory.value.path.trimEnd('/')
        if (cur.isEmpty() || cur == "/") {
            browseAfcDirectory(path = "/")
            return
        }
        val parent = cur.substringBeforeLast('/', missingDelimiterValue = "").ifEmpty { "/" }
        browseAfcDirectory(path = parent)
    }

    fun activateSingle(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            val res = svc.activateSingleDevice(udid)
            showBanner(res.message)
        }
    }

    fun deactivateDevice(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            val rc = svc.deactivateDevice(udid)
            showBanner(if (rc == 0) "Dispositivo desativado com sucesso." else "Falha ao desativar (code=$rc).")
        }
    }

    fun pairDevice(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            showBanner("Toque em 'Confiar' na tela do iPhone...")
            val rc = svc.pairDevice(udid)
            showBanner(if (rc == 0) "Pareamento concluído! Dados completos liberados." else "Pareamento pendente/erro (code=$rc). Desbloqueie o iPhone e aceite 'Confiar'.")
        }
    }

    fun restartDevice(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            val rc = svc.restartDevice(udid)
            showBanner(if (rc == 0) "Comando Reiniciar enviado ao iPhone." else "Falha ao reiniciar (code=$rc). Pareie o aparelho primeiro.")
        }
    }

    fun shutdownDevice(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            val rc = svc.shutdownDevice(udid)
            showBanner(if (rc == 0) "Comando Desligar enviado ao iPhone." else "Falha ao desligar (code=$rc). Pareie o aparelho primeiro.")
        }
    }

    fun enterRecovery(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            val rc = svc.enterRecovery(udid)
            showBanner(if (rc == 0) "iPhone entrando em Modo Recovery..." else "Falha ao entrar em Recovery (code=$rc).")
        }
    }

    fun toggleSyslog() {
        val svc = usbService ?: return
        if (_syslogRunning.value) {
            stopSyslog()
            return
        }
        val target = currentUdid() ?: run {
            showBanner("Conecte um iPhone para iniciar o Syslog ao vivo.")
            return
        }
        viewModelScope.launch {
            val rc = svc.startSyslog(target)
            _syslogRunning.value = (rc == 0)
            if (rc != 0) {
                showBanner("Syslog indisponível (code=$rc). Confie/pareie o iPhone primeiro.")
            }
        }
    }

    fun stopSyslog() {
        val svc = usbService ?: return
        viewModelScope.launch {
            svc.stopSyslog()
            _syslogRunning.value = false
        }
    }

    fun activateAllBatch() {
        val svc = usbService ?: return
        val targets = _devices.value.filter { it.canBatchActivate }.map { it.udid }
        if (targets.isEmpty()) {
            showBanner("Nenhum iPhone elegível para ativação em lote.")
            return
        }
        batchCoordinator.startBatchActivation(svc, targets)
    }

    fun cancelBatch() {
        batchCoordinator.cancelBatch()
    }

    fun clearLogs() {
        _logs.value = emptyList()
    }

    // ------------------- Automação 3uTools & Setup / Recovery ----------------

    fun updateAutomationConfig(transform: (AutomationConfig) -> AutomationConfig) {
        val updated = transform(_automationConfig.value)
        _automationConfig.value = updated
        val svc = usbService
        if (svc != null) {
            svc.updateAutomationConfig(updated)
        } else {
            runCatching { AppPrefsStore.saveAutomation(getApplication(), updated) }
        }
    }

    fun skipSetupAssistant(udid: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            showBanner("Configurando Setup Assistant (${_automationConfig.value.setupLanguage})...")
            val rc = svc.skipSetupAssistant(udid)
            showBanner(
                if (rc == 0) "Setup Assistant configurado com sucesso! Verifique a tela do iPhone."
                else "Setup Assistant retornou código $rc (veja detalhes no Log Ao Vivo)."
            )
        }
    }

    fun exitRecoveryMode(sessionKey: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            val rc = svc.exitRecoveryMode(sessionKey)
            showBanner(
                if (rc == 0) "Comando 'auto-boot true + reboot' enviado! Aguardando iPhone iniciar..."
                else "Falha ao sair do Modo Recovery (rc=$rc)."
            )
        }
    }

    // ------------------- Integração API / ERP (REST / Webhook) ---------------

    fun updateErpConfig(transform: (ErpApiConfig) -> ErpApiConfig) {
        val updated = transform(_erpConfig.value)
        _erpConfig.value = updated
        runCatching { AppPrefsStore.saveErpConfig(getApplication(), updated) }
    }

    fun testErpConnection() {
        val cfg = _erpConfig.value
        viewModelScope.launch {
            _erpBusy.value = true
            val result = ErpApiClient.testConnection(cfg)
            _erpTestResult.value = result
            showBanner(result.second)
            _erpBusy.value = false
        }
    }

    fun syncDeviceToErp(udid: String, event: String = "manual_sync") {
        val device = _devices.value.firstOrNull { it.udid == udid || it.sessionKey == udid } ?: run {
            showBanner("Dispositivo não encontrado para envio ao ERP.")
            return
        }
        val cfg = _erpConfig.value
        val bat = _batteryDetails.value?.takeIf { it.udid == device.udid && it.error == null }
        viewModelScope.launch {
            _erpBusy.value = true
            val rec = ErpApiClient.pushDevice(device, bat, cfg, event)
            _erpSyncHistory.update { listOf(rec) + it.take(49) }
            showBanner(
                if (rec.success) "ERP sincronizado: ${rec.model} (HTTP ${rec.httpCode}, ${rec.latencyMs}ms)"
                else "Erro ERP (${rec.httpCode}): ${rec.responsePreview}"
            )
            _erpBusy.value = false
        }
    }

    fun syncAllDevicesToErp() {
        val targets = _devices.value.filter { it.udid.isNotBlank() }
        if (targets.isEmpty()) {
            showBanner("Nenhum iPhone em modo normal conectado para enviar ao ERP.")
            return
        }
        val cfg = _erpConfig.value
        viewModelScope.launch {
            _erpBusy.value = true
            var okCount = 0
            targets.forEach { dev ->
                val bat = _batteryDetails.value?.takeIf { it.udid == dev.udid && it.error == null }
                val rec = ErpApiClient.pushDevice(dev, bat, cfg, "batch_sync")
                if (rec.success) okCount++
                _erpSyncHistory.update { listOf(rec) + it.take(49) }
            }
            showBanner("Sincronização em lote ERP concluída: $okCount/${targets.size} enviados.")
            _erpBusy.value = false
        }
    }

    fun buildErpPreviewJson(device: AppleDeviceUiState?): String {
        if (device == null) {
            return "{\n  \"info\": \"Conecte um iPhone para visualizar o JSON real que será enviado ao seu ERP.\"\n}"
        }
        val bat = _batteryDetails.value?.takeIf { it.udid == device.udid && it.error == null }
        return ErpApiClient.formatPreviewJson(device, bat, _erpConfig.value, "device_read")
    }

    // ------------------- Smart Flash (IPSW + TSS SHSH2) ----------------------

    fun setFlashMode(mode: SmartFlashMode) {
        _flashMode.value = mode
    }

    private var lastLoadedCatalogProductType: String = ""

    fun refreshDownloadedIpsws() {
        _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
    }

    fun clearStaleCatalogIfModelChanged(productType: String) {
        if (productType.isBlank()) {
            _flashCatalog.value = emptyList()
            lastLoadedCatalogProductType = ""
        } else if (!productType.equals(lastLoadedCatalogProductType, ignoreCase = true)) {
            _flashCatalog.value = emptyList()
            _flashCatalogError.value = null
            lastLoadedCatalogProductType = productType
        }
    }

    fun loadFirmwareCatalog(productType: String) {
        if (productType.isBlank()) {
            _flashCatalog.value = emptyList()
            showBanner("ProductType indisponível. Conecte um iPhone para listar firmwares.")
            return
        }
        clearStaleCatalogIfModelChanged(productType)
        viewModelScope.launch {
            _flashCatalogLoading.value = true
            _flashCatalogError.value = null
            val res = ipswFlashManager.fetchFirmwareCatalog(productType)
            res.onSuccess { list ->
                if (productType.equals(lastLoadedCatalogProductType, ignoreCase = true)) {
                    _flashCatalog.value = list
                }
                _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
            }.onFailure { err ->
                _flashCatalogError.value = err.message ?: "Falha ao consultar api.ipsw.me"
            }
            _flashCatalogLoading.value = false
        }
    }

    fun downloadIpsw(entry: IpswFirmwareEntry, expectedProductType: String = "") {
        if (expectedProductType.isNotBlank() &&
            entry.identifier.isNotBlank() &&
            !entry.identifier.equals(expectedProductType, ignoreCase = true)
        ) {
            showBanner("Bloqueado: firmware ${entry.identifier} não corresponde ao aparelho conectado ($expectedProductType)!")
            return
        }
        ipswDownloadJob?.cancel()
        ipswDownloadJob = viewModelScope.launch {
            val res = ipswFlashManager.downloadFirmware(entry)
            res.onSuccess { file ->
                _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
                _selectedLocalIpswFile.value = file
                _selectedLocalIpswUri.value = null
                _selectedLocalIpswLabel.value = file.name
                showBanner("IPSW pronto: ${file.name}")
            }.onFailure { err ->
                _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
                showBanner("Download cancelado/erro: ${err.message}")
            }
        }
    }

    fun cancelIpswDownload() {
        ipswDownloadJob?.cancel()
        ipswDownloadJob = null
        _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
        showBanner("Download de firmware cancelado.")
    }

    fun selectLocalIpswFile(file: File) {
        _selectedLocalIpswFile.value = file
        _selectedLocalIpswUri.value = null
        _selectedLocalIpswLabel.value = file.name
        _tssResult.value = null
        showBanner("IPSW selecionado: ${file.name}")
    }

    fun deleteLocalIpswFile(file: File) {
        val ok = ipswFlashManager.deleteLocalIpsw(file)
        if (_selectedLocalIpswFile.value?.absolutePath == file.absolutePath) {
            _selectedLocalIpswFile.value = null
            _selectedLocalIpswLabel.value = null
            _tssResult.value = null
        }
        _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
        showBanner(
            if (ok) "IPSW excluído: ${file.name}"
            else "Não foi possível excluir ${file.name}"
        )
    }

    fun selectLocalIpswUri(uri: Uri, displayName: String?) {
        _selectedLocalIpswFile.value = null
        _selectedLocalIpswUri.value = uri
        _selectedLocalIpswLabel.value = displayName ?: uri.lastPathSegment ?: "Firmware.ipsw"
        _tssResult.value = null
        showBanner("IPSW importado: ${_selectedLocalIpswLabel.value}")
    }

    fun verifySelectedIpswTss(device: AppleDeviceUiState?) {
        val file = _selectedLocalIpswFile.value
        val uri = _selectedLocalIpswUri.value
        if (file == null && uri == null) {
            showBanner("Baixe ou importe um arquivo .ipsw primeiro.")
            return
        }
        val rawEcidHex = device?.info?.ecidHex?.takeIf { it.isNotBlank() }
            ?: device?.recoveryInfo?.ecidHex.orEmpty()
        val ecidDec = rawEcidHex
            .removePrefix("0x")
            .removePrefix("0X")
            .trim()
            .toLongOrNull(16)
            ?.toString()
            ?: rawEcidHex.trim()
        val chipIdHex = device?.info?.chipId?.takeIf { it.isNotBlank() }
            ?: device?.recoveryInfo?.cpid.orEmpty()
        val boardIdHex = device?.info?.boardId?.takeIf { it.isNotBlank() }
            ?: device?.recoveryInfo?.bdid.orEmpty()

        if (ecidDec.isBlank() || chipIdHex.isBlank() || boardIdHex.isBlank()) {
            showBanner("Conecte um iPhone (Normal ou Recovery) para obter ECID, ChipID e BoardID reais.")
            return
        }

        viewModelScope.launch {
            _tssVerifying.value = true
            _tssResult.value = null
            val res = ipswFlashManager.verifyLocalIpswWithAppleTss(
                ipswFile = file,
                ipswUri = uri,
                ecidDec = ecidDec,
                chipIdHex = chipIdHex,
                boardIdHex = boardIdHex,
                mode = _flashMode.value
            )
            _tssResult.value = res
            showBanner(
                if (res.signedByApple) "IPSW ASSINADO PELA APPLE! Ticket SHSH2 salvo (${res.ticketBytes} bytes)."
                else (res.error ?: "Apple TSS recusou a assinatura deste firmware.")
            )
            _tssVerifying.value = false
        }
    }

    // ------------------- ERP Phone Center (1-Clique + MCP + IMEI) ------------

    fun openPhoneCenterModal() {
        _phoneCenterConnectError.value = null
        _showPhoneCenterModal.value = true
    }

    fun closePhoneCenterModal() {
        _showPhoneCenterModal.value = false
    }

    fun connectPhoneCenter(baseUrl: String, token: String) {
        if (_phoneCenterConnectBusy.value) return
        viewModelScope.launch {
            _phoneCenterConnectBusy.value = true
            _phoneCenterConnectError.value = null
            val res = PhoneCenterClient.healthCheck(baseUrl, token)
            res.onSuccess { health ->
                val saved = PhoneCenterConfig(
                    baseUrl = baseUrl.trim().trimEnd('/').ifBlank { PhoneCenterConfig.DEFAULT_BASE_URL },
                    token = token.trim(),
                    storeId = health.loja?.id.orEmpty(),
                    storeName = health.loja?.nome.orEmpty().ifBlank { "Phone Center" },
                    connected = true
                )
                PhoneCenterStore.saveConfig(getApplication(), saved)
                _phoneCenterConfig.value = saved
                _showPhoneCenterModal.value = false
                showBanner("Conectado ao Phone Center: ${saved.storeName}")

                // Dispara verificação automática para todos os aparelhos já conectados no Hub
                _devices.value.forEach { dev ->
                    if (dev.info != null) {
                        lookupPhoneCenterImei(dev, force = true)
                    }
                }
            }.onFailure { err ->
                _phoneCenterConnectError.value = err.message ?: "Falha ao autenticar no Phone Center."
            }
            _phoneCenterConnectBusy.value = false
        }
    }

    fun disconnectPhoneCenter() {
        PhoneCenterStore.disconnect(getApplication())
        _phoneCenterConfig.value = PhoneCenterStore.loadConfig(getApplication())
        _phoneCenterLookups.value = emptyMap()
        _phoneCenterConnectError.value = null
        showBanner("Desconectado do Phone Center.")
    }

    fun lookupPhoneCenterImei(device: AppleDeviceUiState, force: Boolean = false) {
        val cfg = _phoneCenterConfig.value
        if (!cfg.isReady) return
        val imei = PhoneCenterNormalizer.cleanImeiOrSerial(device)
        if (imei.isBlank()) return

        val prev = _phoneCenterLookups.value[device.sessionKey]
        if (!force && prev != null && prev.imeiQueried == imei && prev.status != PhoneCenterStockStatus.ERROR) {
            return
        }

        _phoneCenterLookups.update {
            it + (device.sessionKey to PhoneCenterDeviceLookup(
                status = PhoneCenterStockStatus.LOADING,
                imeiQueried = imei
            ))
        }

        viewModelScope.launch {
            val result = PhoneCenterClient.lookupImei(cfg, imei)
            _phoneCenterLookups.update { it + (device.sessionKey to result) }
        }
    }

    fun sendDeviceToPhoneCenter(
        device: AppleDeviceUiState,
        custo: Double = 0.0,
        preco: Double = 0.0,
        overridePayload: com.applebatch.activator.erp.NormalizedPhoneCenterPayload? = null
    ) {
        val cfg = _phoneCenterConfig.value
        if (!cfg.isReady) {
            openPhoneCenterModal()
            showBanner("Conecte-se ao Phone Center primeiro.")
            return
        }
        val key = device.sessionKey
        if (key in _phoneCenterSendingKeys.value) return

        val bat = _batteryDetails.value?.takeIf { it.udid == device.udid && it.error == null }
        val warranty = _appleWarranties.value[device.udid.ifBlank { device.sessionKey }]
        val imei = overridePayload?.imei?.takeIf { it.isNotBlank() } ?: PhoneCenterNormalizer.cleanImeiOrSerial(device)
        val modelo = overridePayload?.modelo?.takeIf { it.isNotBlank() } ?: device.displayModel

        viewModelScope.launch {
            _phoneCenterSendingKeys.update { it + key }
            val result = PhoneCenterClient.registerDevice(cfg, device, bat, custo, preco, overridePayload, warranty)
            appendPhoneCenterHistory(
                PhoneCenterHistoryEntry(
                    action = "Cadastro",
                    modelo = modelo,
                    imei = imei,
                    loja = result.storeName.ifBlank { cfg.storeName },
                    success = result.success,
                    message = result.message
                )
            )
            showBanner(result.message)
            _phoneCenterSendingKeys.update { it - key }
            if (result.success) {
                lookupPhoneCenterImei(device, force = true)
            }
        }
    }

    fun updateDeviceInPhoneCenter(
        device: AppleDeviceUiState,
        imeiOuId: String,
        overridePayload: com.applebatch.activator.erp.NormalizedPhoneCenterPayload? = null
    ) {
        val cfg = _phoneCenterConfig.value
        if (!cfg.isReady) {
            openPhoneCenterModal()
            return
        }
        val key = device.sessionKey
        if (key in _phoneCenterSendingKeys.value) return

        val bat = _batteryDetails.value?.takeIf { it.udid == device.udid && it.error == null }
        val warranty = _appleWarranties.value[device.udid.ifBlank { device.sessionKey }]
        val imei = overridePayload?.imei?.takeIf { it.isNotBlank() } ?: PhoneCenterNormalizer.cleanImeiOrSerial(device)
        val modelo = overridePayload?.modelo?.takeIf { it.isNotBlank() } ?: device.displayModel

        viewModelScope.launch {
            _phoneCenterSendingKeys.update { it + key }
            val result = PhoneCenterClient.updateDevice(cfg, device, bat, imeiOuId, overridePayload, warranty)
            appendPhoneCenterHistory(
                PhoneCenterHistoryEntry(
                    action = "Atualização",
                    modelo = modelo,
                    imei = imei,
                    loja = result.storeName.ifBlank { cfg.storeName },
                    success = result.success,
                    message = result.message
                )
            )
            showBanner(result.message)
            _phoneCenterSendingKeys.update { it - key }
            if (result.success) {
                lookupPhoneCenterImei(device, force = true)
            }
        }
    }

    fun checkAppleWarranty(device: AppleDeviceUiState, force: Boolean = false) {
        val info = device.info ?: return
        val wKey = device.udid.ifBlank { device.sessionKey }
        if (!force && wKey in warrantyQueriedKeys) return
        warrantyQueriedKeys.add(wKey)

        _appleWarranties.update {
            it + (wKey to com.applebatch.activator.erp.AppleWarrantyResult(
                status = com.applebatch.activator.erp.AppleWarrantyStatus.LOADING
            ))
        }

        viewModelScope.launch {
            val res = com.applebatch.activator.erp.AppleWarrantyClient.checkWarranty(
                imei = info.imei,
                serial = info.serialNumber,
                config = _automationConfig.value
            )
            _appleWarranties.update { it + (wKey to res) }
            if (res.status == com.applebatch.activator.erp.AppleWarrantyStatus.ACTIVE && res.obsTag.isNotBlank()) {
                showBanner("Garantia Apple ativa! Será incluído ${res.obsTag} nas observações.")
            } else if (force && res.errorMessage != null) {
                showBanner("Garantia Apple: ${res.errorMessage}")
            }
        }
    }

    fun setManualAppleWarranty(device: AppleDeviceUiState, mmYyInput: String) {
        val wKey = device.udid.ifBlank { device.sessionKey }
        val parsed = com.applebatch.activator.erp.AppleWarrantyClient.createManual(mmYyInput)
        if (parsed == null) {
            showBanner("Data inválida. Use o formato MM/AA (ex: 04/27).")
            return
        }
        warrantyQueriedKeys.add(wKey)
        _appleWarranties.update { it + (wKey to parsed) }
        showBanner("Garantia Apple definida: ${parsed.obsTag} será incluída nas observações!")
    }

    fun clearAppleWarranty(device: AppleDeviceUiState) {
        val wKey = device.udid.ifBlank { device.sessionKey }
        warrantyQueriedKeys.remove(wKey)
        _appleWarranties.update { it - wKey }
    }

    private fun appendPhoneCenterHistory(entry: PhoneCenterHistoryEntry) {
        _phoneCenterHistory.update { cur ->
            val updated = (listOf(entry) + cur).take(50)
            PhoneCenterStore.saveHistory(getApplication(), updated)
            updated
        }
    }

    fun clearPhoneCenterHistory() {
        _phoneCenterHistory.value = emptyList()
        PhoneCenterStore.saveHistory(getApplication(), emptyList())
    }

    // ------------------- Android USB & Cadastro Manual / Barcode IMEI --------

    fun refreshAndroidDevice(sessionKey: String) {
        usbService?.refreshAndroidDevice(sessionKey)
        showBanner("Relendo aparelho Android via USB (ADB / Samsung AT)...")
    }

    fun openManualAddModal() {
        _manualLookupState.value = PhoneCenterDeviceLookup()
        _showManualAddModal.value = true
    }

    fun closeManualAddModal() {
        _showManualAddModal.value = false
    }

    fun lookupManualImei(rawImei: String) {
        val cfg = _phoneCenterConfig.value
        if (!cfg.isReady) {
            openPhoneCenterModal()
            showBanner("Conecte-se ao Phone Center primeiro para consultar IMEI.")
            return
        }
        val clean = rawImei.trim()
        if (clean.isBlank()) return
        _manualLookupState.value = PhoneCenterDeviceLookup(
            status = PhoneCenterStockStatus.LOADING,
            imeiQueried = clean
        )
        viewModelScope.launch {
            _manualLookupState.value = PhoneCenterClient.lookupImei(cfg, clean)
        }
    }

    fun submitManualDeviceToPhoneCenter(
        payload: com.applebatch.activator.erp.NormalizedPhoneCenterPayload,
        custo: Double,
        preco: Double,
        updateExistingId: String? = null
    ) {
        val cfg = _phoneCenterConfig.value
        if (!cfg.isReady) {
            openPhoneCenterModal()
            return
        }
        if (_manualSending.value) return
        viewModelScope.launch {
            _manualSending.value = true
            val result = if (!updateExistingId.isNullOrBlank()) {
                PhoneCenterClient.updateManualPayload(cfg, updateExistingId, payload)
            } else {
                PhoneCenterClient.registerManualPayload(cfg, payload, custo, preco)
            }
            appendPhoneCenterHistory(
                PhoneCenterHistoryEntry(
                    action = if (updateExistingId != null) "Atualização" else "Cadastro",
                    modelo = "${payload.marca} ${payload.modelo}".trim(),
                    imei = payload.imei,
                    loja = result.storeName.ifBlank { cfg.storeName },
                    success = result.success,
                    message = result.message
                )
            )
            showBanner(result.message)
            _manualSending.value = false
            if (result.success) {
                _showManualAddModal.value = false
            }
        }
    }

    // ------------------- Smart Flash Fase 2: Pre-Flight nativo ---------------

    fun runRecoveryFlashPreFlight(device: AppleDeviceUiState?) {
        val svc = usbService ?: return
        if (device == null || !device.isRecoveryOrDfu) {
            showBanner("Coloque o iPhone em Modo Recovery (0x1281) ou DFU (0x1227) primeiro.")
            return
        }
        val ipswFile = _selectedLocalIpswFile.value
        if (ipswFile == null || !ipswFile.exists()) {
            showBanner("Baixe um .ipsw pelo catálogo (ou selecione um IPSW local baixado) para o Pre-Flight libzip.")
            return
        }
        val fd = svc.getRecoveryFd(device.sessionKey)
        if (fd < 0) {
            showBanner("File Descriptor Recovery indisponível. Reconecte o cabo USB.")
            return
        }
        viewModelScope.launch {
            _flashPreFlightBusy.value = true
            _flashPreFlightJson.value = null
            val shshPath = File(
                ipswFlashManager.getShshDirectory(),
                "HW_ApNonce_${_flashMode.value.restoreBehavior}_${System.currentTimeMillis()}.shsh2"
            ).absolutePath
            val json = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                AppleNativeBridge.nativePrepareFlashBundle(
                    fd = fd,
                    ipswPath = ipswFile.absolutePath,
                    restoreBehavior = _flashMode.value.restoreBehavior,
                    shshSavePath = shshPath
                )
            }
            _flashPreFlightJson.value = json
            showBanner(
                if (json.contains("\"readyToFlash\":true")) "Pre-Flight libirecovery + libzip + ApNonce TSS: PRONTO!"
                else "Pre-Flight retornou alerta — veja detalhes na aba Smart Flash."
            )
            _flashPreFlightBusy.value = false
        }
    }

    fun startIpswFlash(device: AppleDeviceUiState?) {
        if (device == null || device.isAndroid) {
            showBanner("Conecte um iPhone (Normal, Recovery ou DFU) para iniciar o Smart Flash.")
            return
        }
        if (_flashStatus.value.isRunning) {
            showBanner("Já existe um Smart Flash em andamento.")
            return
        }

        val localFile = _selectedLocalIpswFile.value
        val localUri = _selectedLocalIpswUri.value
        if ((localFile == null || !localFile.exists()) && localUri == null) {
            showBanner("Baixe ou selecione um firmware .ipsw antes de começar o flash.")
            return
        }

        viewModelScope.launch {
            val ipswFile: File = if (localFile != null && localFile.exists()) {
                localFile
            } else {
                showBanner("Preparando arquivo .ipsw importado...")
                val safeName = (_selectedLocalIpswLabel.value ?: "imported.ipsw")
                    .replace(Regex("[^A-Za-z0-9._-]"), "_")
                val dest = File(ipswFlashManager.getIpswDirectory(), safeName)
                val copied = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    runCatching {
                        getApplication<Application>().contentResolver.openInputStream(localUri!!)?.use { input ->
                            dest.outputStream().use { out ->
                                val buf = ByteArray(1024 * 1024)
                                while (true) {
                                    val n = input.read(buf)
                                    if (n <= 0) break
                                    out.write(buf, 0, n)
                                }
                            }
                        }
                        dest.exists() && dest.length() > 0L
                    }.getOrDefault(false)
                }
                if (!copied) {
                    showBanner("Não foi possível ler o arquivo .ipsw importado.")
                    return@launch
                }
                _selectedLocalIpswFile.value = dest
                _downloadedIpsws.value = ipswFlashManager.listDownloadedIpsws()
                dest
            }

            // Garante que o FD ativo de Recovery/DFU esteja registrado no libirecovery antes de iniciar
            val recFd = usbService?.getRecoveryFd(device.sessionKey) ?: -1
            if (recFd >= 0) {
                AppleNativeBridge.nativeSetRecoveryUsbFd(recFd)
            }

            val rawEcidHex = device.info?.ecidHex?.takeIf { it.isNotBlank() }
                ?: device.recoveryInfo?.ecidHex.orEmpty()
            val ecidDec = rawEcidHex
                .removePrefix("0x")
                .removePrefix("0X")
                .trim()
                .toLongOrNull(16)
                ?.toString()
                ?: device.recoveryInfo?.ecidDec.orEmpty()

            val cacheDir = File(getApplication<Application>().filesDir, "idevicerestore_cache").apply { mkdirs() }
            val eraseMode = _flashMode.value != SmartFlashMode.RETAIN_DATA

            val rc = AppleNativeBridge.nativeStartIpswFlash(
                udid = device.udid,
                ecidDec = ecidDec,
                ipswPath = ipswFile.absolutePath,
                cacheDir = cacheDir.absolutePath,
                eraseMode = eraseMode
            )
            if (rc != 0) {
                showBanner("Não foi possível iniciar o Smart Flash (rc=$rc).")
                return@launch
            }

            showBanner("Smart Flash iniciado! Acompanhe o passo a passo abaixo e não desconecte o cabo USB-C.")
            flashPollingJob?.cancel()
            flashPollingJob = viewModelScope.launch {
                while (true) {
                    val raw = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                        AppleNativeBridge.nativeGetFlashStatusJson()
                    }
                    val parsed = runCatching {
                        flashJson.decodeFromString<FlashExecutionStatus>(raw)
                    }.getOrDefault(_flashStatus.value)
                    _flashStatus.value = parsed

                    if (!parsed.isRunning && parsed.finished) {
                        if (parsed.success) {
                            showBanner("Smart Flash concluído com sucesso! O iPhone está reiniciando.")
                            rescanUsbHub()
                        } else if (parsed.errorMessage.isNotBlank()) {
                            showBanner("Smart Flash falhou: ${parsed.errorMessage}")
                        }
                        break
                    }
                    kotlinx.coroutines.delay(350)
                }
            }
        }
    }

    fun cancelIpswFlash() {
        AppleNativeBridge.nativeCancelIpswFlash()
        showBanner("Cancelamento solicitado ao motor idevicerestore...")
    }

    // ------------------- Samsung Odin Nativo (LOKE v3/v4 + LZ4) --------------

    private val _odinPit = MutableStateFlow<OdinPitResponse?>(null)
    val odinPit: StateFlow<OdinPitResponse?> = _odinPit.asStateFlow()

    private val _odinBusy = MutableStateFlow(false)
    val odinBusy: StateFlow<Boolean> = _odinBusy.asStateFlow()

    private val _odinImportingSlot = MutableStateFlow<OdinSlotType?>(null)
    val odinImportingSlot: StateFlow<OdinSlotType?> = _odinImportingSlot.asStateFlow()

    private val _odinSlots = MutableStateFlow<Map<OdinSlotType, OdinSlotFile>>(emptyMap())
    val odinSlots: StateFlow<Map<OdinSlotType, OdinSlotFile>> = _odinSlots.asStateFlow()

    private val _odinValidation = MutableStateFlow<OdinValidationReport?>(null)
    val odinValidation: StateFlow<OdinValidationReport?> = _odinValidation.asStateFlow()

    private val _odinFlashStatus = MutableStateFlow(OdinFlashStatus())
    val odinFlashStatus: StateFlow<OdinFlashStatus> = _odinFlashStatus.asStateFlow()

    private var odinPollingJob: Job? = null

    private fun recomputeOdinValidation() {
        _odinValidation.value = SamsungOdinManager.buildValidationReport(
            pit = _odinPit.value,
            slots = _odinSlots.value
        )
    }

    fun odinHandshakeAndReadPit(sessionKey: String) {
        val svc = usbService ?: run {
            showBanner("Serviço USB não inicializado.")
            return
        }
        val fd = svc.getOdinFd(sessionKey)
        if (fd < 0) {
            showBanner("Nenhum Samsung em Download Mode detectado no Hub USB-C.")
            return
        }
        viewModelScope.launch {
            _odinBusy.value = true
            val raw = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                AppleNativeBridge.nativeOdinHandshakeAndReadPit(fd)
            }
            val parsed = runCatching {
                flashJson.decodeFromString<OdinPitResponse>(raw)
            }.getOrElse {
                OdinPitResponse(ok = false, error = "Resposta inválida do motor Odin: ${it.message}")
            }
            _odinPit.value = parsed
            recomputeOdinValidation()
            showBanner(
                if (parsed.ok) "LOKE OK! PIT lido com ${parsed.partitions.size} partições."
                else "Falha Odin/LOKE: ${parsed.error ?: "erro desconhecido"}"
            )
            _odinBusy.value = false
        }
    }

    fun odinReboot(sessionKey: String) {
        val svc = usbService ?: return
        viewModelScope.launch {
            _odinBusy.value = true
            val rc = svc.odinReboot(sessionKey)
            showBanner(
                if (rc == 0) "Reboot enviado! Saindo do Download Mode..."
                else "Falha ao reiniciar Samsung Download Mode (rc=$rc)."
            )
            _odinBusy.value = false
        }
    }

    fun odinSelectSlotUri(slot: OdinSlotType, uri: Uri) {
        if (_odinImportingSlot.value != null) {
            showBanner("Aguarde a importação do slot ${_odinImportingSlot.value?.code} concluir.")
            return
        }
        viewModelScope.launch {
            _odinImportingSlot.value = slot
            showBanner("Importando e verificando MD5 de ${slot.code}...")
            runCatching {
                SamsungOdinManager.importAndInspectSlot(getApplication(), slot, uri, verifyMd5 = true)
            }.onSuccess { slotFile ->
                _odinSlots.update { it + (slot to slotFile) }
                recomputeOdinValidation()
                showBanner(
                    if (slotFile.md5Verified == false) "${slot.code} CORROMPIDO: ${slotFile.md5StatusText}"
                    else "${slot.code} carregado (${slotFile.entries.size} partições) • ${slotFile.md5StatusText}"
                )
            }.onFailure { err ->
                showBanner("Erro ao importar ${slot.code}: ${err.message}")
            }
            _odinImportingSlot.value = null
        }
    }

    fun odinClearSlot(slot: OdinSlotType) {
        val prev = _odinSlots.value[slot]
        SamsungOdinManager.clearSlotFile(prev)
        _odinSlots.update { it - slot }
        recomputeOdinValidation()
    }

    fun odinStartFlash(sessionKey: String) {
        val svc = usbService ?: return
        val fd = svc.getOdinFd(sessionKey)
        if (fd < 0) {
            showBanner("Samsung em Download Mode desconectado.")
            return
        }
        val report = _odinValidation.value
        if (report == null || !report.isValid || report.manifestLines.isBlank()) {
            showBanner("Valide o PIT e selecione pelo menos um pacote BL/AP/CP/CSC válido antes de gravar.")
            return
        }
        if (_odinFlashStatus.value.isRunning) {
            showBanner("Já existe um flash Samsung Odin em andamento.")
            return
        }

        val rc = AppleNativeBridge.nativeOdinStartFlash(fd, report.manifestLines)
        if (rc != 0) {
            showBanner("Não foi possível iniciar o flash Odin (rc=$rc).")
            return
        }

        showBanner("Odin Flash iniciado (${report.matched.size} partições)! NÃO desconecte o cabo USB-C.")
        odinPollingJob?.cancel()
        odinPollingJob = viewModelScope.launch {
            while (true) {
                val raw = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    AppleNativeBridge.nativeOdinGetStatusJson()
                }
                val parsed = runCatching {
                    flashJson.decodeFromString<OdinFlashStatus>(raw)
                }.getOrDefault(_odinFlashStatus.value)
                _odinFlashStatus.value = parsed

                if (!parsed.isRunning && parsed.finished) {
                    if (parsed.success) {
                        showBanner("PASS! Flash Samsung Odin concluído e aparelho reiniciando.")
                        rescanUsbHub()
                    } else if (parsed.errorMessage.isNotBlank()) {
                        showBanner("FAIL Odin: ${parsed.errorMessage}")
                    }
                    break
                }
                kotlinx.coroutines.delay(350)
            }
        }
    }

    fun odinCancelFlash() {
        AppleNativeBridge.nativeOdinCancelFlash()
        showBanner("Cancelamento Odin solicitado...")
    }

    fun loadDeviceWallpaper(udid: String, force: Boolean = false) {
        if (udid.isBlank()) return
        if (!force && (wallpaperRequestedUdids.contains(udid) || _deviceWallpapers.value.containsKey(udid))) return
        wallpaperRequestedUdids.add(udid)
        viewModelScope.launch {
            val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                runCatching { AppleNativeBridge.nativeGetDeviceWallpaper(udid) }.getOrNull()
            }
            if (bytes != null && bytes.isNotEmpty()) {
                val bmp = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    runCatching { android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size) }.getOrNull()
                }
                if (bmp != null) {
                    _deviceWallpapers.update { it + (udid to bmp) }
                }
            } else {
                // Permite tentar novamente depois caso o usuário clique em "Confiar" no iPhone
                wallpaperRequestedUdids.remove(udid)
            }
        }
    }

    companion object {
        private const val MAX_LOG_LINES = 600
    }
}

@kotlinx.serialization.Serializable
data class FlashExecutionStatus(
    val isRunning: Boolean = false,
    val finished: Boolean = false,
    val success: Boolean = false,
    val step: Int = 0,
    val stepProgress: Double = 0.0,
    val overallProgress: Double = 0.0,
    val stepLabel: String = "",
    val lastLogLine: String = "",
    val errorMessage: String = ""
)
