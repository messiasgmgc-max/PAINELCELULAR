package com.applebatch.activator.erp

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.DetailedBatteryPayload
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.model.VerificationReportBuilder
import com.applebatch.activator.model.formatStorageNominalGb
import com.applebatch.activator.nativebridge.AppleNativeBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.KeyStore
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// ============================================================================
// Modelos de Configuração, Resposta e Histórico do ERP Phone Center
// ============================================================================

@Serializable
data class PhoneCenterConfig(
    val baseUrl: String = DEFAULT_BASE_URL,
    val token: String = "",
    val storeId: String = "",
    val storeName: String = "",
    val connected: Boolean = false
) {
    val cleanBaseUrl: String
        get() = baseUrl.trim().trimEnd('/').ifBlank { DEFAULT_BASE_URL }

    val isReady: Boolean
        get() = connected && token.isNotBlank()

    companion object {
        const val DEFAULT_BASE_URL = "https://app.phonecenter.tech"
    }
}

@Serializable
data class PhoneCenterStoreInfo(
    val id: String = "",
    val nome: String = ""
)

@Serializable
data class PhoneCenterHealthResponse(
    val ok: Boolean = false,
    val authenticated: Boolean = false,
    val loja: PhoneCenterStoreInfo? = null,
    val error: String? = null
)

@Serializable
data class PhoneCenterImeiValidation(
    val valido: Boolean = false,
    val limpo: String = ""
)

@Serializable
data class PhoneCenterAparelho(
    val id: String = "",
    val modelo: String = "",
    val capacidade: String = "",
    val cor: String = "",
    val condicao: String = "",
    val status: String = "",
    val preco: Double = 0.0,
    val custo: Double = 0.0,
    val observacoes: String = "",
    val imei: String = "",
    val ativo: Boolean? = true
) {
    val isActiveInStock: Boolean
        get() {
            if (ativo == false) return false
            val st = status.trim().lowercase(Locale.ROOT)
            return st != "vendido" && st != "baixado"
        }
}

@Serializable
data class PhoneCenterImeiResponse(
    val ok: Boolean = false,
    val loja: PhoneCenterStoreInfo? = null,
    val validacao: PhoneCenterImeiValidation? = null,
    val restricaoInterna: Boolean = false,
    val motivoRestricao: String? = null,
    val aparelhos: List<PhoneCenterAparelho> = emptyList(),
    val ordensServico: List<JsonElement> = emptyList(),
    val garantias: List<JsonElement> = emptyList(),
    val error: String? = null
)

enum class PhoneCenterStockStatus {
    IDLE,
    LOADING,
    RESTRICTED,
    IN_STOCK,
    PREVIOUS_HISTORY,
    NOT_FOUND,
    ERROR
}

data class PhoneCenterDeviceLookup(
    val status: PhoneCenterStockStatus = PhoneCenterStockStatus.IDLE,
    val imeiQueried: String = "",
    val response: PhoneCenterImeiResponse? = null,
    val activeItem: PhoneCenterAparelho? = null,
    val historyItem: PhoneCenterAparelho? = null,
    val errorMessage: String? = null,
    val checkedAtMs: Long = 0L
)

@Serializable
data class PhoneCenterHistoryEntry(
    val id: Long = System.currentTimeMillis(),
    val timestampMs: Long = System.currentTimeMillis(),
    val action: String, // "Cadastro" | "Atualização"
    val modelo: String,
    val imei: String,
    val loja: String,
    val success: Boolean,
    val message: String
)

data class PhoneCenterActionResult(
    val success: Boolean,
    val message: String,
    val storeName: String = "",
    val rawText: String = ""
)

// ============================================================================
// Armazenamento Seguro (Android Keystore AES-256-GCM + fallback seguro)
// ============================================================================

