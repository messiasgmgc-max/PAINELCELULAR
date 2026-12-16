package com.applebatch.activator.model

import kotlinx.serialization.Serializable
import kotlin.math.roundToInt

enum class DeviceStatus(val label: String) {
    PENDING_PERMISSION("Aguardando USB"),
    CONNECTED("Conectado"),
    READING_INFO("Lendo Info"),
    READY_UNACTIVATED("Não Ativado"),
    ACTIVATING("Ativando..."),
    ACTIVATED("Ativado"),
    LOCKED_ICLOUD_OR_MDM("Bloq. iCloud/MDM"),
    RECOVERY_OR_DFU("Recovery / DFU"),
    ANDROID_USB("Android USB"),
    SAMSUNG_ODIN("Download Mode"),
    ERROR("Erro")
}

enum class NativeLogLevel(val code: Int, val tagLabel: String) {
    ERROR(1, "ERR"),
    WARN(2, "WRN"),
    SUCCESS(3, "OK"),
    INFO(4, "INF"),
    DEBUG(5, "DBG");

    companion object {
        fun fromCode(code: Int): NativeLogLevel = when {
            code <= 1 -> ERROR
            code == 2 -> WARN
            code == 3 -> SUCCESS
            code == 4 -> INFO
            else -> DEBUG
        }
    }
}

enum class ActivationResultCode(val code: Int, val message: String) {
    OK(0, "Ativado com sucesso via albert.apple.com"),
    ALREADY_ACTIVATED(1, "Dispositivo já ativado"),
    NOT_REGISTERED(-1, "Sessão USB não registrada"),
    DEVICE_NOT_FOUND(-2, "Dispositivo inacessível no barramento usbmux"),
    LOCKDOWN_FAILED(-3, "Falha no handshake lockdownd"),
    MOBILEACTIVATION_FAILED(-4, "Falha no serviço mobileactivationd"),
    DRM_HANDSHAKE_FAILED(-5, "Falha no drmHandshake com servidor Apple"),
    SERVER_REJECTED(-6, "Servidor Apple rejeitou a solicitação"),
    ACTIVATION_LOCKED(-7, "Bloqueio de Ativação (iCloud FMI) ou MDM detectado"),
    SIM_REQUIRED(-8, "Cartão SIM válido necessário ou bloqueio de operadora"),
    APPLY_RECORD_FAILED(-9, "Falha ao gravar ActivationRecord no aparelho"),
    NETWORK_OR_TLS(-10, "Erro de rede ou validação TLS com albert.apple.com"),
    TIMEOUT(-11, "Timeout de ativação excedido (90s)"),
    UNKNOWN(-99, "Erro desconhecido");

    companion object {
        fun fromCode(code: Int): ActivationResultCode =
            entries.firstOrNull { it.code == code } ?: UNKNOWN
    }
}

@Serializable
data class StorageDiagnostics(
    val totalDiskBytes: Long = -1L,
    val totalDataCapacity: Long = -1L,
    val totalDataAvailable: Long = -1L,
    val totalSystemCapacity: Long = -1L,
    val appUsageBytes: Long = 0L,
    val mediaUsageBytes: Long = 0L
) {
    val usedBytes: Long
        get() = if (totalDiskBytes > 0 && totalDataAvailable >= 0) {
            (totalDiskBytes - totalDataAvailable).coerceAtLeast(0L)
        } else -1L
}

