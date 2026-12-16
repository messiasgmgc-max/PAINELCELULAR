package com.applebatch.activator.flash

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.nativebridge.AppleNativeBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest

enum class OdinSlotType(val code: String, val subtitle: String) {
    BL("BL", "Bootloader (sboot / abl / tzsw)"),
    AP("AP", "Sistema (boot / init_boot / super / vendor)"),
    CP("CP", "Modem / Baseband (modem / NON-HLOS)"),
    CSC("CSC", "Região / Operadora (CSC apaga dados • HOME_CSC mantém)")
}

@Serializable
data class OdinPitEntry(
    val id: Int = 0,
    val partitionName: String = "",
    val flashFilename: String = "",
    val blockSize: Long = 0L,
    val blockCount: Long = 0L
)

@Serializable
data class OdinPitResponse(
    val ok: Boolean = false,
    val protocolVersion: Int = 0,
    val productId: Int = 0,
    val partitions: List<OdinPitEntry> = emptyList(),
    val error: String? = null
)

@Serializable
data class OdinFlashStatus(
    val isRunning: Boolean = false,
    val finished: Boolean = false,
    val success: Boolean = false,
    val currentIndex: Int = 0,
    val totalPartitions: Int = 0,
    val currentPartition: String = "",
    val overallProgress: Double = 0.0,
    val lastLog: String = "",
    val errorMessage: String = ""
)

data class OdinTarEntry(
    val name: String,
    val dataOffset: Long,
    val size: Long,
    val isLz4: Boolean
)

data class OdinSlotFile(
    val slot: OdinSlotType,
    val displayName: String,
    val localFilePath: String,
    val totalSizeBytes: Long,
    val entries: List<OdinTarEntry>,
    val md5Verified: Boolean?,
    val md5StatusText: String,
    val isHomeCsc: Boolean = false
)

data class OdinMatchedPartition(
    val slot: OdinSlotType,
    val tarEntry: OdinTarEntry,
    val pitEntry: OdinPitEntry,
    val filePath: String
)

data class OdinValidationReport(
    val isValid: Boolean,
    val matched: List<OdinMatchedPartition>,
    val unmatched: List<String>,
    val ignoredFiles: List<String>,
    val warnings: List<String>,
    val totalBytes: Long,
    val manifestLines: String
)

/**
 * Gerenciador de firmware Samsung Odin (.tar / .tar.md5):
 *  - Importa pacotes via SAF em streaming (buffer 1 MB, suportando AP de 6–12 GB sem estourar RAM).
 *  - Lê cabeçalhos POSIX/USTAR de 512 bytes diretamente via RandomAccessFile.
 *  - Verifica integridade MD5 do trailer .tar.md5 antes do flash.
 *  - Cruza cada imagem com a tabela PIT real lida do aparelho em Download Mode (Re-Partition desabilitado).
 */
object SamsungOdinManager {

    private val MD5_TRAILER_REGEX = Regex("""^([0-9a-fA-F]{32})\s{1,2}(.+)$""")

    suspend fun importAndInspectSlot(
        context: Context,
        slot: OdinSlotType,
        uri: Uri,
        verifyMd5: Boolean = true
    ): OdinSlotFile = withContext(Dispatchers.IO) {
        val displayName = resolveDisplayName(context, uri) ?: "${slot.code}.tar"
        val safeName = displayName.replace(Regex("""[^a-zA-Z0-9._-]"""), "_")
        val odinDir = File(context.getExternalFilesDir("odin") ?: context.filesDir, "slots").apply { mkdirs() }

        // Remove arquivo anterior do mesmo slot para não acumular gigabytes no Tab S9
        odinDir.listFiles()?.filter { it.name.startsWith("${slot.code}_") }?.forEach {
            runCatching { it.delete() }
        }

        val destFile = File(odinDir, "${slot.code}_$safeName")
        AppleNativeBridge.emitAppLog(
            NativeLogLevel.INFO,
            "SamsungOdin",
            "Importando slot ${slot.code}: $displayName..."
        )

        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(destFile).use { output ->
                val buf = ByteArray(1024 * 1024)
                while (true) {
                    val read = input.read(buf)
                    if (read <= 0) break
                    output.write(buf, 0, read)
                }
                output.flush()
            }
        } ?: error("Não foi possível abrir o arquivo selecionado para ${slot.code}")