object PhoneCenterStore {
    private const val PREFS_NAME = "phonecenter_secure_prefs"
    private const val KEY_ALIAS = "PhoneCenterErpTokenKey_v1"
    private const val KEY_BASE_URL = "pc_base_url"
    private const val KEY_TOKEN_ENC = "pc_token_enc"
    private const val KEY_TOKEN_PLAIN = "pc_token_fallback"
    private const val KEY_STORE_ID = "pc_store_id"
    private const val KEY_STORE_NAME = "pc_store_name"
    private const val KEY_CONNECTED = "pc_connected"
    private const val KEY_HISTORY = "pc_history_json"

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    private fun getOrCreateSecretKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        kg.init(spec)
        return kg.generateKey()
    }

    private fun encryptToken(plain: String): String? = runCatching {
        if (plain.isEmpty()) return@runCatching ""
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val iv = cipher.iv
        val enc = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP)
    }.getOrNull()

    private fun decryptToken(stored: String): String? = runCatching {
        if (stored.isEmpty()) return@runCatching ""
        val parts = stored.split(":")
        if (parts.size != 2) return@runCatching null
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val enc = Base64.decode(parts[1], Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), GCMParameterSpec(128, iv))
        String(cipher.doFinal(enc), Charsets.UTF_8)
    }.getOrNull()

    fun loadConfig(context: Context): PhoneCenterConfig {
        val p = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val enc = p.getString(KEY_TOKEN_ENC, null)
        val token = when {
            !enc.isNullOrBlank() -> decryptToken(enc) ?: p.getString(KEY_TOKEN_PLAIN, "").orEmpty()
            else -> p.getString(KEY_TOKEN_PLAIN, "").orEmpty()
        }
        return PhoneCenterConfig(
            baseUrl = p.getString(KEY_BASE_URL, PhoneCenterConfig.DEFAULT_BASE_URL)
                ?: PhoneCenterConfig.DEFAULT_BASE_URL,
            token = token,
            storeId = p.getString(KEY_STORE_ID, "").orEmpty(),
            storeName = p.getString(KEY_STORE_NAME, "").orEmpty(),
            connected = p.getBoolean(KEY_CONNECTED, false) && token.isNotBlank()
        )
    }

    fun saveConfig(context: Context, config: PhoneCenterConfig) {
        val p = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val encrypted = encryptToken(config.token)
        p.edit().apply {
            putString(KEY_BASE_URL, config.cleanBaseUrl)
            if (encrypted != null) {
                putString(KEY_TOKEN_ENC, encrypted)
                remove(KEY_TOKEN_PLAIN)
            } else {
                putString(KEY_TOKEN_PLAIN, config.token)
            }
            putString(KEY_STORE_ID, config.storeId)
            putString(KEY_STORE_NAME, config.storeName)
            putBoolean(KEY_CONNECTED, config.connected)
        }.apply()
    }

    fun disconnect(context: Context) {
        val current = loadConfig(context)
        saveConfig(
            context,
            PhoneCenterConfig(
                baseUrl = current.cleanBaseUrl,
                token = "",
                storeId = "",
                storeName = "",
                connected = false
            )
        )
    }

    fun loadHistory(context: Context): List<PhoneCenterHistoryEntry> {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_HISTORY, null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<PhoneCenterHistoryEntry>>(raw) }
            .getOrDefault(emptyList())
    }

    fun saveHistory(context: Context, list: List<PhoneCenterHistoryEntry>) {
        val trimmed = list.take(50)
        runCatching {
            val encoded = json.encodeToString(trimmed)
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_HISTORY, encoded)
                .apply()
        }
    }
}

// ============================================================================
// Normalização dos Dados Lidos do iPhone para o Padrão Phone Center
// ============================================================================

data class NormalizedPhoneCenterPayload(
    val marca: String,
    val modelo: String,
    val capacidade: String,
    val cor: String,
    val imei: String,
    val saudeBateria: Int,
    val condicao: String,
    val observacoes: String
)

object PhoneCenterNormalizer {

    fun cleanImeiOrSerial(device: AppleDeviceUiState): String {
        device.androidInfo?.let { a ->
            val digits = a.imei.filter { it.isDigit() }
            if (digits.length >= 14) return digits.take(15)
            if (digits.isNotBlank()) return digits
            return a.serialNumber.trim()
        }
        val digits = device.info?.imei.orEmpty().filter { it.isDigit() }
        if (digits.length >= 14) return digits.take(15)
        if (digits.isNotBlank()) return digits
        return device.info?.serialNumber.orEmpty().trim()
    }