@Serializable
data class BatteryDiagnostics(
    val currentCapacity: Int = -1,
    val isCharging: Boolean = false,
    val cycleCount: Int = -1,
    val designCapacityMah: Int = -1,
    val fullChargeCapacity: Int = -1,
    val actualCapacityMah: Int = -1,
    val rawCurrentCapacityMah: Int = -1,
    val healthPercent: Int = -1,
    val voltageMv: Int = -1,
    val instantAmperageMa: Int = 0,
    val temperatureC: Double = -1.0,
    val externalConnected: Boolean = false,
    val batterySerial: String = "",
    val adapterWatts: Int = -1,
    val adapterVoltageMv: Int = -1,
    val adapterCurrentMa: Int = -1
) {
    val hasTelemetry: Boolean
        get() = cycleCount >= 0 || designCapacityMah > 0 || actualCapacityMah > 0 || voltageMv > 0 || healthPercent > 0

    fun toDetailedPayload(udid: String): DetailedBatteryPayload = DetailedBatteryPayload(
        udid = udid,
        cycleCount = cycleCount,
        designCapacityMah = designCapacityMah,
        actualCapacityMah = actualCapacityMah,
        rawCurrentCapacityMah = rawCurrentCapacityMah,
        healthPercent = healthPercent,
        currentPercent = currentCapacity,
        voltageMv = voltageMv,
        instantAmperageMa = instantAmperageMa,
        temperatureC = temperatureC,
        isCharging = isCharging,
        externalConnected = externalConnected,
        batterySerial = batterySerial,
        adapterWatts = adapterWatts,
        adapterVoltageMv = adapterVoltageMv,
        adapterCurrentMa = adapterCurrentMa
    )
}

@Serializable
data class ActivationSecurityInfo(
    val activationState: String = "Unknown",
    val activationAcknowledged: Boolean = false,
    val passcodeProtected: Boolean = false,
    val icloudFmiStatus: String = "Unknown",
    val mdmSupervised: Boolean = false,
    val mdmUnremovable: Boolean = false,
    val mdmOrganization: String = ""
)

@Serializable
data class NativeDeviceInfoPayload(
    val udid: String = "",
    val busNum: Int = 0,
    val devAddr: Int = 0,
    val fileDescriptor: Int = -1,
    val paired: Boolean = false,
    val jailbroken: Boolean = false,
    val productionSoc: Boolean = true,
    val productType: String = "",
    val productName: String = "",
    val deviceName: String = "",
    val iosVersion: String = "",
    val buildVersion: String = "",
    val serialNumber: String = "",
    val imei: String = "",
    val imei2: String = "",
    val meid: String = "",
    val iccid: String = "",
    val phoneNumber: String = "",
    val ecidHex: String = "",
    val ecidDec: String = "",
    val chipId: String = "",
    val boardId: String = "",
    val modelNumber: String = "",
    val regionInfo: String = "",
    val hardwareModel: String = "",
    val hardwarePlatform: String = "",
    val cpuArchitecture: String = "",
    val wifiAddress: String = "",
    val bluetoothAddress: String = "",
    val deviceColor: String = "",
    val enclosureColor: String = "",
    val mlbSerialNumber: String = "",
    val basebandVersion: String = "",
    val simStatus: String = "",
    val totalDiskBytes: Long = -1L,
    val storage: StorageDiagnostics = StorageDiagnostics(),
    val battery: BatteryDiagnostics = BatteryDiagnostics(),
    val security: ActivationSecurityInfo = ActivationSecurityInfo(),
    val error: String? = null
) {
    val fullSalesModel: String
        get() = listOf(modelNumber, regionInfo).filter { it.isNotBlank() }.joinToString("")

    val salesRegionLabel: String
        get() = AppleModelCatalog.resolveSalesRegion(regionInfo)

    val modelOriginLabel: String
        get() = AppleModelCatalog.resolveModelOrigin(modelNumber)
}

@Serializable
data class DetailedBatteryPayload(
    val udid: String = "",
    val cycleCount: Int = -1,
    val designCapacityMah: Int = -1,
    val actualCapacityMah: Int = -1,
    val rawCurrentCapacityMah: Int = -1,
    val healthPercent: Int = -1,
    val currentPercent: Int = -1,
    val voltageMv: Int = -1,
    val instantAmperageMa: Int = 0,
    val temperatureC: Double = -1.0,
    val isCharging: Boolean = false,
    val externalConnected: Boolean = false,
    val batterySerial: String = "",
    val adapterWatts: Int = -1,
    val adapterVoltageMv: Int = -1,
    val adapterCurrentMa: Int = -1,
    val error: String? = null
)

