package com.applebatch.activator.usb

import android.content.Context
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.util.Base64
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.nativebridge.AppleNativeBridge
import kotlinx.serialization.Serializable
import java.io.File
import java.math.BigInteger
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.interfaces.RSAPublicKey
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import java.util.Locale

@Serializable
data class AndroidDeviceInfo(
    val brand: String = "",
    val modelCode: String = "",
    val marketingModel: String = "",
    val androidVersion: String = "",
    val buildVersion: String = "",
    val serialNumber: String = "",
    val imei: String = "",
    val storageGb: Int = -1,
    val batteryLevel: Int = -1,
    val batteryHealth: String = "",
    val batteryVoltageMv: Int = -1,
    val batteryTempC: Double = -1.0,
    val batteryCycles: Int = -1,
    val readMethod: String = "USB Descriptor", // "Samsung AT" | "ADB USB" | "USB Descriptor"
    val adbAuthorized: Boolean = false,
    val note: String = ""
)

/**
 * Inspetor USB nativo sem root para aparelhos Android (Samsung, Xiaomi, Motorola, Realme, etc.):
 *  1. Samsung CDC-ACM Modem AT (`AT+DEVCONINFO`, `AT+CGSN`): lê Modelo, Serial, Firmware e IMEI sem Depuração USB.
 *  2. Protocolo ADB sobre USB nativo (`CNXN` / `AUTH` RSA-2048 / `OPEN("shell:...")`): lê props, bateria, storage e IMEI.
 *  3. Fallback USB Descriptor: exibe fabricante, produto e serial mesmo bloqueado/MTP.
 */
object AndroidUsbInspector {

    const val VID_SAMSUNG = 0x04E8
    const val VID_XIAOMI = 0x2717
    const val VID_MOTOROLA = 0x22B8
    const val VID_GOOGLE = 0x18D1
    const val VID_HUAWEI = 0x12D1
    const val VID_ONEPLUS = 0x2A70
    const val VID_OPPO_REALME = 0x22D9
    const val VID_VIVO = 0x2D95
    const val VID_LG = 0x1004
    const val VID_QUALCOMM = 0x05C6
    const val VID_MEDIATEK = 0x0E8D

    val SUPPORTED_ANDROID_VIDS = setOf(
        VID_SAMSUNG, VID_XIAOMI, VID_MOTOROLA, VID_GOOGLE, VID_HUAWEI,
        VID_ONEPLUS, VID_OPPO_REALME, VID_VIVO, VID_LG, VID_QUALCOMM, VID_MEDIATEK
    )

    fun isSupportedAndroidVendor(vendorId: Int): Boolean = vendorId in SUPPORTED_ANDROID_VIDS

    fun resolveBrandFromVid(vendorId: Int, fallbackManufacturer: String?): String {
        val mfr = fallbackManufacturer?.trim().orEmpty()
        return when (vendorId) {
            VID_SAMSUNG -> "Samsung"
            VID_XIAOMI -> "Xiaomi"
            VID_MOTOROLA -> "Motorola"
            VID_GOOGLE -> "Google"
            VID_HUAWEI -> "Huawei"
            VID_ONEPLUS -> "OnePlus"
            VID_OPPO_REALME -> if (mfr.contains("realme", true)) "Realme" else "OPPO"
            VID_VIVO -> "Vivo"
            VID_LG -> "LG"
            VID_QUALCOMM -> if (mfr.isNotBlank()) mfr else "Android (Qualcomm)"
            VID_MEDIATEK -> if (mfr.isNotBlank()) mfr else "Android (MediaTek)"
            else -> mfr.ifBlank { "Android" }
        }
    }