    fun normalizeCapacity(totalDiskBytes: Long): String {
        if (totalDiskBytes <= 0L) return ""
        return formatStorageNominalGb(totalDiskBytes)
            .replace(" ", "")
            .uppercase(Locale.ROOT)
    }

    fun normalizeColorPt(
        enclosureColor: String,
        deviceColor: String,
        productType: String = ""
    ): String {
        val raw = enclosureColor.ifBlank { deviceColor }.trim()
        if (raw.isBlank()) return "Não informada"

        val low = raw.lowercase(Locale.ROOT)
        val pt = productType.trim()

        // Mapeamento oficial Apple DeviceEnclosureColor (numérico por modelo)
        // Confirmado via tabela Apple Account CDN: 1=Preto/Meia-Noite, 2=Branco/Estelar,
        // 3=Dourado, 4=Rosa/Titânio Natural, 5=Vermelho/Titânio Deserto, 6=Vermelho,
        // 7=Amarelo, 8=Coral, 9=Azul, 17=Roxo, 18=Verde
        val numericCode = raw.substringAfterLast('-').trim()
        when (numericCode) {
            "1" -> return when (pt) {
                "iPhone16,1", "iPhone16,2", "iPhone17,1", "iPhone17,2" -> "Titânio Preto"
                "iPhone14,4", "iPhone14,5", "iPhone14,7", "iPhone14,8", "iPhone14,6" -> "Meia-Noite"
                "iPhone13,3", "iPhone13,4", "iPhone14,2", "iPhone14,3" -> "Grafite"
                "iPhone15,2", "iPhone15,3" -> "Preto Espacial"
                else -> "Preto"
            }
            "2" -> return when (pt) {
                "iPhone16,1", "iPhone16,2", "iPhone17,1", "iPhone17,2" -> "Titânio Branco"
                "iPhone14,4", "iPhone14,5", "iPhone14,7", "iPhone14,8", "iPhone14,6" -> "Estelar"
                "iPhone13,3", "iPhone13,4", "iPhone14,2", "iPhone14,3", "iPhone15,2", "iPhone15,3" -> "Prateado"
                else -> "Branco"
            }
            "3" -> return "Dourado"
            "4" -> return when (pt) {
                "iPhone16,1", "iPhone16,2", "iPhone17,1", "iPhone17,2" -> "Titânio Natural"
                "iPhone14,4", "iPhone14,5", "iPhone15,4", "iPhone15,5", "iPhone17,3", "iPhone17,4" -> "Rosa"
                else -> "Ouro Rosa"
            }
            "5" -> return when (pt) {
                "iPhone17,1", "iPhone17,2" -> "Titânio Deserto"
                else -> "Vermelho"
            }
            "6" -> return "Vermelho"
            "7" -> return "Amarelo"
            "8" -> return "Coral"
            "9" -> return when (pt) {
                "iPhone16,1", "iPhone16,2" -> "Titânio Azul"
                "iPhone14,2", "iPhone14,3" -> "Azul Sierra"
                "iPhone13,3", "iPhone13,4" -> "Azul Pacífico"
                "iPhone17,3", "iPhone17,4" -> "Ultramarino"
                else -> "Azul"
            }
            "17" -> return when (pt) {
                "iPhone15,2", "iPhone15,3" -> "Roxo Profundo"
                else -> "Roxo"
            }
            "18" -> return when (pt) {
                "iPhone14,2", "iPhone14,3" -> "Verde Alpino"
                "iPhone12,3", "iPhone12,5" -> "Verde Meia-Noite"
                "iPhone17,3", "iPhone17,4" -> "Verde-Acinzentado"
                else -> "Verde"
            }
        }

        return when {
            low.contains("desert") -> "Titânio Deserto"
            low.contains("natural") -> "Titânio Natural"
            low.contains("black titanium") -> "Titânio Preto"
            low.contains("white titanium") -> "Titânio Branco"
            low.contains("blue titanium") -> "Titânio Azul"
            low.contains("midnight") -> "Meia-Noite"
            low.contains("starlight") -> "Estelar"
            low.contains("space black") -> "Preto Espacial"
            low.contains("space gray") || low.contains("space grey") -> "Cinza Espacial"
            low.contains("graphite") -> "Grafite"
            low.contains("silver") -> "Prateado"
            low.contains("gold") -> "Dourado"
            low.contains("rose gold") -> "Ouro Rosa"
            low.contains("sierra blue") -> "Azul Sierra"
            low.contains("pacific blue") -> "Azul Pacífico"
            low.contains("ultramarine") -> "Ultramarino"
            low.contains("teal") -> "Verde-Acinzentado"
            low.contains("blue") || low == "#47ade5" || low == "#2b394a" || low == "#3b4c5e" -> "Azul"
            low.contains("alpine green") -> "Verde Alpino"
            low.contains("green") || low == "#a2d7c2" -> "Verde"
            low.contains("deep purple") -> "Roxo Profundo"
            low.contains("purple") || low == "#ccc7d7" -> "Roxo"
            low.contains("pink") || low == "#e5bdb5" -> "Rosa"
            low.contains("yellow") -> "Amarelo"
            low.contains("red") -> "Vermelho"
            low.contains("black") || low == "#1f2020" || low == "#202020" || low == "#1c1c1e" || low == "#302f34" -> "Preto"
            low.contains("white") || low == "#f5f4f0" || low == "#faf7f2" || low == "#f9f6ef" || low == "#dcdede" -> "Branco"
            low == "#d4c5b3" -> "Titânio Natural"
            low == "#535150" || low == "#4c4a48" -> "Grafite"
            raw.startsWith("#") -> "Cor Apple ($raw)"
            else -> raw
        }
    }