@Serializable
data class DeviceDetailRow(
    val key: String = "",
    val value: String = ""
)

@Serializable
data class FullDetailsPayload(
    val items: List<DeviceDetailRow> = emptyList(),
    val error: String? = null
)

@Serializable
data class InstalledAppInfo(
    val bundleId: String = "",
    val name: String = "",
    val version: String = "",
    val appType: String = "User",
    val staticBytes: Long = 0L,
    val dynamicBytes: Long = 0L
) {
    val totalBytes: Long get() = (staticBytes.coerceAtLeast(0L) + dynamicBytes.coerceAtLeast(0L))
}

@Serializable
data class InstalledAppsPayload(
    val apps: List<InstalledAppInfo> = emptyList(),
    val error: String? = null
)

@Serializable
data class AfcFileEntry(
    val name: String = "",
    val path: String = "",
    val isDirectory: Boolean = false,
    val sizeBytes: Long = 0L,
    val modifiedMs: Long = 0L
)

@Serializable
data class AfcDirectoryPayload(
    val path: String = "/",
    val entries: List<AfcFileEntry> = emptyList(),
    val error: String? = null
)

enum class VerificationStatus { NORMAL, ATTENTION, WARNING }

data class VerificationItem(
    val category: String,
    val referenceValue: String,
    val currentValue: String,
    val status: VerificationStatus,
    val note: String = ""
)

data class VerificationReport(
    val udid: String,
    val modelName: String,
    val score: Int,
    val summary: String,
    val items: List<VerificationItem>
)

@Serializable
data class RecoveryDeviceInfo(
    val mode: String = "Recovery",
    val productId: Int = 0,
    val cpid: String = "",
    val bdid: String = "",
    val ecidHex: String = "",
    val ecidDec: String = "",
    val srtg: String = "",
    val pwnd: String = "",
    val rawSerial: String = "",
    val error: String? = null
)

data class AppleDeviceUiState(
    val sessionKey: String,
    val udid: String,
    val usbDeviceName: String,
    val busNum: Int,
    val devAddr: Int,
    val fileDescriptor: Int,
    val productId: Int,
    val status: DeviceStatus,
    val statusDetail: String = "",
    val info: NativeDeviceInfoPayload? = null,
    val recoveryInfo: RecoveryDeviceInfo? = null,
    val androidInfo: com.applebatch.activator.usb.AndroidDeviceInfo? = null,
    val lastUpdatedMs: Long = System.currentTimeMillis()
) {
    val isSamsungDownloadMode: Boolean
        get() = status == DeviceStatus.SAMSUNG_ODIN

    val isAndroid: Boolean
        get() = status == DeviceStatus.ANDROID_USB || androidInfo != null

    val isRecoveryOrDfu: Boolean
        get() = !isAndroid && !isSamsungDownloadMode &&
            (status == DeviceStatus.RECOVERY_OR_DFU || productId == 0x1281 || productId == 0x1227)

    val resolvedProductType: String
        get() = info?.productType?.takeIf { it.isNotBlank() }
            ?: AppleModelCatalog.resolveProductTypeFromCpidBdid(
                recoveryInfo?.cpid.orEmpty(),
                recoveryInfo?.bdid.orEmpty()
            ).orEmpty()

    val displayModel: String
        get() = if (isSamsungDownloadMode) {
            "Samsung Download Mode (PID 0x${productId.toString(16).uppercase()})"
        } else {
            androidInfo?.let { a ->
                listOf(a.brand, a.marketingModel.ifBlank { a.modelCode })
                    .filter { it.isNotBlank() }
                    .distinct()
                    .joinToString(" ")
                    .ifBlank { "Android USB" }
            }
                ?: AppleModelCatalog.resolveMarketingName(info?.productType)
                ?: info?.productType?.takeIf { it.isNotBlank() }
                ?: recoveryInfo?.let { "iPhone (${it.mode} • ${it.cpid.ifBlank { "0x${productId.toString(16).uppercase()}" }})" }
                ?: "iPhone (PID 0x${productId.toString(16).uppercase()})"
        }

    val canBatchActivate: Boolean
        get() = !isAndroid && !isSamsungDownloadMode && udid.isNotBlank() &&
            status in setOf(
                DeviceStatus.CONNECTED,
                DeviceStatus.READY_UNACTIVATED,
                DeviceStatus.ERROR
            )
}

