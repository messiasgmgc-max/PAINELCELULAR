package com.applebatch.activator.erp

import com.applebatch.activator.config.AutomationConfig
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.nativebridge.AppleNativeBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Calendar
import java.util.Locale

enum class AppleWarrantyProvider(val id: String, val label: String) {
    SICKW("SICKW", "SickW API"),
    IFREEICLOUD("IFREEICLOUD", "iFreeiCloud API"),
    CUSTOM_URL("CUSTOM_URL", "URL Personalizada");

    companion object {
        fun fromId(id: String?): AppleWarrantyProvider =
            entries.firstOrNull { it.id.equals(id, ignoreCase = true) } ?: SICKW
    }
}

enum class AppleWarrantyStatus {
    UNKNOWN,
    LOADING,
    ACTIVE,
    EXPIRED,
    NEEDS_API_KEY,
    ERROR
}

data class AppleWarrantyResult(
    val status: AppleWarrantyStatus = AppleWarrantyStatus.UNKNOWN,
    val isActive: Boolean = false,
    val expirationDateDisplay: String = "",
    val shortMonthYear: String = "",
    val coverageLabel: String = "",
    val source: String = "",
    val errorMessage: String? = null
) {
    /** Formato exato solicitado para observações: "(G.A. MM/AA)" */
    val obsTag: String
        get() = if (isActive && shortMonthYear.isNotBlank()) "(G.A. $shortMonthYear)" else ""

    val displaySummary: String
        get() = when (status) {
            AppleWarrantyStatus.LOADING -> "Consultando Garantia Apple..."
            AppleWarrantyStatus.ACTIVE -> {
                val exp = expirationDateDisplay.ifBlank { shortMonthYear }
                if (obsTag.isNotBlank()) "Ativa até $exp $obsTag" else "Garantia Apple Ativa"
            }
            AppleWarrantyStatus.EXPIRED -> "Fora da Garantia (Expirada)"
            AppleWarrantyStatus.NEEDS_API_KEY -> "Configure a API Key em Lote Hub -> Automação (ou use CheckCoverage)"
            AppleWarrantyStatus.ERROR -> errorMessage?.ifBlank { "Erro ao consultar garantia" } ?: "Erro ao consultar"
            AppleWarrantyStatus.UNKNOWN -> "Não consultada"
        }
}

/**
 * Cliente de consulta de Garantia Apple via API oficial de provedores (SickW / iFreeiCloud / URL própria)
 * com extração automática de data de vencimento no formato "(G.A. MM/AA)".
 */
object AppleWarrantyClient {

    private val MONTH_MAP = mapOf(
        "jan" to 1, "january" to 1, "janeiro" to 1,
        "feb" to 2, "february" to 2, "fev" to 2, "fevereiro" to 2,
        "mar" to 3, "march" to 3, "março" to 3, "marco" to 3,
        "apr" to 4, "april" to 4, "abr" to 4, "abril" to 4,
        "may" to 5, "mai" to 5, "maio" to 5,
        "jun" to 6, "june" to 6, "junho" to 6,
        "jul" to 7, "july" to 7, "julho" to 7,
        "aug" to 8, "august" to 8, "ago" to 8, "agosto" to 8,
        "sep" to 9, "sept" to 9, "september" to 9, "set" to 9, "setembro" to 9,
        "oct" to 10, "october" to 10, "out" to 10, "outubro" to 10,
        "nov" to 11, "november" to 11, "novembro" to 11,
        "dec" to 12, "december" to 12, "dez" to 12, "dezembro" to 12
    )

    fun createManual(mmYyInput: String): AppleWarrantyResult? {
        val cleaned = mmYyInput.trim()
        val match = Regex("""(\d{1,2})\s*[/\-]\s*(\d{2,4})""").find(cleaned) ?: return null
        val month = match.groupValues[1].toIntOrNull()?.takeIf { it in 1..12 } ?: return null
        val rawYear = match.groupValues[2].toIntOrNull() ?: return null
        val fullYear = if (rawYear < 100) 2000 + rawYear else rawYear
        if (fullYear !in 2020..2045) return null
        val mmYy = "%02d/%02d".format(Locale.US, month, fullYear % 100)
        val display = "%02d/%04d".format(Locale.US, month, fullYear)
        return AppleWarrantyResult(
            status = AppleWarrantyStatus.ACTIVE,
            isActive = true,
            expirationDateDisplay = display,
            shortMonthYear = mmYy,
            coverageLabel = "Garantia Apple",
            source = "Manual"
        )
    }