    fun normalize(
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?,
        forUpdate: Boolean = false,
        warranty: AppleWarrantyResult? = null
    ): NormalizedPhoneCenterPayload {
        device.androidInfo?.let { a ->
            val cap = when {
                a.storageGb >= 1024 -> "1TB"
                a.storageGb > 0 -> "${a.storageGb}GB"
                else -> "N/D"
            }
            val obsParts = mutableListOf<String>()
            if (a.serialNumber.isNotBlank()) obsParts += "Serial: ${a.serialNumber}"
            if (a.modelCode.isNotBlank()) obsParts += "Cód: ${a.modelCode}"
            if (a.androidVersion.isNotBlank()) obsParts += "Android ${a.androidVersion}"
            if (a.batteryCycles >= 0) obsParts += "Ciclos: ${a.batteryCycles}"
            if (a.batteryHealth.isNotBlank()) obsParts += "Bateria: ${a.batteryHealth}"
            obsParts += "Via: ${a.readMethod}"
            if (forUpdate) obsParts += "Atualizado pelo diagnóstico"

            return NormalizedPhoneCenterPayload(
                marca = a.brand.ifBlank { "Android" },
                modelo = a.marketingModel.ifBlank { a.modelCode.ifBlank { "Android" } },
                capacidade = cap,
                cor = "Não informada",
                imei = cleanImeiOrSerial(device),
                saudeBateria = if (a.batteryLevel in 1..100) 100 else 0,
                condicao = "seminovo",
                observacoes = obsParts.joinToString(" | ")
            )
        }

        val info = device.info
        val health = (battery?.healthPercent?.takeIf { it in 1..100 }
            ?: info?.battery?.healthPercent?.takeIf { it in 1..100 }
            ?: 0).coerceIn(0, 100)
        val cycles = battery?.cycleCount?.takeIf { it >= 0 }
            ?: info?.battery?.cycleCount?.takeIf { it >= 0 }
            ?: -1
        val isUnactivated = info?.security?.activationState.equals("Unactivated", ignoreCase = true)
        val condicao = if (cycles == 0 && isUnactivated) "novo" else "seminovo"

        val fmiRaw = info?.security?.icloudFmiStatus.orEmpty()
        val fmiPt = when {
            fmiRaw.startsWith("OFF", ignoreCase = true) -> "Desativado"
            fmiRaw.startsWith("ON", ignoreCase = true) -> "ATIVADO"
            else -> fmiRaw.ifBlank { "N/D" }
        }

        val report = VerificationReportBuilder.build(device, battery)
        val obsParts = mutableListOf<String>()
        // Quando o aparelho possui Garantia Apple ativa, inclui "(G.A. MM/AA)" nas observações
        warranty?.obsTag?.takeIf { it.isNotBlank() }?.let { obsParts += it }
        info?.serialNumber?.takeIf { it.isNotBlank() }?.let { obsParts += "Serial: $it" }
        if (cycles >= 0) obsParts += "Ciclos: $cycles"
        info?.iosVersion?.takeIf { it.isNotBlank() }?.let { obsParts += "iOS $it" }
        obsParts += "FMI: $fmiPt"
        if (info?.security?.mdmSupervised == true) obsParts += "MDM: Sim"
        if (report.score > 0) obsParts += "Score: ${report.score}/100"
        if (forUpdate) obsParts += "Atualizado pelo diagnóstico"

        val cap = normalizeCapacity(
            info?.storage?.totalDiskBytes?.takeIf { it > 0L } ?: info?.totalDiskBytes ?: -1L
        )

        return NormalizedPhoneCenterPayload(
            marca = "Apple",
            modelo = device.displayModel,
            capacidade = cap.ifBlank { "N/D" },
            cor = normalizeColorPt(
                enclosureColor = info?.enclosureColor.orEmpty(),
                deviceColor = info?.deviceColor.orEmpty(),
                productType = info?.productType.orEmpty()
            ),
            imei = cleanImeiOrSerial(device),
            saudeBateria = health,
            condicao = condicao,
            observacoes = obsParts.joinToString(" | ")
        )
    }
}