data class ConsoleLogEntry(
    val id: Long,
    val timestampMs: Long,
    val level: NativeLogLevel,
    val tag: String,
    val message: String
)

data class BatchActivationProgress(
    val isRunning: Boolean = false,
    val totalTargets: Int = 0,
    val completedCount: Int = 0,
    val successCount: Int = 0,
    val lockedCount: Int = 0,
    val failedCount: Int = 0
)

/**
 * Motor do Relatório de Verificação estilo 3uTools (score 0–100 + inspeção item a item).
 * Avalia integridade dos dados locais reais de lockdownd + AppleSmartBattery / GasGauge.
 */
object VerificationReportBuilder {
    fun build(
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?
    ): VerificationReport {
        val info = device.info
        if (info == null) {
            return VerificationReport(
                udid = device.udid,
                modelName = device.displayModel,
                score = 0,
                summary = "Aguardando leitura do lockdownd",
                items = emptyList()
            )
        }

        val items = mutableListOf<VerificationItem>()
        var score = 100

        // 1. Tipo / Modelo & Região
        val origin = info.modelOriginLabel
        val originStatus = when {
            info.modelNumber.startsWith("M", true) -> VerificationStatus.NORMAL
            info.modelNumber.startsWith("N", true) -> VerificationStatus.NORMAL
            info.modelNumber.startsWith("F", true) -> {
                score -= 5; VerificationStatus.ATTENTION
            }
            else -> VerificationStatus.NORMAL
        }
        items += VerificationItem(
            category = "Modelo / Origem",
            referenceValue = info.fullSalesModel.ifBlank { info.productType },
            currentValue = "$origin (${info.salesRegionLabel})",
            status = originStatus,
            note = if (originStatus == VerificationStatus.NORMAL) "Normal" else "Unidade Recondicionada Apple"
        )

        // 2. Número de Série & Placa-Mãe (MLB)
        val hasSerial = info.serialNumber.isNotBlank()
        if (!hasSerial) score -= 10
        items += VerificationItem(
            category = "Serial Number",
            referenceValue = info.serialNumber.ifBlank { "Indisponível" },
            currentValue = info.mlbSerialNumber.ifBlank { info.serialNumber.ifBlank { "—" } },
            status = if (hasSerial) VerificationStatus.NORMAL else VerificationStatus.WARNING,
            note = if (info.mlbSerialNumber.isNotBlank()) "MLB Presente" else "Normal"
        )

        // 3. IMEI / Baseband
        val hasImei = info.imei.isNotBlank()
        val hasBaseband = info.basebandVersion.isNotBlank()
        val imeiStatus = when {
            hasImei && hasBaseband -> VerificationStatus.NORMAL
            hasImei -> { score -= 5; VerificationStatus.ATTENTION }
            else -> { score -= 15; VerificationStatus.WARNING }
        }
        items += VerificationItem(
            category = "IMEI / Baseband",
            referenceValue = info.imei.ifBlank { "Sem IMEI" },
            currentValue = info.basebandVersion.ifBlank { "Sem Baseband" },
            status = imeiStatus,
            note = when (imeiStatus) {
                VerificationStatus.NORMAL -> "Normal"
                VerificationStatus.ATTENTION -> "Baseband não lida"
                VerificationStatus.WARNING -> "Verificar Baseband/IMEI"
            }
        )

        // 4. Saúde & Serial da Bateria
        val health = battery?.healthPercent?.takeIf { it > 0 } ?: info.battery.healthPercent
        val cycles = battery?.cycleCount?.takeIf { it >= 0 } ?: info.battery.cycleCount
        val batSerial = battery?.batterySerial.orEmpty()
        val batStatus = when {
            health in 80..100 -> VerificationStatus.NORMAL
            health in 1..79 -> { score -= 12; VerificationStatus.WARNING }
            else -> { score -= 4; VerificationStatus.ATTENTION }
        }
        items += VerificationItem(
            category = "Bateria (Saúde / Ciclos)",
            referenceValue = if (battery != null && battery.designCapacityMah > 0) "${battery.designCapacityMah} mAh (Design)" else "Original Apple",
            currentValue = buildString {
                append(if (health > 0) "$health%" else "N/D")
                if (cycles >= 0) append(" • $cycles ciclos")
                if (batSerial.isNotBlank()) append(" • SN:$batSerial")
            },
            status = batStatus,
            note = when {
                health >= 85 -> "Normal"
                health in 80..84 -> "Saudável (desgaste moderado)"
                health in 1..79 -> "Manutenção recomendada (<80%)"
                else -> "Pareie o iPhone p/ ler GasGauge"
            }
        )

        // 5. Wi-Fi & Bluetooth MAC
        val macOk = info.wifiAddress.contains(":") && info.bluetoothAddress.contains(":")
        if (!macOk) score -= 6
        items += VerificationItem(
            category = "Wi-Fi / Bluetooth MAC",
            referenceValue = info.wifiAddress.ifBlank { "—" },
            currentValue = info.bluetoothAddress.ifBlank { "—" },
            status = if (macOk) VerificationStatus.NORMAL else VerificationStatus.ATTENTION,
            note = if (macOk) "Normal" else "Endereços parciais"
        )

        // 6. Armazenamento (NAND)
        val totalGb = formatStorageNominalGb(info.storage.totalDiskBytes)
        items += VerificationItem(
            category = "Capacidade NAND",
            referenceValue = totalGb,
            currentValue = formatBytes(info.storage.totalDiskBytes),
            status = if (info.storage.totalDiskBytes > 0) VerificationStatus.NORMAL else VerificationStatus.ATTENTION,
            note = "Normal"
        )

        // 7. Produção SoC / ECID / Jailbreak
        val socOk = info.productionSoc && !info.jailbroken
        if (!info.productionSoc) score -= 10
        if (info.jailbroken) score -= 10
        items += VerificationItem(
            category = "SoC / Integridade iOS",
            referenceValue = "Production SoC • Sem Jailbreak",
            currentValue = "${info.hardwarePlatform.ifBlank { info.chipId.ifBlank { "Apple Silicon" } }} • JB: ${if (info.jailbroken) "Sim" else "Não"}",
            status = if (socOk) VerificationStatus.NORMAL else VerificationStatus.WARNING,
            note = if (socOk) "Normal" else "Atenção (Jailbreak/Dev SoC)"
        )

        // 8. Ativação / Find My (iCloud) / MDM
        val fmiOn = info.security.icloudFmiStatus.startsWith("ON", ignoreCase = true)
        val mdmOn = info.security.mdmSupervised || info.security.mdmUnremovable
        val secStatus = when {
            fmiOn || mdmOn -> { score -= 15; VerificationStatus.WARNING }
            info.security.activationState.equals("Activated", true) -> VerificationStatus.NORMAL
            else -> { score -= 5; VerificationStatus.ATTENTION }
        }
        items += VerificationItem(
            category = "Ativação / iCloud / MDM",
            referenceValue = "Activated • FMI OFF • Sem MDM",
            currentValue = "${info.security.activationState} • FMI:${if (fmiOn) "ON" else "OFF/?"} • MDM:${if (mdmOn) "SIM" else "Não"}",
            status = secStatus,
            note = when {
                fmiOn -> "iCloud Find My ativo"
                mdmOn -> "Gerenciado por MDM (${info.security.mdmOrganization.ifBlank { "Corporativo" }})"
                info.security.activationState.equals("Unactivated", true) -> "Pronto para ativar"
                else -> "Limpo / Normal"
            }
        )

        val finalScore = score.coerceIn(0, 100)
        val summary = when {
            finalScore >= 95 -> "Excelente — Todos os parâmetros verificados estão normais."
            finalScore >= 80 -> "Bom — Verifique os itens marcados com atenção."
            else -> "Atenção — Foram detectados alertas de bateria, bloqueio ou hardware."
        }

        return VerificationReport(
            udid = device.udid,
            modelName = device.displayModel,
            score = finalScore,
            summary = summary,
            items = items
        )
    }
}