    fun inspect(
        context: Context,
        device: UsbDevice,
        connection: UsbDeviceConnection
    ): AndroidDeviceInfo {
        val baseBrand = resolveBrandFromVid(device.vendorId, device.manufacturerName)
        val descSerial = runCatching { device.serialNumber.orEmpty() }.getOrDefault("")
        val descProduct = device.productName.orEmpty().trim()

        var info = AndroidDeviceInfo(
            brand = baseBrand,
            modelCode = descProduct,
            marketingModel = resolveSamsungMarketingName(descProduct) ?: descProduct.ifBlank { "$baseBrand Android" },
            serialNumber = descSerial,
            readMethod = "USB Descriptor",
            note = "Conectado via USB (ative Depuração USB para bateria/armazenamento completos)"
        )

        // 1. Tenta ADB sobre USB (qualquer marca com Depuração USB ativa)
        val adbIface = findAdbInterface(device)
        if (adbIface != null) {
            val adbResult = runCatching { inspectViaAdb(context, connection, adbIface, info) }.getOrNull()
            if (adbResult != null) {
                info = adbResult
            }
        }

        // 2. Se for Samsung (ou ainda faltar IMEI), tenta porta AT CDC-ACM (funciona SEM Depuração USB!)
        if (device.vendorId == VID_SAMSUNG && info.imei.isBlank()) {
            val atResult = runCatching { inspectViaSamsungAt(device, connection, info) }.getOrNull()
            if (atResult != null) {
                info = atResult
            }
        }

        return info
    }

    // =========================================================================
    // 1. Samsung CDC-ACM AT Modem (`AT+DEVCONINFO`, `AT+CGSN`)
    // =========================================================================

