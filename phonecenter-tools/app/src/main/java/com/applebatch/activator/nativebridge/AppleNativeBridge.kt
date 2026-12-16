package com.applebatch.activator.nativebridge

import com.applebatch.activator.model.ConsoleLogEntry
import com.applebatch.activator.model.NativeLogLevel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import java.util.concurrent.atomic.AtomicLong

/**
 * Bridge JNI singleton para a engine nativa ARM64 `libapplebatch_jni.so`.
 * Expõe todos os protocolos estilo 3uTools (lockdownd, diagnostics_relay,
 * mobileactivationd, installation_proxy, afc, syslog_relay e usbmuxd embarcado).
 */
object AppleNativeBridge {

    private val logSeq = AtomicLong(0L)
    private val _logEvents = MutableSharedFlow<ConsoleLogEntry>(
        replay = 300,
        extraBufferCapacity = 1024
    )
    val logEvents: SharedFlow<ConsoleLogEntry> = _logEvents.asSharedFlow()

    @Volatile
    var isNativeLibraryLoaded: Boolean = false
        private set

    init {
        try {
            System.loadLibrary("applebatch_jni")
            isNativeLibraryLoaded = true
        } catch (t: Throwable) {
            isNativeLibraryLoaded = false
            emitAppLog(
                NativeLogLevel.ERROR,
                "JNI",
                "Falha ao carregar libapplebatch_jni.so (arm64-v8a): ${t.javaClass.simpleName}: ${t.message}"
            )
        }
    }

    @JvmStatic
    fun onNativeLog(level: Int, tag: String, message: String) {
        _logEvents.tryEmit(
            ConsoleLogEntry(
                id = logSeq.incrementAndGet(),
                timestampMs = System.currentTimeMillis(),
                level = NativeLogLevel.fromCode(level),
                tag = tag,
                message = message
            )
        )
    }

    fun emitAppLog(level: NativeLogLevel, tag: String, message: String) {
        _logEvents.tryEmit(
            ConsoleLogEntry(
                id = logSeq.incrementAndGet(),
                timestampMs = System.currentTimeMillis(),
                level = level,
                tag = tag,
                message = message
            )
        )
    }

    // Lifecycle & USB Host FD injection
    @JvmStatic
    external fun nativeInitialize(socketPath: String, lockdownDir: String, caBundlePath: String): Int

    @JvmStatic
    external fun nativeShutdown()

    @JvmStatic
    external fun nativeRegisterUsbDevice(fd: Int, busNum: Int, devAddr: Int): String

    @JvmStatic
    external fun nativeUnregisterUsbDevice(fd: Int)

    // Diagnostics & 3uTools Device Info
    @JvmStatic
    external fun nativeGetDeviceInfo(udid: String): String

    @JvmStatic
    external fun nativeGetFullDeviceDetails(udid: String): String

    @JvmStatic
    external fun nativeGetBatteryDetails(udid: String): String

    // Activation & Toolbox Controls
    @JvmStatic
    external fun nativeActivateDevice(udid: String): Int

    @JvmStatic
    external fun nativeDeactivateDevice(udid: String): Int

    @JvmStatic
    external fun nativePairDevice(udid: String): Int

    @JvmStatic
    external fun nativeRestartDevice(udid: String): Int

    @JvmStatic
    external fun nativeShutdownDevice(udid: String): Int

    @JvmStatic
    external fun nativeEnterRecovery(udid: String): Int

    // Apps (installation_proxy)
    @JvmStatic
    external fun nativeListInstalledApps(udid: String): String

    @JvmStatic
    external fun nativeUninstallApp(udid: String, bundleId: String): Int

    // Files (AFC)
    @JvmStatic
    external fun nativeListAfcDirectory(udid: String, path: String): String

    // Realtime iOS Syslog (syslog_relay)
    @JvmStatic
    external fun nativeStartSyslog(udid: String): Int

    @JvmStatic
    external fun nativeStopSyslog()

    // Skip Setup Assistant (PurpleBuddy + MCInstall CloudConfiguration + ActivationStateAcknowledged)
    @JvmStatic
    external fun nativeSkipSetupAssistant(udid: String, languageCode: String, restartAfter: Boolean): Int

    // Smart Flash / Recovery & DFU non-root via Android USB FD + libtatsu TSS (gs.apple.com)
    @JvmStatic
    external fun nativeInspectRecoveryDevice(fd: Int): String

    @JvmStatic
    external fun nativeExitRecoveryMode(fd: Int): Int

    @JvmStatic
    external fun nativeVerifyIpswAndFetchTss(
        manifestBytes: ByteArray,
        ecidDec: String,
        chipIdHex: String,
        boardIdHex: String,
        restoreBehavior: String,
        shshSavePath: String
    ): String

    // Smart Flash Fase 2: libirecovery (Android FD) + libzip (IPSW stream) + ApNonce real TSS
    @JvmStatic
    external fun nativeIrecoveryInspectAndEnv(fd: Int): String

    @JvmStatic
    external fun nativePrepareFlashBundle(
        fd: Int,
        ipswPath: String,
        restoreBehavior: String,
        shshSavePath: String
    ): String

    // Smart Flash Completo (idevicerestore ARM64 + ponte de FD Recovery/DFU sem root)
    @JvmStatic
    external fun nativeSetRecoveryUsbFd(fd: Int)

    @JvmStatic
    external fun nativeStartIpswFlash(
        udid: String,
        ecidDec: String,
        ipswPath: String,
        cacheDir: String,
        eraseMode: Boolean
    ): Int

    @JvmStatic
    external fun nativeGetFlashStatusJson(): String

    @JvmStatic
    external fun nativeCancelIpswFlash()

    // Samsung Odin Nativo (LOKE v3/v4 + PIT + Streaming LZ4 sem Root)
    @JvmStatic
    external fun nativeOdinHandshakeAndReadPit(fd: Int): String

    @JvmStatic
    external fun nativeOdinReboot(fd: Int): Int

    @JvmStatic
    external fun nativeOdinStartFlash(fd: Int, manifestLines: String): Int

    @JvmStatic
    external fun nativeOdinGetStatusJson(): String

    @JvmStatic
    external fun nativeOdinCancelFlash()

    // Leitura do Wallpaper real do iPhone via SpringBoardServices (sbservices)
    @JvmStatic
    external fun nativeGetDeviceWallpaper(udid: String): ByteArray?
}