fun formatBytes(bytes: Long): String {
    if (bytes <= 0L) return "—"
    val gb = bytes / 1_000_000_000.0
    if (gb >= 1.0) return String.format("%.2f GB", gb)
    val mb = bytes / 1_000_000.0
    if (mb >= 1.0) return String.format("%.1f MB", mb)
    val kb = bytes / 1_000.0
    return String.format("%.0f KB", kb)
}

fun formatStorageNominalGb(bytes: Long): String {
    if (bytes <= 0L) return "—"
    val gb = bytes / 1_000_000_000.0
    return when {
        gb <= 20 -> "16 GB"
        gb <= 40 -> "32 GB"
        gb <= 80 -> "64 GB"
        gb <= 160 -> "128 GB"
        gb <= 320 -> "256 GB"
        gb <= 640 -> "512 GB"
        gb <= 1200 -> "1 TB"
        else -> "${gb.roundToInt()} GB"
    }
}

object AppleModelCatalog {
    private val models = mapOf(
        "iPhone10,1" to "iPhone 8", "iPhone10,4" to "iPhone 8",
        "iPhone10,2" to "iPhone 8 Plus", "iPhone10,5" to "iPhone 8 Plus",
        "iPhone10,3" to "iPhone X", "iPhone10,6" to "iPhone X",
        "iPhone11,2" to "iPhone XS", "iPhone11,4" to "iPhone XS Max",
        "iPhone11,6" to "iPhone XS Max", "iPhone11,8" to "iPhone XR",
        "iPhone12,1" to "iPhone 11", "iPhone12,3" to "iPhone 11 Pro",
        "iPhone12,5" to "iPhone 11 Pro Max", "iPhone12,8" to "iPhone SE (2ª ger.)",
        "iPhone13,1" to "iPhone 12 mini", "iPhone13,2" to "iPhone 12",
        "iPhone13,3" to "iPhone 12 Pro", "iPhone13,4" to "iPhone 12 Pro Max",
        "iPhone14,2" to "iPhone 13 Pro", "iPhone14,3" to "iPhone 13 Pro Max",
        "iPhone14,4" to "iPhone 13 mini", "iPhone14,5" to "iPhone 13",
        "iPhone14,6" to "iPhone SE (3ª ger.)",
        "iPhone14,7" to "iPhone 14", "iPhone14,8" to "iPhone 14 Plus",
        "iPhone15,2" to "iPhone 14 Pro", "iPhone15,3" to "iPhone 14 Pro Max",
        "iPhone15,4" to "iPhone 15", "iPhone15,5" to "iPhone 15 Plus",
        "iPhone16,1" to "iPhone 15 Pro", "iPhone16,2" to "iPhone 15 Pro Max",
        "iPhone17,1" to "iPhone 16 Pro", "iPhone17,2" to "iPhone 16 Pro Max",
        "iPhone17,3" to "iPhone 16", "iPhone17,4" to "iPhone 16 Plus",
        "iPhone17,5" to "iPhone 16e"
    )