    private fun inspectViaSamsungAt(
        device: UsbDevice,
        connection: UsbDeviceConnection,
        base: AndroidDeviceInfo
    ): AndroidDeviceInfo? {
        var dataIface: UsbInterface? = null
        var ctrlIface: UsbInterface? = null
        var epIn: UsbEndpoint? = null
        var epOut: UsbEndpoint? = null

        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            if (iface.interfaceClass == UsbConstants.USB_CLASS_COMM && iface.interfaceSubclass == 2) {
                ctrlIface = iface
            }
            if (iface.interfaceClass == UsbConstants.USB_CLASS_CDC_DATA ||
                (iface.interfaceClass == UsbConstants.USB_CLASS_VENDOR_SPEC && iface.endpointCount >= 2)
            ) {
                var inCand: UsbEndpoint? = null
                var outCand: UsbEndpoint? = null
                for (e in 0 until iface.endpointCount) {
                    val ep = iface.getEndpoint(e)
                    if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                        if (ep.direction == UsbConstants.USB_DIR_IN) inCand = ep
                        else if (ep.direction == UsbConstants.USB_DIR_OUT) outCand = ep
                    }
                }
                if (inCand != null && outCand != null) {
                    // Evita confundir com interface ADB (0xFF/0x42/0x01)
                    val isAdb = iface.interfaceClass == 0xFF && iface.interfaceSubclass == 0x42 && iface.interfaceProtocol == 0x01
                    if (!isAdb) {
                        dataIface = iface
                        epIn = inCand
                        epOut = outCand
                        break
                    }
                }
            }
        }

        if (dataIface == null || epIn == null || epOut == null) return null

        val claimedCtrl = ctrlIface?.let { connection.claimInterface(it, true) } ?: false
        if (!connection.claimInterface(dataIface, true)) {
            if (claimedCtrl) ctrlIface?.let { connection.releaseInterface(it) }
            return null
        }

        try {
            // SET_CONTROL_LINE_STATE (DTR | RTS = 0x03) + SET_LINE_CODING (115200 8N1)
            val ctrlIdx = ctrlIface?.id ?: 0
            connection.controlTransfer(0x21, 0x22, 0x03, ctrlIdx, null, 0, 500)
            val lineCoding = byteArrayOf(0x00, 0xC2.toByte(), 0x01, 0x00, 0x00, 0x00, 0x08)
            connection.controlTransfer(0x21, 0x20, 0, ctrlIdx, lineCoding, lineCoding.size, 500)

            sendAtCommand(connection, epOut, epIn, "AT\r\n")
            val devConInfo = sendAtCommand(connection, epOut, epIn, "AT+DEVCONINFO\r\n")
            val cgsn = sendAtCommand(connection, epOut, epIn, "AT+CGSN\r\n")

            if (devConInfo.isBlank() && cgsn.isBlank()) return null

            val mn = Regex("""MN\(([^)]+)\)""").find(devConInfo)?.groupValues?.get(1)?.trim().orEmpty()
            val sn = Regex("""SN\(([^)]+)\)""").find(devConInfo)?.groupValues?.get(1)?.trim().orEmpty()
            val ver = Regex("""VER\(([^)]+)\)""").find(devConInfo)?.groupValues?.get(1)?.trim().orEmpty()
            val imeiFromDev = Regex("""IMEI\(([^)]+)\)""").find(devConInfo)?.groupValues?.get(1)?.filter { it.isDigit() }.orEmpty()
            val imeiFromCgsn = Regex("""\b(\d{15})\b""").find(cgsn)?.groupValues?.get(1).orEmpty()
            val imei = imeiFromDev.ifBlank { imeiFromCgsn }

            val modelCode = mn.ifBlank { base.modelCode }
            val marketing = resolveSamsungMarketingName(modelCode) ?: base.marketingModel

            AppleNativeBridge.emitAppLog(
                NativeLogLevel.SUCCESS,
                "AndroidAT",
                "Samsung AT lido: $marketing ($modelCode) • SN=$sn • IMEI=${imei.ifBlank { "—" }}"
            )

            return base.copy(
                brand = "Samsung",
                modelCode = modelCode,
                marketingModel = marketing,
                buildVersion = ver.ifBlank { base.buildVersion },
                serialNumber = sn.ifBlank { base.serialNumber },
                imei = imei.ifBlank { base.imei },
                readMethod = if (base.adbAuthorized) "ADB + Samsung AT" else "Samsung AT (sem Depuração USB)",
                note = "Leitura Samsung AT concluída"
            )
        } finally {
            connection.releaseInterface(dataIface)
            if (claimedCtrl) ctrlIface?.let { connection.releaseInterface(it) }
        }
    }

    private fun sendAtCommand(
        connection: UsbDeviceConnection,
        epOut: UsbEndpoint,
        epIn: UsbEndpoint,
        cmd: String
    ): String {
        val bytes = cmd.toByteArray(Charsets.US_ASCII)
        if (connection.bulkTransfer(epOut, bytes, bytes.size, 800) < 0) return ""
        val buf = ByteArray(2048)
        val sb = StringBuilder()
        val deadline = System.currentTimeMillis() + 1200L
        while (System.currentTimeMillis() < deadline) {
            val n = connection.bulkTransfer(epIn, buf, buf.size, 300)
            if (n > 0) {
                sb.append(String(buf, 0, n, Charsets.US_ASCII))
                if (sb.contains("OK") || sb.contains("ERROR")) break
            } else {
                if (sb.isNotEmpty()) break
            }
        }
        return sb.toString().trim()
    }

    // =========================================================================
    // 2. Protocolo ADB sobre USB nativo (sem root)
    // =========================================================================

    private const val A_CNXN = 0x4E584E43
    private const val A_AUTH = 0x48545541
    private const val A_OPEN = 0x4E45504F
    private const val A_OKAY = 0x59414B4F
    private const val A_CLSE = 0x45534C43
    private const val A_WRTE = 0x45545257
    private const val ADB_AUTH_TOKEN = 1
    private const val ADB_AUTH_SIGNATURE = 2
    private const val ADB_AUTH_RSAPUBLICKEY = 3

    private data class AdbPacket(
        val command: Int,
        val arg0: Int,
        val arg1: Int,
        val payload: ByteArray
    )

    private fun findAdbInterface(device: UsbDevice): UsbInterface? {
        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            if (iface.interfaceClass == 0xFF &&
                iface.interfaceSubclass == 0x42 &&
                iface.interfaceProtocol == 0x01 &&
                iface.endpointCount >= 2
            ) {
                return iface
            }
        }
        return null
    }

    private fun inspectViaAdb(
        context: Context,
        connection: UsbDeviceConnection,
        iface: UsbInterface,
        base: AndroidDeviceInfo
    ): AndroidDeviceInfo? {
        var epIn: UsbEndpoint? = null
        var epOut: UsbEndpoint? = null
        for (i in 0 until iface.endpointCount) {
            val ep = iface.getEndpoint(i)
            if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                if (ep.direction == UsbConstants.USB_DIR_IN) epIn = ep
                else if (ep.direction == UsbConstants.USB_DIR_OUT) epOut = ep
            }
        }
        if (epIn == null || epOut == null) return null
        if (!connection.claimInterface(iface, true)) return null

        try {
            val keyPair = loadOrCreateAdbKeyPair(context)
            sendAdbPacket(connection, epOut, A_CNXN, 0x01000000, 256 * 1024, "host::PhoneCenterTools\u0000".toByteArray())

            var sentSignature = false
            var authorized = false
            val authDeadline = System.currentTimeMillis() + 6_000L

            while (System.currentTimeMillis() < authDeadline) {
                val pkt = readAdbPacket(connection, epIn, 1500) ?: break
                when (pkt.command) {
                    A_CNXN -> {
                        authorized = true
                        break
                    }
                    A_AUTH -> {
                        if (pkt.arg0 == ADB_AUTH_TOKEN) {
                            if (!sentSignature) {
                                sentSignature = true
                                val sig = signAdbToken(keyPair, pkt.payload)
                                sendAdbPacket(connection, epOut, A_AUTH, ADB_AUTH_SIGNATURE, 0, sig)
                            } else {
                                val pub = encodeAdbPublicKey(keyPair.public as RSAPublicKey)
                                sendAdbPacket(connection, epOut, A_AUTH, ADB_AUTH_RSAPUBLICKEY, 0, pub)
                                AppleNativeBridge.emitAppLog(
                                    NativeLogLevel.INFO,
                                    "AndroidADB",
                                    "Chave ADB enviada — aceite 'Permitir depuração USB' na tela do Android."
                                )
                            }
                        }
                    }
                }
            }

            if (!authorized) {
                return base.copy(
                    readMethod = "ADB (Aguardando autorização)",
                    adbAuthorized = false,
                    note = "Aceite 'Permitir depuração USB' na tela do Android e clique em Atualizar."
                )
            }

            val props = runAdbShell(
                connection, epOut, epIn, 1,
                "getprop ro.product.manufacturer; echo '---'; " +
                    "getprop ro.product.marketname; echo '---'; " +
                    "getprop ro.product.model; echo '---'; " +
                    "getprop ro.build.version.release; echo '---'; " +
                    "getprop ro.build.display.id; echo '---'; " +
                    "getprop ro.serialno"
            ).split("---").map { it.trim() }

            val batOut = runAdbShell(connection, epOut, epIn, 2, "dumpsys battery")
            val dfOut = runAdbShell(connection, epOut, epIn, 3, "df -k /data | tail -n 1")
            val imeiOut = runAdbShell(connection, epOut, epIn, 4, "service call iphonesubinfo 1")

            val mfr = props.getOrNull(0).orEmpty().ifBlank { base.brand }
            val market = props.getOrNull(1).orEmpty()
            val modelCode = props.getOrNull(2).orEmpty().ifBlank { base.modelCode }
            val androidVer = props.getOrNull(3).orEmpty()
            val buildId = props.getOrNull(4).orEmpty()
            val serial = props.getOrNull(5).orEmpty().ifBlank { base.serialNumber }

            val batLevel = Regex("""level:\s*(\d+)""").find(batOut)?.groupValues?.get(1)?.toIntOrNull() ?: -1
            val batVolt = Regex("""voltage:\s*(\d+)""").find(batOut)?.groupValues?.get(1)?.toIntOrNull() ?: -1
            val batTempRaw = Regex("""temperature:\s*(\d+)""").find(batOut)?.groupValues?.get(1)?.toDoubleOrNull() ?: -1.0
            val batTempC = if (batTempRaw > 0) batTempRaw / 10.0 else -1.0
            val batHealthCode = Regex("""health:\s*(\d+)""").find(batOut)?.groupValues?.get(1)?.toIntOrNull() ?: -1
            val batHealth = when (batHealthCode) {
                2 -> "Boa"
                3 -> "Superaquecida"
                4 -> "Ruim"
                5 -> "Sobretensão"
                else -> ""
            }
            val batCycles = Regex("""mSavedBatteryUsage:\s*(\d+)""").find(batOut)?.groupValues?.get(1)?.toIntOrNull()?.div(100)
                ?: Regex("""cycle_count:\s*(\d+)""").find(batOut)?.groupValues?.get(1)?.toIntOrNull()
                ?: -1

            val totalKb = dfOut.trim().split(Regex("\\s+")).getOrNull(1)?.toLongOrNull() ?: -1L
            val storageGb = if (totalKb > 0L) normalizeNominalGbFromKb(totalKb) else -1
            val imei = decodeAndroidParcelString(imeiOut).filter { it.isDigit() }.take(15)

            val niceBrand = mfr.replaceFirstChar { it.uppercase(Locale.ROOT) }
            val niceModel = market.ifBlank { resolveSamsungMarketingName(modelCode) ?: modelCode.ifBlank { base.marketingModel } }

            AppleNativeBridge.emitAppLog(
                NativeLogLevel.SUCCESS,
                "AndroidADB",
                "ADB lido: $niceBrand $niceModel • Android $androidVer • ${storageGb}GB • Bat=$batLevel% • IMEI=${imei.ifBlank { "—" }}"
            )

            return base.copy(
                brand = niceBrand,
                modelCode = modelCode,
                marketingModel = niceModel,
                androidVersion = androidVer,
                buildVersion = buildId,
                serialNumber = serial,
                imei = imei.ifBlank { base.imei },
                storageGb = storageGb,
                batteryLevel = batLevel,
                batteryHealth = batHealth,
                batteryVoltageMv = batVolt,
                batteryTempC = batTempC,
                batteryCycles = batCycles,
                readMethod = "ADB USB",
                adbAuthorized = true,
                note = "Leitura ADB completa concluída"
            )
        } finally {
            connection.releaseInterface(iface)
        }
    }

    private fun runAdbShell(
        connection: UsbDeviceConnection,
        epOut: UsbEndpoint,
        epIn: UsbEndpoint,
        localId: Int,
        command: String
    ): String {
        val dest = "shell:$command\u0000".toByteArray(Charsets.UTF_8)
        sendAdbPacket(connection, epOut, A_OPEN, localId, 0, dest)
        val sb = StringBuilder()
        var remoteId = 0
        val deadline = System.currentTimeMillis() + 3_000L
        while (System.currentTimeMillis() < deadline) {
            val pkt = readAdbPacket(connection, epIn, 800) ?: break
            when (pkt.command) {
                A_OKAY -> if (remoteId == 0) remoteId = pkt.arg0
                A_WRTE -> {
                    sb.append(String(pkt.payload, Charsets.UTF_8))
                    sendAdbPacket(connection, epOut, A_OKAY, localId, pkt.arg0, ByteArray(0))
                }
                A_CLSE -> {
                    sendAdbPacket(connection, epOut, A_CLSE, localId, pkt.arg0, ByteArray(0))
                    break
                }
            }
        }
        return sb.toString()
    }

    private fun sendAdbPacket(
        connection: UsbDeviceConnection,
        epOut: UsbEndpoint,
        command: Int,
        arg0: Int,
        arg1: Int,
        payload: ByteArray
    ) {
        var csum = 0
        for (b in payload) csum += (b.toInt() and 0xFF)
        val header = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN).apply {
            putInt(command)
            putInt(arg0)
            putInt(arg1)
            putInt(payload.size)
            putInt(csum)
            putInt(command xor -1)
        }.array()
        connection.bulkTransfer(epOut, header, header.size, 1000)
        if (payload.isNotEmpty()) {
            connection.bulkTransfer(epOut, payload, payload.size, 1500)
        }
    }

    private fun readAdbPacket(
        connection: UsbDeviceConnection,
        epIn: UsbEndpoint,
        timeoutMs: Int
    ): AdbPacket? {
        val hdr = ByteArray(24)
        val n = connection.bulkTransfer(epIn, hdr, hdr.size, timeoutMs)
        if (n < 24) return null
        val bb = ByteBuffer.wrap(hdr).order(ByteOrder.LITTLE_ENDIAN)
        val cmd = bb.int
        val arg0 = bb.int
        val arg1 = bb.int
        val dataLen = bb.int
        bb.int // checksum
        bb.int // magic
        val payload = if (dataLen in 1..65536) {
            val out = ByteArray(dataLen)
            var off = 0
            while (off < dataLen) {
                val r = connection.bulkTransfer(epIn, out, off, dataLen - off, timeoutMs)
                if (r <= 0) break
                off += r
            }
            out
        } else {
            ByteArray(0)
        }
        return AdbPacket(cmd, arg0, arg1, payload)
    }

    private fun loadOrCreateAdbKeyPair(context: Context): KeyPair {
        val privFile = File(context.filesDir, "adb_priv.der")
        val pubFile = File(context.filesDir, "adb_pub.der")
        if (privFile.exists() && pubFile.exists()) {
            val kf = KeyFactory.getInstance("RSA")
            val priv = kf.generatePrivate(PKCS8EncodedKeySpec(privFile.readBytes()))
            val pub = kf.generatePublic(X509EncodedKeySpec(pubFile.readBytes()))
            return KeyPair(pub, priv)
        }
        val kpg = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }
        val kp = kpg.generateKeyPair()
        privFile.writeBytes(kp.private.encoded)
        pubFile.writeBytes(kp.public.encoded)
        return kp
    }

    private fun signAdbToken(kp: KeyPair, token: ByteArray): ByteArray {
        val sig = Signature.getInstance("SHA1withRSA")
        sig.initSign(kp.private)
        sig.update(token)
        return sig.sign()
    }

    private fun encodeAdbPublicKey(pub: RSAPublicKey): ByteArray {
        // Formato estruturado RSAPublicKey do ADB (524 bytes + base64 + " PhoneCenterTools\0")
        val nWords = 64
        val r32 = BigInteger.ZERO.setBit(32)
        val n = pub.modulus
        val r = BigInteger.ZERO.setBit(nWords * 32)
        val rr = r.modPow(BigInteger.valueOf(2), n)
        val n0inv = n.modInverse(r32).negate().mod(r32).toLong().toInt()

        val buf = ByteBuffer.allocate(524).order(ByteOrder.LITTLE_ENDIAN)
        buf.putInt(nWords)
        buf.putInt(n0inv)
        var tmpN = n
        for (i in 0 until nWords) {
            buf.putInt(tmpN.and(BigInteger.valueOf(0xFFFFFFFFL)).toInt())
            tmpN = tmpN.shiftRight(32)
        }
        var tmpRR = rr
        for (i in 0 until nWords) {
            buf.putInt(tmpRR.and(BigInteger.valueOf(0xFFFFFFFFL)).toInt())
            tmpRR = tmpRR.shiftRight(32)
        }
        buf.putInt(pub.publicExponent.toInt())
        val b64 = Base64.encodeToString(buf.array(), Base64.NO_WRAP)
        return "$b64 PhoneCenterTools\u0000".toByteArray(Charsets.US_ASCII)
    }

    private fun decodeAndroidParcelString(parcelText: String): String {
        val sb = StringBuilder()
        Regex("""'([^']*)'""").findAll(parcelText).forEach { m ->
            m.groupValues[1].forEach { ch ->
                if (ch.isDigit()) sb.append(ch)
            }
        }
        return sb.toString()
    }

    private fun normalizeNominalGbFromKb(kb: Long): Int {
        val gb = kb / (1024.0 * 1024.0)
        return when {
            gb > 700 -> 1024
            gb > 350 -> 512
            gb > 170 -> 256
            gb > 80 -> 128
            gb > 40 -> 64
            gb > 20 -> 32
            else -> 16
        }
    }

    fun resolveSamsungMarketingName(code: String): String? {
        val c = code.uppercase(Locale.ROOT).trim()
        return when {
            c.startsWith("SM-S938") -> "Galaxy S25 Ultra"
            c.startsWith("SM-S936") -> "Galaxy S25+"
            c.startsWith("SM-S931") -> "Galaxy S25"
            c.startsWith("SM-S928") -> "Galaxy S24 Ultra"
            c.startsWith("SM-S926") -> "Galaxy S24+"
            c.startsWith("SM-S921") -> "Galaxy S24"
            c.startsWith("SM-S721") -> "Galaxy S24 FE"
            c.startsWith("SM-S918") -> "Galaxy S23 Ultra"
            c.startsWith("SM-S916") -> "Galaxy S23+"
            c.startsWith("SM-S911") -> "Galaxy S23"
            c.startsWith("SM-S711") -> "Galaxy S23 FE"
            c.startsWith("SM-S908") -> "Galaxy S22 Ultra"
            c.startsWith("SM-S906") -> "Galaxy S22+"
            c.startsWith("SM-S901") -> "Galaxy S22"
            c.startsWith("SM-F956") -> "Galaxy Z Fold6"
            c.startsWith("SM-F741") -> "Galaxy Z Flip6"
            c.startsWith("SM-F946") -> "Galaxy Z Fold5"
            c.startsWith("SM-F731") -> "Galaxy Z Flip5"
            c.startsWith("SM-A556") -> "Galaxy A55 5G"
            c.startsWith("SM-A546") -> "Galaxy A54 5G"
            c.startsWith("SM-A356") -> "Galaxy A35 5G"
            c.startsWith("SM-A346") -> "Galaxy A34 5G"
            c.startsWith("SM-A256") -> "Galaxy A25 5G"
            c.startsWith("SM-A155") || c.startsWith("SM-A156") -> "Galaxy A15"
            c.startsWith("SM-A055") || c.startsWith("SM-A057") -> "Galaxy A05"
            else -> null
        }
    }
}