// ============================================================================
// Cliente HTTP Phone Center (Health, Consulta IMEI e MCP JSON-RPC 2.0)
// ============================================================================

object PhoneCenterClient {

    private val rpcIdCounter = AtomicInteger(1)

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    suspend fun healthCheck(baseUrl: String, token: String): Result<PhoneCenterHealthResponse> =
        withContext(Dispatchers.IO) {
            val cleanUrl = baseUrl.trim().trimEnd('/')
            val cleanToken = token.trim()
            if (cleanUrl.isBlank() || (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://"))) {
                return@withContext Result.failure(IllegalArgumentException("URL base inválida. Use https://app.phonecenter.tech"))
            }
            if (cleanToken.isBlank()) {
                return@withContext Result.failure(IllegalArgumentException("Informe o Token da Loja (API Key)."))
            }

            var conn: HttpURLConnection? = null
            try {
                conn = (URL("$cleanUrl/api/crm-bridge/health").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 12_000
                    readTimeout = 15_000
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Authorization", "Bearer $cleanToken")
                    setRequestProperty("X-API-Key", cleanToken)
                    setRequestProperty("User-Agent", "3uBatchPro-PhoneCenter/2.2")
                }
                val code = conn.responseCode
                val body = readBody(conn, code)
                if (code !in 200..299) {
                    val errMsg = extractFriendlyError(body) ?: "HTTP $code ao autenticar no Phone Center."
                    AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "PhoneCenter", "Health falhou: $errMsg")
                    return@withContext Result.failure(IllegalStateException(errMsg))
                }
                val parsed = json.decodeFromString<PhoneCenterHealthResponse>(body)
                if (!parsed.authenticated) {
                    return@withContext Result.failure(IllegalStateException(parsed.error ?: "Token inválido ou não autenticado."))
                }
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.SUCCESS,
                    "PhoneCenter",
                    "Conectado à loja: ${parsed.loja?.nome.orEmpty()} (${parsed.loja?.id.orEmpty()})"
                )
                Result.success(parsed)
            } catch (t: Throwable) {
                AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "PhoneCenter", "Erro de rede: ${t.message}")
                Result.failure(t)
            } finally {
                conn?.disconnect()
            }
        }

    suspend fun lookupImei(config: PhoneCenterConfig, imeiOrSerial: String): PhoneCenterDeviceLookup =
        withContext(Dispatchers.IO) {
            val clean = imeiOrSerial.trim()
            if (!config.isReady || clean.isBlank()) {
                return@withContext PhoneCenterDeviceLookup(status = PhoneCenterStockStatus.IDLE)
            }

            var conn: HttpURLConnection? = null
            try {
                val encoded = URLEncoder.encode(clean, "UTF-8")
                val url = URL("${config.cleanBaseUrl}/api/crm-bridge/imei?imei=$encoded")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 12_000
                    readTimeout = 15_000
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Authorization", "Bearer ${config.token}")
                    setRequestProperty("X-API-Key", config.token)
                    setRequestProperty("User-Agent", "3uBatchPro-PhoneCenter/2.2")
                }

                val code = conn.responseCode
                val body = readBody(conn, code)
                if (code !in 200..299) {
                    val err = extractFriendlyError(body) ?: "Erro HTTP $code na consulta de IMEI."
                    AppleNativeBridge.emitAppLog(NativeLogLevel.WARN, "PhoneCenter", "Consulta IMEI $clean -> $err")
                    return@withContext PhoneCenterDeviceLookup(
                        status = PhoneCenterStockStatus.ERROR,
                        imeiQueried = clean,
                        errorMessage = err,
                        checkedAtMs = System.currentTimeMillis()
                    )
                }

                val parsed = json.decodeFromString<PhoneCenterImeiResponse>(body)
                val activeItem = parsed.aparelhos.firstOrNull { it.isActiveInStock }
                val historyItem = parsed.aparelhos.firstOrNull { !it.isActiveInStock }

                val status = when {
                    parsed.restricaoInterna -> PhoneCenterStockStatus.RESTRICTED
                    activeItem != null -> PhoneCenterStockStatus.IN_STOCK
                    historyItem != null -> PhoneCenterStockStatus.PREVIOUS_HISTORY
                    else -> PhoneCenterStockStatus.NOT_FOUND
                }

                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.INFO,
                    "PhoneCenter",
                    "IMEI $clean -> $status (aparelhos=${parsed.aparelhos.size}, restricao=${parsed.restricaoInterna})"
                )

                PhoneCenterDeviceLookup(
                    status = status,
                    imeiQueried = clean,
                    response = parsed,
                    activeItem = activeItem,
                    historyItem = historyItem,
                    checkedAtMs = System.currentTimeMillis()
                )
            } catch (t: Throwable) {
                AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "PhoneCenter", "Erro consulta IMEI $clean: ${t.message}")
                PhoneCenterDeviceLookup(
                    status = PhoneCenterStockStatus.ERROR,
                    imeiQueried = clean,
                    errorMessage = "${t.javaClass.simpleName}: ${t.message}",
                    checkedAtMs = System.currentTimeMillis()
                )
            } finally {
                conn?.disconnect()
            }
        }

    suspend fun registerDevice(
        config: PhoneCenterConfig,
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?,
        custo: Double = 0.0,
        preco: Double = 0.0,
        overridePayload: NormalizedPhoneCenterPayload? = null,
        warranty: AppleWarrantyResult? = null
    ): PhoneCenterActionResult = withContext(Dispatchers.IO) {
        val norm = overridePayload ?: PhoneCenterNormalizer.normalize(device, battery, forUpdate = false, warranty = warranty)
        val args = buildJsonObject {
            put("marca", norm.marca.trim().ifBlank { "Apple" })
            put("modelo", norm.modelo.trim())
            put("capacidade", norm.capacidade.trim())
            put("cor", norm.cor.trim())
            put("imei", norm.imei.trim())
            put("saude_bateria", norm.saudeBateria.coerceIn(0, 100))
            put("condicao", norm.condicao.trim().ifBlank { "seminovo" })
            put("categoria", "aparelho")
            put("custo", custo)
            put("preco", preco)
            put("observacoes", norm.observacoes.trim())
        }
        callMcpTool(
            config = config,
            toolName = "cadastrar_aparelho_estoque",
            arguments = args,
            isRegister = true
        )
    }

    suspend fun updateDevice(
        config: PhoneCenterConfig,
        device: AppleDeviceUiState,
        battery: DetailedBatteryPayload?,
        imeiOuId: String,
        overridePayload: NormalizedPhoneCenterPayload? = null,
        warranty: AppleWarrantyResult? = null
    ): PhoneCenterActionResult = withContext(Dispatchers.IO) {
        val norm = overridePayload ?: PhoneCenterNormalizer.normalize(device, battery, forUpdate = true, warranty = warranty)
        val args = buildJsonObject {
            put("imei_ou_id", imeiOuId.ifBlank { norm.imei.trim() })
            put("saude_bateria", norm.saudeBateria.coerceIn(0, 100))
            put("cor", norm.cor.trim())
            put("capacidade", norm.capacidade.trim())
            put("observacoes", norm.observacoes.trim())
        }
        callMcpTool(
            config = config,
            toolName = "atualizar_aparelho_estoque",
            arguments = args,
            isRegister = false
        )
    }

    suspend fun registerManualPayload(
        config: PhoneCenterConfig,
        payload: NormalizedPhoneCenterPayload,
        custo: Double = 0.0,
        preco: Double = 0.0
    ): PhoneCenterActionResult = withContext(Dispatchers.IO) {
        val args = buildJsonObject {
            put("marca", payload.marca.trim().ifBlank { "Samsung" })
            put("modelo", payload.modelo.trim())
            put("capacidade", payload.capacidade.trim())
            put("cor", payload.cor.trim())
            put("imei", payload.imei.trim())
            put("saude_bateria", payload.saudeBateria.coerceIn(0, 100))
            put("condicao", payload.condicao.trim().ifBlank { "seminovo" })
            put("categoria", "aparelho")
            put("custo", custo)
            put("preco", preco)
            put("observacoes", payload.observacoes.trim())
        }
        callMcpTool(
            config = config,
            toolName = "cadastrar_aparelho_estoque",
            arguments = args,
            isRegister = true
        )
    }

    suspend fun updateManualPayload(
        config: PhoneCenterConfig,
        imeiOuId: String,
        payload: NormalizedPhoneCenterPayload
    ): PhoneCenterActionResult = withContext(Dispatchers.IO) {
        val args = buildJsonObject {
            put("imei_ou_id", imeiOuId.ifBlank { payload.imei.trim() })
            put("saude_bateria", payload.saudeBateria.coerceIn(0, 100))
            put("cor", payload.cor.trim())
            put("capacidade", payload.capacidade.trim())
            put("observacoes", payload.observacoes.trim())
        }
        callMcpTool(
            config = config,
            toolName = "atualizar_aparelho_estoque",
            arguments = args,
            isRegister = false
        )
    }

    private fun callMcpTool(
        config: PhoneCenterConfig,
        toolName: String,
        arguments: JsonObject,
        isRegister: Boolean
    ): PhoneCenterActionResult {
        if (!config.isReady) {
            return PhoneCenterActionResult(false, "Conecte-se ao Phone Center primeiro.")
        }

        val rpcBody = buildJsonObject {
            put("jsonrpc", "2.0")
            put("id", rpcIdCounter.getAndIncrement())
            put("method", "tools/call")
            put("params", buildJsonObject {
                put("name", toolName)
                put("arguments", arguments)
            })
        }.toString()

        var conn: HttpURLConnection? = null
        try {
            conn = (URL("${config.cleanBaseUrl}/mcp").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15_000
                readTimeout = 20_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer ${config.token}")
                setRequestProperty("X-API-Key", config.token)
                setRequestProperty("User-Agent", "3uBatchPro-PhoneCenter/2.2")
            }

            conn.outputStream.use { os ->
                os.write(rpcBody.toByteArray(Charsets.UTF_8))
                os.flush()
            }

            val code = conn.responseCode
            val raw = readBody(conn, code)
            if (code !in 200..299) {
                val err = extractFriendlyError(raw) ?: "Erro HTTP $code ao chamar $toolName."
                AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "PhoneCenter", "MCP $toolName falhou: $err")
                return PhoneCenterActionResult(false, err, rawText = raw)
            }

            val root = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull()
                ?: return PhoneCenterActionResult(false, "Resposta inválida do servidor Phone Center.", rawText = raw)

            // 1. Erro JSON-RPC de nível superior
            val rpcError = root["error"]?.jsonObject
            if (rpcError != null) {
                val msg = rpcError["message"]?.jsonPrimitive?.contentOrNull ?: "Erro JSON-RPC no Phone Center."
                AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "PhoneCenter", "MCP error: $msg")
                return PhoneCenterActionResult(false, msg, rawText = raw)
            }

            val resultObj = root["result"]?.jsonObject
            val isError = resultObj?.get("isError")?.jsonPrimitive?.booleanOrNull == true
            val contentText = resultObj?.get("content")
                ?.jsonArray
                ?.firstOrNull()
                ?.jsonObject
                ?.get("text")
                ?.jsonPrimitive
                ?.contentOrNull
                .orEmpty()

            val parsedInner = runCatching { json.parseToJsonElement(contentText).jsonObject }.getOrNull()
            if (isError) {
                val errMsg = parsedInner?.get("error")?.jsonPrimitive?.contentOrNull
                    ?: parsedInner?.get("message")?.jsonPrimitive?.contentOrNull
                    ?: contentText.ifBlank { "Erro retornado pelo Phone Center." }
                AppleNativeBridge.emitAppLog(NativeLogLevel.WARN, "PhoneCenter", "MCP isError ($toolName): $errMsg")
                return PhoneCenterActionResult(false, errMsg, rawText = contentText)
            }

            val lojaNome = parsedInner?.get("loja")?.jsonPrimitive?.contentOrNull
                ?: config.storeName.ifBlank { "Phone Center" }

            if (isRegister) {
                val cadastrado = parsedInner?.get("cadastrado")?.jsonPrimitive?.booleanOrNull
                val errInner = parsedInner?.get("error")?.jsonPrimitive?.contentOrNull
                if (cadastrado == false || !errInner.isNullOrBlank()) {
                    val msg = errInner ?: "Não foi possível cadastrar o aparelho no Phone Center."
                    return PhoneCenterActionResult(false, msg, storeName = lojaNome, rawText = contentText)
                }
                AppleNativeBridge.emitAppLog(NativeLogLevel.SUCCESS, "PhoneCenter", "Aparelho cadastrado na $lojaNome!")
                return PhoneCenterActionResult(
                    success = true,
                    message = "Aparelho cadastrado na $lojaNome!",
                    storeName = lojaNome,
                    rawText = contentText
                )
            } else {
                val errInner = parsedInner?.get("error")?.jsonPrimitive?.contentOrNull
                if (!errInner.isNullOrBlank()) {
                    return PhoneCenterActionResult(false, errInner, storeName = lojaNome, rawText = contentText)
                }
                AppleNativeBridge.emitAppLog(NativeLogLevel.SUCCESS, "PhoneCenter", "Dados atualizados no estoque ($lojaNome)!")
                return PhoneCenterActionResult(
                    success = true,
                    message = "Dados atualizados no estoque!",
                    storeName = lojaNome,
                    rawText = contentText
                )
            }
        } catch (t: Throwable) {
            val msg = "Erro de rede: ${t.javaClass.simpleName}: ${t.message}"
            AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "PhoneCenter", msg)
            return PhoneCenterActionResult(false, msg)
        } finally {
            conn?.disconnect()
        }
    }

    private fun readBody(conn: HttpURLConnection, code: Int): String {
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        return stream?.use { s ->
            BufferedReader(InputStreamReader(s, Charsets.UTF_8)).readText()
        }.orEmpty().trim()
    }

    private fun extractFriendlyError(body: String): String? {
        if (body.isBlank()) return null
        val obj = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull() ?: return body.take(180)
        return obj["error"]?.let {
            if (it is JsonPrimitive) it.contentOrNull else it.jsonObject["message"]?.jsonPrimitive?.contentOrNull
        } ?: obj["message"]?.jsonPrimitive?.contentOrNull
    }
}