    private val regions = mapOf(
        "BR/A" to "Brasil (Anatel)", "BZ/A" to "Brasil",
        "LL/A" to "Estados Unidos", "J/A" to "Japão",
        "CH/A" to "China", "ZP/A" to "Hong Kong / Macau",
        "B/A" to "Reino Unido", "C/A" to "Canadá",
        "X/A" to "Austrália", "ZD/A" to "Europa",
        "HN/A" to "Índia", "KH/A" to "Coreia do Sul",
        "E/A" to "México", "LZ/A" to "América Latina",
        "AE/A" to "Emirados Árabes", "ZA/A" to "Singapura"
    )

    private val cpidBdidToProductType = mapOf(
        // iPhone 8 / 8 Plus / X (A11 - 0x8015)
        "8015:0A" to "iPhone10,1", "8015:0E" to "iPhone10,4",
        "8015:02" to "iPhone10,2", "8015:04" to "iPhone10,5",
        "8015:06" to "iPhone10,3", "8015:08" to "iPhone10,6",
        // iPhone XS / XS Max / XR (A12 - 0x8020)
        "8020:0E" to "iPhone11,2", "8020:0A" to "iPhone11,4",
        "8020:1A" to "iPhone11,6", "8020:0C" to "iPhone11,8",
        // iPhone 11 / 11 Pro / 11 Pro Max / SE 2 (A13 - 0x8030)
        "8030:04" to "iPhone12,1", "8030:06" to "iPhone12,3",
        "8030:02" to "iPhone12,5", "8030:10" to "iPhone12,8",
        // iPhone 12 mini / 12 / 12 Pro / 12 Pro Max (A14 - 0x8101)
        "8101:0C" to "iPhone13,1", "8101:0E" to "iPhone13,2",
        "8101:0A" to "iPhone13,3", "8101:08" to "iPhone13,4",
        // iPhone 13 Pro / 13 Pro Max / 13 mini / 13 / SE 3 / 14 / 14 Plus (A15 - 0x8110)
        "8110:0C" to "iPhone14,2", "8110:0E" to "iPhone14,3",
        "8110:08" to "iPhone14,4", "8110:0A" to "iPhone14,5",
        "8110:10" to "iPhone14,6", "8110:18" to "iPhone14,7",
        "8110:1A" to "iPhone14,8",
        // iPhone 14 Pro / 14 Pro Max / 15 / 15 Plus (A16 - 0x8120)
        "8120:0C" to "iPhone15,2", "8120:0E" to "iPhone15,3",
        "8120:08" to "iPhone15,4", "8120:0A" to "iPhone15,5",
        // iPhone 15 Pro / 15 Pro Max (A17 Pro - 0x8130)
        "8130:08" to "iPhone16,1", "8130:0A" to "iPhone16,2",
        // iPhone 16 Pro / 16 Pro Max / 16 / 16 Plus / 16e (A18 - 0x8140)
        "8140:0C" to "iPhone17,1", "8140:0E" to "iPhone17,2",
        "8140:08" to "iPhone17,3", "8140:0A" to "iPhone17,4",
        "8140:12" to "iPhone17,5"
    )

