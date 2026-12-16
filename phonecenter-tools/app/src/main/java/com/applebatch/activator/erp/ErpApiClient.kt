package com.applebatch.activator.erp

import android.util.Base64
import com.applebatch.activator.config.ErpApiConfig
import com.applebatch.activator.config.ErpAuthType
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.DetailedBatteryPayload
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.model.VerificationReportBuilder
import com.applebatch.activator.nativebridge.AppleNativeBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToInt

@Serializable
data class ErpDeviceSnapshot(
    val udid: String,
    val serialNumber: String,
    val imei: String,
    val imei2: String,
    val meid: String,
    val iccid: String,
    val ecidHex: String,
    val productType: String,
    val marketingModel: String,
    val deviceName: String,
    val salesModel: String,
    val salesRegion: String,
    val modelOrigin: String,
    val deviceColor: String,
    val iosVersion: String,
    val buildVersion: String,
    val storageTotalGb: Double,
    val storageUsedGb: Double,
    val storageFreeGb: Double,
    val activationState: String,
    val icloudFindMy: String,
    val mdmSupervised: Boolean,
    val mdmOrganization: String,
    val jailbroken: Boolean,
    val paired: Boolean,
    val batteryPercent: Int,
    val batteryHealthPercent: Int,
    val batteryCycles: Int,
    val batteryActualMah: Int,
    val batteryDesignMah: Int,
    val batteryVoltageMv: Int,
    val batteryTemperatureC: Double,
    val batterySerial: String,
    val verificationScore: Int,
    val verificationSummary: String
)

@Serializable
data class ErpSyncEnvelope(
    val schemaVersion: String = "1.0",
    val source: String = "3uBatchPro-Android-ARM64",
    val event: String,
    val timestampIso: String,
    val workstationId: String,
    val operatorName: String,
    val device: ErpDeviceSnapshot
)

data class ErpSyncRecord(
    val id: Long = System.currentTimeMillis(),
    val timestampMs: Long = System.currentTimeMillis(),
    val udid: String,
    val serialNumber: String,
    val model: String,
    val event: String,
    val httpCode: Int,
    val success: Boolean,
    val latencyMs: Long,
    val responsePreview: String
)

object ErpApiClient {

    private val prettyJson = Json {
        prettyPrint = true
        encodeDefaults = true
    }

    private val compactJson = Json {
        prettyPrint = false
        encodeDefaults = true
    }

    private fun nowIsoUtc(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }

    private fun bytesToGb(bytes: Long): Double {
        if (bytes <= 0L) return -1.0
        return ((bytes.toDouble() / 1_000_000_000.0) * 100.0).roundToInt() / 100.0
    }

