package com.applebatch.activator.flash

import android.content.Context
import android.net.Uri
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.nativebridge.AppleNativeBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipFile
import java.util.zip.ZipInputStream

enum class SmartFlashMode(val label: String, val restoreBehavior: String, val description: String) {
    QUICK_FLASH(
        label = "Quick Flash Mode (Limpo)",
        restoreBehavior = "Erase",
        description = "Apaga todos os dados e instala o iOS limpo do zero (ideal para estoque / venda)."
    ),
    RETAIN_DATA(
        label = "Retain User's Data (Manter Dados)",
        restoreBehavior = "Update",
        description = "Atualiza o iOS preservando fotos, apps e configurações do usuário."
    ),
    ANTI_RECOVERY(
        label = "Anti-Recovery Flash",
        restoreBehavior = "Erase",
        description = "Apagamento seguro total + verificação estrita de integridade de partição."
    )
}

@Serializable
data class IpswApiDeviceResponse(
    val name: String = "",
    val identifier: String = "",
    val firmwares: List<IpswFirmwareEntry> = emptyList()
)

@Serializable
data class IpswFirmwareEntry(
    val identifier: String = "",
    val version: String = "",
    val buildid: String = "",
    val sha1sum: String = "",
    val filesize: Long = 0L,
    val url: String = "",
    val releasedate: String? = null,
    val signed: Boolean = false
)

@Serializable
data class IpswTssVerificationResult(
    val compatible: Boolean = false,
    val signedByApple: Boolean = false,
    val iosVersion: String = "",
    val buildVersion: String = "",
    val deviceClass: String = "",
    val restoreBehavior: String = "",
    val ticketBytes: Int = 0,
    val savedShshPath: String = "",
    val error: String? = null
)