    suspend fun checkWarranty(
        imei: String,
        serial: String,
        config: AutomationConfig
    ): AppleWarrantyResult = withContext(Dispatchers.IO) {
        val identifier = imei.filter { it.isDigit() }.takeIf { it.length >= 14 }
            ?: serial.trim().takeIf { it.length >= 8 }
            ?: return@withContext AppleWarrantyResult(
                status = AppleWarrantyStatus.ERROR,
                errorMessage = "IMEI/Serial indisponível para consulta"
            )

        val provider = AppleWarrantyProvider.fromId(config.warrantyProvider)
        val apiKey = config.warrantyApiKey.trim()

        if (provider != AppleWarrantyProvider.CUSTOM_URL && apiKey.isBlank()) {
            return@withContext AppleWarrantyResult(
                status = AppleWarrantyStatus.NEEDS_API_KEY,
                source = provider.label,
                errorMessage = "API Key não configurada (${provider.label})"
            )
        }
        if (provider == AppleWarrantyProvider.CUSTOM_URL && config.warrantyCustomUrl.trim().isBlank()) {
            return@withContext AppleWarrantyResult(
                status = AppleWarrantyStatus.NEEDS_API_KEY,
                source = provider.label,
                errorMessage = "URL personalizada não configurada"
            )
        }

        return@withContext runCatching {
            val rawBody = when (provider) {
                AppleWarrantyProvider.SICKW -> fetchSickW(identifier, apiKey, config.warrantyServiceId.ifBlank { "30" })
                AppleWarrantyProvider.IFREEICLOUD -> fetchIFreeIcloud(identifier, apiKey, config.warrantyServiceId.ifBlank { "0" })
                AppleWarrantyProvider.CUSTOM_URL -> fetchCustomUrl(config.warrantyCustomUrl.trim(), imei, serial, apiKey)
            }
            parseProviderResponse(rawBody, provider.label)
        }.getOrElse { err ->
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.WARN,
                "Warranty",
                "Erro consultando garantia Apple (${provider.label}): ${err.message}"
            )
            AppleWarrantyResult(
                status = AppleWarrantyStatus.ERROR,
                source = provider.label,
                errorMessage = err.message ?: "Falha na consulta HTTP"
            )
        }
    }

    private fun fetchSickW(imeiOrSerial: String, key: String, serviceId: String): String {
        val url = "https://sickw.com/api.php?format=json&key=${enc(key)}&imei=${enc(imeiOrSerial)}&service=${enc(serviceId)}"
        return httpGet(url, null)
    }

    private fun fetchIFreeIcloud(imeiOrSerial: String, key: String, serviceId: String): String {
        val conn = (URL("https://api.ifreeicloud.co.uk").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
            setRequestProperty("Accept", "application/json")
        }
        val payload = "key=${enc(key)}&imei=${enc(imeiOrSerial)}&service=${enc(serviceId)}"
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        if (code !in 200..299) error("HTTP $code: ${body.take(140)}")
        return body
    }

    private fun fetchCustomUrl(template: String, imei: String, serial: String, apiKey: String): String {
        val cleanImei = imei.filter { it.isDigit() }
        val resolved = template
            .replace("{imei}", enc(cleanImei))
            .replace("{serial}", enc(serial.trim()))
            .replace("{key}", enc(apiKey))
        val authHeader = if (apiKey.isNotBlank() && !template.contains("{key}")) "Bearer $apiKey" else null
        return httpGet(resolved, authHeader)
    }

    private fun httpGet(url: String, bearerAuth: String?): String {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 20_000
            setRequestProperty("Accept", "application/json, text/plain, */*")
            if (!bearerAuth.isNullOrBlank()) {
                setRequestProperty("Authorization", bearerAuth)
            }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        if (code !in 200..299) error("HTTP $code: ${body.take(140)}")
        return body
    }

    /**
     * Interpreta respostas JSON/HTML/texto de SickW, iFreeiCloud ou APIs customizadas.
     * Procura status de cobertura ativa e data de expiração para gerar "(G.A. MM/AA)".
     */
    internal fun parseProviderResponse(raw: String, source: String): AppleWarrantyResult {
        val plain = raw
            .replace(Regex("""<br\s*/?>""", RegexOption.IGNORE_CASE), "\n")
            .replace(Regex("""<[^>]+>"""), " ")
            .replace("\\n", "\n")
            .replace("\\/", "/")
        val low = plain.lowercase(Locale.ROOT)

        if (low.contains("invalid api key") || low.contains("wrong key") || low.contains("insufficient balance") || low.contains("error\":\"")) {
            val errLine = plain.lines().firstOrNull {
                it.contains("error", ignoreCase = true) || it.contains("balance", ignoreCase = true) || it.contains("key", ignoreCase = true)
            }?.trim()?.take(120) ?: "Provedor retornou erro"
            return AppleWarrantyResult(
                status = AppleWarrantyStatus.ERROR,
                source = source,
                errorMessage = errLine
            )
        }

        val explicitlyExpired = low.contains("out of warranty") ||
            low.contains("coverage expired") ||
            low.contains("warranty status: expired") ||
            low.contains("fora da garantia") ||
            low.contains("\"active\":false") ||
            low.contains("\"warranty\":false")

        val explicitlyActive = !explicitlyExpired && (
            low.contains("limited warranty") ||
                low.contains("applecare") ||
                low.contains("warranty status: active") ||
                low.contains("coverage status: active") ||
                low.contains("covered") ||
                low.contains("\"active\":true") ||
                low.contains("\"warranty\":true")
            )

        // Prioriza a linha que menciona expiração / coverage end / garantia
        val priorityLines = plain.lines().filter { line ->
            val l = line.lowercase(Locale.ROOT)
            l.contains("expir") || l.contains("coverage") || l.contains("warranty") ||
                l.contains("garantia") || l.contains("valid until") || l.contains("end date")
        }
        val parsedDate = priorityLines.firstNotNullOfOrNull { extractDate(it) } ?: extractDate(plain)

        if (parsedDate != null) {
            val (day, month, year) = parsedDate
            val isFuture = isDateInFutureOrCurrentMonth(month, year)
            val isActive = if (explicitlyExpired) false else (explicitlyActive || isFuture)
            val mmYy = "%02d/%02d".format(Locale.US, month, year % 100)
            val display = if (day > 0) "%02d/%02d/%04d".format(Locale.US, day, month, year)
            else "%02d/%04d".format(Locale.US, month, year)

            return if (isActive) {
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.SUCCESS,
                    "Warranty",
                    "Garantia Apple ATIVA ($source): até $display -> (G.A. $mmYy)"
                )
                AppleWarrantyResult(
                    status = AppleWarrantyStatus.ACTIVE,
                    isActive = true,
                    expirationDateDisplay = display,
                    shortMonthYear = mmYy,
                    coverageLabel = if (low.contains("applecare")) "AppleCare+" else "Garantia Limitada Apple",
                    source = source
                )
            } else {
                AppleWarrantyResult(
                    status = AppleWarrantyStatus.EXPIRED,
                    isActive = false,
                    expirationDateDisplay = display,
                    shortMonthYear = mmYy,
                    coverageLabel = "Expirada",
                    source = source
                )
            }
        }

        if (explicitlyExpired) {
            return AppleWarrantyResult(
                status = AppleWarrantyStatus.EXPIRED,
                isActive = false,
                coverageLabel = "Fora da Garantia",
                source = source
            )
        }

        if (explicitlyActive) {
            return AppleWarrantyResult(
                status = AppleWarrantyStatus.ACTIVE,
                isActive = true,
                coverageLabel = "Garantia Apple Ativa (sem data)",
                source = source
            )
        }

        return AppleWarrantyResult(
            status = AppleWarrantyStatus.ERROR,
            source = source,
            errorMessage = "Resposta sem status de garantia reconhecido"
        )
    }

    private fun extractDate(text: String): Triple<Int, Int, Int>? {
        // 1. ISO: 2027-04-18
        Regex("""(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})""").find(text)?.let { m ->
            val y = m.groupValues[1].toInt()
            val mo = m.groupValues[2].toInt()
            val d = m.groupValues[3].toInt()
            if (mo in 1..12 && d in 1..31) return Triple(d, mo, y)
        }
        // 2. DD/MM/YYYY ou DD-MM-YYYY
        Regex("""\b(\d{1,2})[/\-](\d{1,2})[/\-](20\d{2})\b""").find(text)?.let { m ->
            val d = m.groupValues[1].toInt()
            val mo = m.groupValues[2].toInt()
            val y = m.groupValues[3].toInt()
            if (mo in 1..12 && d in 1..31) return Triple(d, mo, y)
        }
        // 3. English Month DD, YYYY (ex: April 18, 2027 / Apr 18, 2027)
        Regex("""\b([A-Za-zçÇ]+)\s+(\d{1,2}),?\s+(20\d{2})\b""").find(text)?.let { m ->
            val mo = MONTH_MAP[m.groupValues[1].lowercase(Locale.ROOT)]
            val d = m.groupValues[2].toIntOrNull() ?: 0
            val y = m.groupValues[3].toIntOrNull() ?: 0
            if (mo != null && y in 2020..2045) return Triple(d, mo, y)
        }
        // 4. DD Month YYYY ou DD de mês de YYYY
        Regex("""\b(\d{1,2})\s+(?:de\s+)?([A-Za-zçÇ]+)\s+(?:de\s+)?(20\d{2})\b""").find(text)?.let { m ->
            val d = m.groupValues[1].toIntOrNull() ?: 0
            val mo = MONTH_MAP[m.groupValues[2].lowercase(Locale.ROOT)]
            val y = m.groupValues[3].toIntOrNull() ?: 0
            if (mo != null && y in 2020..2045) return Triple(d, mo, y)
        }
        // 5. MM/YYYY ou MM/AA
        Regex("""\b(0?[1-9]|1[0-2])/(20\d{2}|\d{2})\b""").find(text)?.let { m ->
            val mo = m.groupValues[1].toInt()
            val rawY = m.groupValues[2].toInt()
            val y = if (rawY < 100) 2000 + rawY else rawY
            if (y in 2020..2045) return Triple(0, mo, y)
        }
        return null
    }

    private fun isDateInFutureOrCurrentMonth(month: Int, year: Int): Boolean {
        val cal = Calendar.getInstance()
        val curY = cal.get(Calendar.YEAR)
        val curM = cal.get(Calendar.MONTH) + 1
        return year > curY || (year == curY && month >= curM)
    }

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")
}