        val entries = parseTarEntries(destFile)
        val isTarMd5 = displayName.endsWith(".tar.md5", ignoreCase = true)
        val (md5Ok, md5Msg) = if (isTarMd5 && verifyMd5) {
            verifyTarMd5Trailer(destFile)
        } else if (isTarMd5) {
            null to "MD5 não verificado"
        } else {
            null to "Arquivo .tar sem trailer MD5"
        }

        val isHomeCsc = slot == OdinSlotType.CSC &&
            displayName.contains("HOME_CSC", ignoreCase = true)

        AppleNativeBridge.emitAppLog(
            if (md5Ok == false) NativeLogLevel.ERROR else NativeLogLevel.SUCCESS,
            "SamsungOdin",
            "Slot ${slot.code} pronto: ${entries.size} imagem(ns) • $md5Msg"
        )

        OdinSlotFile(
            slot = slot,
            displayName = displayName,
            localFilePath = destFile.absolutePath,
            totalSizeBytes = destFile.length(),
            entries = entries,
            md5Verified = md5Ok,
            md5StatusText = md5Msg,
            isHomeCsc = isHomeCsc
        )
    }

    fun clearSlotFile(slotFile: OdinSlotFile?) {
        if (slotFile == null) return
        runCatching { File(slotFile.localFilePath).delete() }
    }

    /**
     * Parser streaming de cabeçalhos POSIX/USTAR (512 bytes) sem extrair o .tar para o disco.
     * Calcula o offset exato de cada imagem dentro do .tar para o motor C++ ler direto em streaming.
     */
    fun parseTarEntries(tarFile: File): List<OdinTarEntry> {
        val entries = mutableListOf<OdinTarEntry>()
        val header = ByteArray(512)
        val fileLen = tarFile.length()

        RandomAccessFile(tarFile, "r").use { raf ->
            var pos = 0L
            while (pos + 512L <= fileLen) {
                raf.seek(pos)
                val read = raf.read(header)
                if (read < 512) break

                // Dois blocos zerados indicam fim do arquivo TAR (antes do trailer MD5)
                if (isAllZero(header)) break

                // Verifica checksum simples do header ou se chegamos no trailer ASCII MD5
                val name = readCString(header, 0, 100).trim()
                if (name.isBlank()) break
                val sizeStr = readCString(header, 124, 12).trim()
                val size = parseOctalSize(sizeStr) ?: break
                val typeFlag = header[156].toInt().toChar()

                val dataOffset = pos + 512L
                if (dataOffset + size > fileLen) break

                // Ignora diretórios ('5'), PAX extended headers ('x', 'g') e meta arquivos
                val isRegularFile = typeFlag == '0' || typeFlag == '\u0000'
                if (isRegularFile && size > 0L && !name.startsWith("PaxHeader", ignoreCase = true)) {
                    val cleanName = name.substringAfterLast('/')
                    entries += OdinTarEntry(
                        name = cleanName,
                        dataOffset = dataOffset,
                        size = size,
                        isLz4 = cleanName.endsWith(".lz4", ignoreCase = true)
                    )
                }

                val padded = ((size + 511L) / 512L) * 512L
                pos = dataOffset + padded
            }
        }
        return entries
    }

    /**
     * Verifica o trailer MD5 de um arquivo `.tar.md5` (última linha ASCII `<32-hex>  <filename>\n`).
     * Calcula MD5 em streaming sobre todos os bytes anteriores ao trailer.
     */
    fun verifyTarMd5Trailer(file: File): Pair<Boolean?, String> {
        val totalLen = file.length()
        if (totalLen < 64) return false to "Arquivo muito pequeno para .tar.md5"

        val tailSize = minOf(512L, totalLen).toInt()
        val tailBytes = ByteArray(tailSize)
        RandomAccessFile(file, "r").use { raf ->
            raf.seek(totalLen - tailSize)
            raf.readFully(tailBytes)
        }

        // Procura o início da última linha não-vazia após o último bloco zero do TAR
        var lineEnd = tailSize
        while (lineEnd > 0 && (tailBytes[lineEnd - 1] == '\n'.code.toByte() || tailBytes[lineEnd - 1] == '\r'.code.toByte())) {
            lineEnd--
        }
        var lineStart = lineEnd
        while (lineStart > 0 && tailBytes[lineStart - 1] != 0.toByte() && tailBytes[lineStart - 1] != '\n'.code.toByte()) {
            lineStart--
        }
        val trailerText = String(tailBytes, lineStart, lineEnd - lineStart, Charsets.US_ASCII).trim()
        val match = MD5_TRAILER_REGEX.matchEntire(trailerText)
            ?: return null to "Trailer MD5 não encontrado (tratado como .tar simples)"

        val expectedMd5 = match.groupValues[1].lowercase()
        val tarPayloadLen = totalLen - (tailSize - lineStart)
        if (tarPayloadLen <= 0L) return false to "Trailer MD5 inválido"

        val md = MessageDigest.getInstance("MD5")
        val buf = ByteArray(1024 * 1024)
        var remaining = tarPayloadLen
        FileInputStream(file).use { fis ->
            while (remaining > 0L) {
                val toRead = minOf(buf.size.toLong(), remaining).toInt()
                val n = fis.read(buf, 0, toRead)
                if (n <= 0) break
                md.update(buf, 0, n)
                remaining -= n
            }
        }
        val actualMd5 = md.digest().joinToString("") { "%02x".format(it) }
        return if (actualMd5 == expectedMd5) {
            true to "MD5 OK (${actualMd5.take(10)}...)"
        } else {
            false to "MD5 INVÁLIDO! Arquivo corrompido (esperado ${expectedMd5.take(8)}, obtido ${actualMd5.take(8)})"
        }
    }

    /**
     * Cruza todos os slots selecionados (BL, AP, CP, CSC) com a tabela PIT real do Samsung conectado.
     * Re-Partition é permanentemente ignorado/bloqueado por segurança.
     */
    fun buildValidationReport(
        pit: OdinPitResponse?,
        slots: Map<OdinSlotType, OdinSlotFile>
    ): OdinValidationReport {
        val warnings = mutableListOf<String>()
        val ignored = mutableListOf<String>()
        val unmatched = mutableListOf<String>()
        val matchedByPitId = LinkedHashMap<Int, OdinMatchedPartition>()

        if (pit == null || !pit.ok || pit.partitions.isEmpty()) {
            return OdinValidationReport(
                isValid = false,
                matched = emptyList(),
                unmatched = emptyList(),
                ignoredFiles = emptyList(),
                warnings = listOf("Conecte o Samsung em Download Mode e clique em 'Ler PIT (LOKE)' antes de gravar."),
                totalBytes = 0L,
                manifestLines = ""
            )
        }

        // Verifica se algum slot tem MD5 corrompido
        var hasCorruptedMd5 = false
        slots.values.forEach { slotFile ->
            if (slotFile.md5Verified == false) {
                hasCorruptedMd5 = true
                warnings += "${slotFile.slot.code} (${slotFile.displayName}): ${slotFile.md5StatusText}"
            }
            if (slotFile.slot == OdinSlotType.CSC) {
                if (slotFile.isHomeCsc) {
                    warnings += "HOME_CSC detectado: os dados do usuário serão preservados."
                } else {
                    warnings += "CSC padrão detectado: o aparelho fará Factory Reset (apagará dados)."
                }
            }
        }

        val orderedSlots = listOf(OdinSlotType.BL, OdinSlotType.AP, OdinSlotType.CP, OdinSlotType.CSC)
        for (slotType in orderedSlots) {
            val slotFile = slots[slotType] ?: continue
            for (entry in slotFile.entries) {
                // Ignora arquivos .pit e meta-data (Re-Partition permanentemente bloqueado)
                if (entry.name.endsWith(".pit", ignoreCase = true) ||
                    entry.name.equals("meta-data", ignoreCase = true) ||
                    entry.name.endsWith(".txt", ignoreCase = true)
                ) {
                    ignored += "${slotType.code}/${entry.name} (ignorado — Re-Partition bloqueado)"
                    continue
                }

                val pitMatch = findPitMatch(entry.name, pit.partitions)
                if (pitMatch != null) {
                    matchedByPitId[pitMatch.id] = OdinMatchedPartition(
                        slot = slotType,
                        tarEntry = entry,
                        pitEntry = pitMatch,
                        filePath = slotFile.localFilePath
                    )
                } else {
                    unmatched += "${slotType.code}/${entry.name}"
                }
            }
        }

        if (unmatched.isNotEmpty()) {
            warnings += "${unmatched.size} arquivo(s) não encontrado(s) no PIT deste aparelho (verifique se a ROM corresponde ao modelo exato!)."
        }

        val matchedList = matchedByPitId.values.toList()
        val totalBytes = matchedList.sumOf { it.tarEntry.size }
        val manifest = matchedList.joinToString("\n") { m ->
            val lz4Flag = if (m.tarEntry.isLz4) "1" else "0"
            "${m.pitEntry.id}|${m.pitEntry.partitionName}|${m.filePath}|${m.tarEntry.dataOffset}|${m.tarEntry.size}|$lz4Flag"
        }

        val canFlash = !hasCorruptedMd5 && matchedList.isNotEmpty()
        return OdinValidationReport(
            isValid = canFlash,
            matched = matchedList,
            unmatched = unmatched,
            ignoredFiles = ignored,
            warnings = warnings,
            totalBytes = totalBytes,
            manifestLines = manifest
        )
    }

    private fun findPitMatch(tarName: String, partitions: List<OdinPitEntry>): OdinPitEntry? {
        val baseNoLz4 = tarName.removeSuffix(".lz4").removeSuffix(".LZ4")
        val baseStem = baseNoLz4.substringBeforeLast('.')

        // 1. Match exato pelo flashFilename (com ou sem .lz4)
        partitions.firstOrNull { p ->
            p.flashFilename.equals(tarName, ignoreCase = true) ||
                p.flashFilename.equals(baseNoLz4, ignoreCase = true)
        }?.let { return it }

        // 2. Match pelo partitionName (ex.: boot.img.lz4 -> BOOT, super.img.lz4 -> SUPER)
        partitions.firstOrNull { p ->
            p.partitionName.equals(baseStem, ignoreCase = true) ||
                p.flashFilename.substringBeforeLast('.').equals(baseStem, ignoreCase = true)
        }?.let { return it }

        return null
    }

    private fun resolveDisplayName(context: Context, uri: Uri): String? {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/')
    }

    private fun isAllZero(buf: ByteArray): Boolean {
        for (b in buf) if (b != 0.toByte()) return false
        return true
    }

    private fun readCString(buf: ByteArray, offset: Int, maxLen: Int): String {
        var end = offset
        val limit = minOf(buf.size, offset + maxLen)
        while (end < limit && buf[end] != 0.toByte()) end++
        return String(buf, offset, end - offset, Charsets.US_ASCII)
    }

    private fun parseOctalSize(raw: String): Long? {
        if (raw.isEmpty()) return 0L
        return runCatching { raw.trim().toLong(8) }.getOrNull()
    }
}