data class IpswDownloadState(
    val isDownloading: Boolean = false,
    val targetBuildId: String = "",
    val targetVersion: String = "",
    val downloadedBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val speedBytesPerSec: Long = 0L,
    val savedFilePath: String? = null,
    val error: String? = null
) {
    val progress: Float
        get() = if (totalBytes > 0L) (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else 0f
}

/**
 * Gerenciador de Firmwares IPSW estilo 3uTools Smart Flash:
 *  - Consulta catálogo oficial de firmwares assinadas via api.ipsw.me
 *  - Faz download streaming direto do CDN da Apple para o armazenamento do tablet
 *  - Extrai BuildManifest.plist de IPSWs locais (File ou SAF Uri) sem descompactar o arquivo inteiro
 *  - Valida compatibilidade de hardware + obtém Ticket SHSH2 real via libtatsu (gs.apple.com)
 */
class IpswFlashManager(private val context: Context) {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private val _downloadState = MutableStateFlow(IpswDownloadState())
    val downloadState: StateFlow<IpswDownloadState> = _downloadState.asStateFlow()

    fun getIpswDirectory(): File {
        val base = context.getExternalFilesDir("ipsw") ?: File(context.filesDir, "ipsw")
        if (!base.exists()) base.mkdirs()
        return base
    }

    fun getShshDirectory(): File {
        val dir = File(context.filesDir, "shsh")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun getLocalIpswFile(entry: IpswFirmwareEntry): File {
        val safeName = "${entry.identifier}_${entry.version}_${entry.buildid}_Restore.ipsw"
            .replace(Regex("[^A-Za-z0-9._-]"), "_")
        return File(getIpswDirectory(), safeName)
    }

    fun listDownloadedIpsws(): List<File> {
        val dirs = listOfNotNull(
            context.getExternalFilesDir("ipsw"),
            File(context.filesDir, "ipsw")
        ).distinctBy { it.canonicalPath }
        return dirs.flatMap { dir ->
            dir.listFiles { f -> f.isFile && f.name.endsWith(".ipsw", ignoreCase = true) && f.length() > 0L }
                ?.toList()
                ?: emptyList()
        }
            .distinctBy { it.canonicalPath }
            .sortedByDescending { it.lastModified() }
    }

    fun deleteLocalIpsw(file: File): Boolean {
        val deleted = runCatching { file.delete() }.getOrDefault(false)
        runCatching { File(file.parentFile, "${file.name}.part").delete() }
        return deleted
    }

    suspend fun fetchFirmwareCatalog(productType: String): Result<List<IpswFirmwareEntry>> =
        withContext(Dispatchers.IO) {
            if (productType.isBlank()) {
                return@withContext Result.failure(IllegalArgumentException("ProductType vazio — conecte um iPhone."))
            }
            var conn: HttpURLConnection? = null
            try {
                val url = URL("https://api.ipsw.me/v4/device/$productType?type=ipsw")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 12_000
                    readTimeout = 15_000
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("User-Agent", "PhoneCenterTools-ARM64/2.9")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    return@withContext Result.failure(IllegalStateException("api.ipsw.me retornou HTTP $code"))
                }
                val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                val parsed = json.decodeFromString<IpswApiDeviceResponse>(body)
                val sorted = parsed.firmwares
                    .map { fw -> if (fw.identifier.isBlank()) fw.copy(identifier = productType) else fw }
                    .filter { fw -> fw.identifier.equals(productType, ignoreCase = true) }
                    .sortedWith(
                        compareByDescending<IpswFirmwareEntry> { it.signed }
                            .thenByDescending { it.releasedate.orEmpty() }
                    )
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.SUCCESS,
                    "flash",
                    "Catálogo IPSW carregado para $productType: ${sorted.count { it.signed }} assinada(s) de ${sorted.size} versões."
                )
                Result.success(sorted)
            } catch (t: Throwable) {
                AppleNativeBridge.emitAppLog(
                    NativeLogLevel.ERROR,
                    "flash",
                    "Falha ao consultar catálogo IPSW ($productType): ${t.message}"
                )
                Result.failure(t)
            } finally {
                conn?.disconnect()
            }
        }

    suspend fun downloadFirmware(entry: IpswFirmwareEntry): Result<File> = withContext(Dispatchers.IO) {
        val target = getLocalIpswFile(entry)
        if (target.exists() && entry.filesize > 0L && target.length() == entry.filesize) {
            _downloadState.value = IpswDownloadState(
                isDownloading = false,
                targetBuildId = entry.buildid,
                targetVersion = entry.version,
                downloadedBytes = target.length(),
                totalBytes = target.length(),
                savedFilePath = target.absolutePath
            )
            return@withContext Result.success(target)
        }

        val partFile = File(target.parentFile, "${target.name}.part")
        var conn: HttpURLConnection? = null
        try {
            _downloadState.value = IpswDownloadState(
                isDownloading = true,
                targetBuildId = entry.buildid,
                targetVersion = entry.version,
                totalBytes = entry.filesize
            )
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "flash",
                "Iniciando download IPSW iOS ${entry.version} (${entry.buildid}) do CDN Apple..."
            )

            conn = (URL(entry.url).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 15_000
                readTimeout = 30_000
                setRequestProperty("User-Agent", "3uBatchPro-Android-ARM64/2.1")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("CDN Apple retornou HTTP $code")
            }
            val total = conn.contentLengthLong.takeIf { it > 0L } ?: entry.filesize
            var downloaded = 0L
            var lastTickMs = System.currentTimeMillis()
            var lastBytes = 0L
            val buf = ByteArray(128 * 1024)

            BufferedInputStream(conn.inputStream, 128 * 1024).use { input ->
                FileOutputStream(partFile).use { output ->
                    while (true) {
                        currentCoroutineContext().ensureActive()
                        val read = input.read(buf)
                        if (read <= 0) break
                        output.write(buf, 0, read)
                        downloaded += read

                        val now = System.currentTimeMillis()
                        if (now - lastTickMs >= 400L) {
                            val dtSec = ((now - lastTickMs).coerceAtLeast(1L)) / 1000.0
                            val speed = ((downloaded - lastBytes) / dtSec).toLong().coerceAtLeast(0L)
                            lastTickMs = now
                            lastBytes = downloaded
                            _downloadState.value = IpswDownloadState(
                                isDownloading = true,
                                targetBuildId = entry.buildid,
                                targetVersion = entry.version,
                                downloadedBytes = downloaded,
                                totalBytes = total,
                                speedBytesPerSec = speed
                            )
                        }
                    }
                }
            }

            if (target.exists()) target.delete()
            check(partFile.renameTo(target)) { "Falha ao finalizar arquivo IPSW" }

            _downloadState.value = IpswDownloadState(
                isDownloading = false,
                targetBuildId = entry.buildid,
                targetVersion = entry.version,
                downloadedBytes = target.length(),
                totalBytes = target.length(),
                savedFilePath = target.absolutePath
            )
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.SUCCESS,
                "flash",
                "IPSW baixado com sucesso: ${target.name} (${target.length() / (1024 * 1024)} MB)"
            )
            Result.success(target)
        } catch (t: Throwable) {
            partFile.delete()
            _downloadState.value = IpswDownloadState(
                isDownloading = false,
                targetBuildId = entry.buildid,
                targetVersion = entry.version,
                error = t.message
            )
            AppleNativeBridge.emitAppLog(NativeLogLevel.ERROR, "flash", "Download IPSW interrompido: ${t.message}")
            Result.failure(t)
        } finally {
            conn?.disconnect()
        }
    }

    suspend fun verifyLocalIpswWithAppleTss(
        ipswFile: File?,
        ipswUri: Uri?,
        ecidDec: String,
        chipIdHex: String,
        boardIdHex: String,
        mode: SmartFlashMode
    ): IpswTssVerificationResult = withContext(Dispatchers.IO) {
        val manifestBytes = runCatching {
            when {
                ipswFile != null && ipswFile.exists() -> extractBuildManifestFromFile(ipswFile)
                ipswUri != null -> extractBuildManifestFromUri(ipswUri)
                else -> null
            }
        }.getOrElse { err ->
            return@withContext IpswTssVerificationResult(error = "Erro lendo IPSW: ${err.message}")
        }

        if (manifestBytes == null || manifestBytes.isEmpty()) {
            return@withContext IpswTssVerificationResult(
                error = "BuildManifest.plist não encontrado no arquivo selecionado (verifique se é um .ipsw válido)."
            )
        }

        val shshFile = File(
            getShshDirectory(),
            "ECID_${ecidDec.ifBlank { "unknown" }}_${mode.restoreBehavior}_${System.currentTimeMillis()}.shsh2"
        )
        val rawJson = AppleNativeBridge.nativeVerifyIpswAndFetchTss(
            manifestBytes = manifestBytes,
            ecidDec = ecidDec,
            chipIdHex = chipIdHex,
            boardIdHex = boardIdHex,
            restoreBehavior = mode.restoreBehavior,
            shshSavePath = shshFile.absolutePath
        )

        runCatching {
            json.decodeFromString<IpswTssVerificationResult>(rawJson)
        }.getOrElse {
            IpswTssVerificationResult(error = "Resposta TSS inválida: ${it.message}")
        }
    }

    private fun extractBuildManifestFromFile(file: File): ByteArray? {
        ZipFile(file).use { zf ->
            val entry = zf.getEntry("BuildManifest.plist") ?: return null
            return zf.getInputStream(entry).use { it.readBytes() }
        }
    }

    private fun extractBuildManifestFromUri(uri: Uri): ByteArray? {
        context.contentResolver.openInputStream(uri)?.use { stream ->
            ZipInputStream(BufferedInputStream(stream, 64 * 1024)).use { zis ->
                while (true) {
                    val entry = zis.nextEntry ?: break
                    if (entry.name.equals("BuildManifest.plist", ignoreCase = true)) {
                        return zis.readBytes()
                    }
                    zis.closeEntry()
                }
            }
        }
        return null
    }
}