    fun resolveProductTypeFromCpidBdid(cpidHex: String?, bdidHex: String?): String? {
        val cpid = cpidHex?.trim()?.removePrefix("0x")?.removePrefix("0X")?.uppercase()?.padStart(4, '0')
            ?.takeIf { it.isNotBlank() && it != "0000" } ?: return null
        val bdid = bdidHex?.trim()?.removePrefix("0x")?.removePrefix("0X")?.uppercase()?.padStart(2, '0')
            ?.takeIf { it.isNotBlank() } ?: return null
        return cpidBdidToProductType["$cpid:$bdid"]
    }

    fun resolveMarketingName(productType: String?): String? =
        productType?.let { models[it] }

    fun resolveSalesRegion(regionInfo: String?): String {
        val r = regionInfo?.trim()?.uppercase().orEmpty()
        if (r.isBlank()) return "Global"
        return regions[r] ?: regions.entries.firstOrNull { r.startsWith(it.key.substringBefore("/")) }?.value ?: r
    }

    fun resolveModelOrigin(modelNumber: String?): String {
        return when (modelNumber?.trim()?.uppercase()?.firstOrNull()) {
            'M' -> "Novo (Varejo)"
            'F' -> "Recondicionado Apple"
            'N' -> "Substituição AppleCare"
            'P' -> "Personalizado"
            else -> "Padrão"
        }
    }
}
