package com.applebatch.activator

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.nativebridge.AppleNativeBridge
import com.applebatch.activator.ui.BatchDashboardScreen
import com.applebatch.activator.ui.DashboardViewModel
import com.applebatch.activator.ui.theme.AppleBatchTheme
import com.applebatch.activator.usb.AppleUsbService
import java.io.File

class MainActivity : ComponentActivity() {

    private val viewModel: DashboardViewModel by viewModels()
    private var boundService: AppleUsbService? = null
    private var isBound = false

    private val runtimePermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* Conceder RECORD_AUDIO + CAMERA libera o botão "Sempre" no diálogo USB do Android 10–16 */ }

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val usbService = (service as? AppleUsbService.LocalBinder)?.getService() ?: return
            boundService = usbService
            isBound = true
            viewModel.attachUsbService(usbService)
            handleUsbIntentIfPresent(intent)
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            isBound = false
            boundService = null
            viewModel.detachUsbService()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        installCrashRecorder()
        reportPreviousCrashIfAny()
        requestNotificationPermissionIfNeeded()

        setContent {
            val isDark by viewModel.isDarkTheme.collectAsStateWithLifecycle()
            AppleBatchTheme(darkTheme = isDark) {
                BatchDashboardScreen(viewModel = viewModel)
            }
        }

        // Inicia como Bound + Started Service enquanto a Activity está em primeiro plano,
        // evitando ForegroundServiceStartNotAllowedException / SecurityException no Android 14–16.
        val svcIntent = Intent(this, AppleUsbService::class.java)
        runCatching { startService(svcIntent) }
            .onFailure { err ->
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.WARN,
                    "Main",
                    "startService aviso: ${err.javaClass.simpleName}: ${err.message}"
                )
            }
        runCatching { bindService(svcIntent, serviceConnection, Context.BIND_AUTO_CREATE) }
            .onFailure { err ->
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.ERROR,
                    "Main",
                    "Falha ao vincular AppleUsbService: ${err.javaClass.simpleName}: ${err.message}"
                )
            }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleUsbIntentIfPresent(intent)
    }

    override fun onDestroy() {
        if (isBound) {
            runCatching { unbindService(serviceConnection) }
            isBound = false
        }
        viewModel.detachUsbService()
        super.onDestroy()
    }

    private fun handleUsbIntentIfPresent(intent: Intent?) {
        if (intent?.action != UsbManager.ACTION_USB_DEVICE_ATTACHED) return
        val device = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
        } ?: return

        if (device.vendorId == AppleUsbService.APPLE_VENDOR_ID ||
            com.applebatch.activator.usb.AndroidUsbInspector.isSupportedAndroidVendor(device.vendorId)
        ) {
            boundService?.handleAttachedAppleDevice(device)
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        val needed = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
            // Necessárias no Android 10–16 para desbloquear o botão "Sempre" no diálogo USB de iPhones (Audio/PTP)
            add(Manifest.permission.RECORD_AUDIO)
            add(Manifest.permission.CAMERA)
        }.filter { perm ->
            ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isNotEmpty()) {
            runCatching { runtimePermissionsLauncher.launch(needed.toTypedArray()) }
        }
    }

    private fun installCrashRecorder() {
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        val crashFile = File(filesDir, "last_crash.txt")
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            runCatching {
                crashFile.writeText(
                    "Thread: ${thread.name}\n${throwable.stackTraceToString()}",
                    Charsets.UTF_8
                )
            }
            prev?.uncaughtException(thread, throwable)
        }
    }

    private fun reportPreviousCrashIfAny() {
        val crashFile = File(filesDir, "last_crash.txt")
        if (crashFile.exists()) {
            val text = runCatching { crashFile.readText(Charsets.UTF_8) }.getOrNull().orEmpty()
            crashFile.delete()
            if (text.isNotBlank()) {
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.ERROR,
                    "CrashLog",
                    "Crash anterior detectado:\n${text.take(800)}"
                )
            }
        }
    }
}