    fun buildEnvelope(
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?,
        config: ErpApiConfig,
        event: String
    ): ErpSyncEnvelope {
        val info = device.info
        val report = VerificationReportBuilder.build(device, battery)
        val batHealth = battery?.healthPercent?.takeIf { it > 0 } ?: info?.battery?.healthPercent ?: -1
        val batCycles = battery?.cycleCount?.takeIf { it >= 0 } ?: info?.battery?.cycleCount ?: -1
        val batActual = battery?.actualCapacityMah?.takeIf { it > 0 } ?: info?.battery?.actualCapacityMah ?: -1
        val batDesign = battery?.designCapacityMah?.takeIf { it > 0 } ?: info?.battery?.designCapacityMah ?: -1
        val batVolt = battery?.voltageMv?.takeIf { it > 0 } ?: info?.battery?.voltageMv ?: -1
        val batTemp = battery?.temperatureC?.takeIf { it > 0.0 } ?: info?.battery?.temperatureC ?: -1.0
        val batSerial = battery?.batterySerial?.takeIf { it.isNotBlank() } ?: info?.battery?.batterySerial.orEmpty()

        val snapshot = ErpDeviceSnapshot(
            udid = device.udid,
            serialNumber = info?.serialNumber.orEmpty(),
            imei = info?.imei.orEmpty(),
            imei2 = info?.imei2.orEmpty(),
            meid = info?.meid.orEmpty(),
            iccid = info?.iccid.orEmpty(),
            ecidHex = info?.ecidHex.orEmpty(),
            productType = info?.productType.orEmpty(),
            marketingModel = device.displayModel,
            deviceName = info?.deviceName.orEmpty(),
            salesModel = info?.fullSalesModel.orEmpty(),
            salesRegion = info?.salesRegionLabel.orEmpty(),
            modelOrigin = info?.modelOriginLabel.orEmpty(),
            deviceColor = info?.enclosureColor?.ifBlank { info.deviceColor }.orEmpty(),
            iosVersion = info?.iosVersion.orEmpty(),
            buildVersion = info?.buildVersion.orEmpty(),
            storageTotalGb = bytesToGb(info?.storage?.totalDiskBytes ?: -1L),
            storageUsedGb = bytesToGb(info?.storage?.usedBytes ?: -1L),
            storageFreeGb = bytesToGb(info?.storage?.totalDataAvailable ?: -1L),
            activationState = info?.security?.activationState.orEmpty(),
            icloudFindMy = info?.security?.icloudFmiStatus.orEmpty(),
            mdmSupervised = info?.security?.mdmSupervised ?: false,
            mdmOrganization = info?.security?.mdmOrganization.orEmpty(),
            jailbroken = info?.jailbroken ?: false,
            paired = info?.paired ?: false,
            batteryPercent = info?.battery?.currentCapacity ?: -1,
            batteryHealthPercent = batHealth,
            batteryCycles = batCycles,
            batteryActualMah = batActual,
            batteryDesignMah = batDesign,
            batteryVoltageMv = batVolt,
            batteryTemperatureC = batTemp,
            batterySerial = batSerial,
            verificationScore = report.score,
            verificationSummary = report.summary
        )

        return ErpSyncEnvelope(
            event = event,
            timestampIso = nowIsoUtc(),
            workstationId = config.workstationId.trim(),
            operatorName = config.operatorName.trim(),
            device = snapshot
        )
    }

    fun formatPreviewJson(
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?,
        config: ErpApiConfig,
        event: String = "manual_sync"
    ): String {
        val env = buildEnvelope(device, battery, config, event)
        return prettyJson.encodeToString(env)
    }

    suspend fun pushDevice(
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?,
        config: ErpApiConfig,
        event: String
    ): ErpSyncRecord = withContext(Dispatchers.IO) {
        val urlStr = config.endpointUrl.trim()
        if (urlStr.isBlank() || (!urlStr.startsWith("http://") && !urlStr.startsWith("https://"))) {
            return@withContext ErpSyncRecord(
                udid = device.udid,
                serialNumber = device.info?.serialNumber.orEmpty(),
                model = device.displayModel,
                event = event,
                httpCode = 0,
                success = false,
                latencyMs = 0L,
                responsePreview = "Configure uma URL válida (http:// ou https://) na aba API / ERP."
            )
        }

        val payload = compactJson.encodeToString(buildEnvelope(device, battery, config, event))
        val start = System.currentTimeMillis()
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = config.httpMethod.uppercase(Locale.US).ifBlank { "POST" }
                connectTimeout = 12_000
                readTimeout = 15_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "3uBatchPro-Android-ARM64/2.1")
                applyAuthAndCustomHeaders(this, config)
            }

            conn.outputStream.use { os ->
                os.write(payload.toByteArray(Charsets.UTF_8))
                os.flush()
            }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.use { s ->
                BufferedReader(InputStreamReader(s, Charsets.UTF_8)).readText()
            }.orEmpty().trim()

            val elapsed = System.currentTimeMillis() - start
            val ok = code in 200..299

            AppleNativeBridge.emitAppLog(
                if (ok) NativeLogLevel.SUCCESS else NativeLogLevel.ERROR,
                "ERP-API",
                "[${device.info?.serialNumber?.ifBlank { device.udid.take(8) } ?: device.udid.take(8)}] " +
                    "${config.httpMethod} $urlStr -> HTTP $code (${elapsed}ms)"
            )

            ErpSyncRecord(
                udid = device.udid,
                serialNumber = device.info?.serialNumber.orEmpty(),
                model = device.displayModel,
                event = event,
                httpCode = code,
                success = ok,
                latencyMs = elapsed,
                responsePreview = body.take(260).ifBlank { if (ok) "OK (HTTP $code)" else "Erro HTTP $code" }
            )
        } catch (t: Throwable) {
            val elapsed = System.currentTimeMillis() - start
            val msg = "${t.javaClass.simpleName}: ${t.message}"
            AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "ERP-API", "Falha ao enviar ao ERP: $msg")
            ErpSyncRecord(
                udid = device.udid,
                serialNumber = device.info?.serialNumber.orEmpty(),
                model = device.displayModel,
                event = event,
                httpCode = -1,
                success = false,
                latencyMs = elapsed,
                responsePreview = msg.take(260)
            )
        } finally {
            conn?.disconnect()
        }
    }

    suspend fun testConnection(config: ErpApiConfig): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        val urlStr = config.endpointUrl.trim()
        if (urlStr.isBlank() || (!urlStr.startsWith("http://") && !urlStr.startsWith("https://"))) {
            return@withContext false to "Informe uma URL HTTP/HTTPS válida primeiro."
        }
        val start = System.currentTimeMillis()
        var conn: HttpURLConnection? = null
        try {
            val testBody = """{"event":"ping","source":"3uBatchPro-Android-ARM64","workstationId":"${config.workstationId}","timestampIso":"${nowIsoUtc()}"}"""
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = config.httpMethod.uppercase(Locale.US).ifBlank { "POST" }
                connectTimeout = 10_000
                readTimeout = 10_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
                applyAuthAndCustomHeaders(this, config)
            }
            conn.outputStream.use { it.write(testBody.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val elapsed = System.currentTimeMillis() - start
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.use { BufferedReader(InputStreamReader(it, Charsets.UTF_8)).readText() }.orEmpty().trim()
            val ok = code in 200..299
            AppleNativeBridge.emitAppLog(
                if (ok) NativeLogLevel.SUCCESS else NativeLogLevel.WARN,
                "ERP-API",
                "Teste ERP ($urlStr): HTTP $code (${elapsed}ms)"
            )
            ok to "HTTP $code (${elapsed}ms) — ${body.take(140).ifBlank { if (ok) "Conectado!" else "Resposta de erro" }}"
        } catch (t: Throwable) {
            false to "Erro de conexão: ${t.javaClass.simpleName}: ${t.message}"
        } finally {
            conn?.disconnect()
        }
    }

    private fun applyAuthAndCustomHeaders(conn: HttpURLConnection, config: ErpApiConfig) {
        val secret = config.authSecret.trim()
        if (secret.isNotEmpty()) {
            when (config.authType) {
                ErpAuthType.NONE -> Unit
                ErpAuthType.BEARER_TOKEN -> conn.setRequestProperty("Authorization", "Bearer $secret")
                ErpAuthType.API_KEY_HEADER -> {
                    val header = config.authHeaderName.trim().ifBlank { "X-API-Key" }
                    conn.setRequestProperty(header, secret)
                }
                ErpAuthType.BASIC -> {
                    val encoded = Base64.encodeToString(secret.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                    conn.setRequestProperty("Authorization", "Basic $encoded")
                }
            }
        }

        config.customHeadersRaw.lines().forEach { line ->
            val idx = line.indexOf(':')
            if (idx > 0) {
                val k = line.substring(0, idx).trim()
                val v = line.substring(idx + 1).trim()
                if (k.isNotEmpty() && v.isNotEmpty()) {
                    conn.setRequestProperty(k, v)
                }
            }
        }
    }
}
