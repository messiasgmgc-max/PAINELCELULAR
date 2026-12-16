package com.applebatch.activator.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Usb
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.flash.OdinSlotType
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.formatBytes
import com.applebatch.activator.ui.theme.LocalThreeUColors

@Composable
fun SamsungOdinView(
    devices: List<AppleDeviceUiState>,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val odinPit by viewModel.odinPit.collectAsStateWithLifecycle()
    val odinBusy by viewModel.odinBusy.collectAsStateWithLifecycle()
    val importingSlot by viewModel.odinImportingSlot.collectAsStateWithLifecycle()
    val slots by viewModel.odinSlots.collectAsStateWithLifecycle()
    val validation by viewModel.odinValidation.collectAsStateWithLifecycle()
    val flashStatus by viewModel.odinFlashStatus.collectAsStateWithLifecycle()

    val odinDevice = remember(devices) { devices.firstOrNull { it.isSamsungDownloadMode } }
    var pendingPickerSlot by remember { mutableStateOf<OdinSlotType?>(null) }
    var showPitTable by remember { mutableStateOf(false) }
    var showFlashConfirmDialog by remember { mutableStateOf(false) }

    val filePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        val slot = pendingPickerSlot
        pendingPickerSlot = null
        if (uri != null && slot != null) {
            viewModel.odinSelectSlotUri(slot, uri)
        }
    }

    val scrollState = rememberScrollState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Cabeçalho + Status do Samsung Download Mode (LOKE)
        Card(
            colors = CardDefaults.cardColors(containerColor = c.cardBg),
            border = BorderStroke(1.dp, if (odinDevice != null) Color(0xFF0EA5E9) else c.border),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(Color(0xFF0EA5E9).copy(alpha = 0.14f))
                        ) {
                            Icon(Icons.Default.Memory, null, tint = Color(0xFF0EA5E9), modifier = Modifier.size(22.dp))
                        }
                        Column {
                            Text(
                                "Samsung Odin Nativo (LOKE v3/v4 • ARM64)",
                                color = c.textPrimary,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 15.sp
                            )
                            Text(
                                "Streaming .tar / .tar.md5 + LZ4 sem Root • Re-Partition bloqueado por segurança",
                                color = c.textSecondary,
                                fontSize = 11.sp
                            )
                        }
                    }

                    Surface(
                        color = if (odinDevice != null) Color(0xFF0EA5E9).copy(alpha = 0.14f) else c.surfaceSubtle,
                        border = BorderStroke(1.dp, if (odinDevice != null) Color(0xFF0EA5E9) else c.border),
                        shape = RoundedCornerShape(50)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Box(
                                Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(if (odinDevice != null) Color(0xFF0EA5E9) else c.textSecondary)
                            )
                            Text(
                                text = if (odinDevice != null) "ADDED! (fd=${odinDevice.fileDescriptor})" else "Aguardando Download Mode",
                                color = if (odinDevice != null) Color(0xFF0EA5E9) else c.textSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }

                if (odinDevice == null) {
                    Surface(
                        color = c.surfaceSubtle,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, c.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Icon(Icons.Default.Usb, null, tint = c.accentBlue, modifier = Modifier.size(20.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "Coloque o Samsung em Download Mode (Odin Mode)",
                                    color = c.textPrimary,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
                                )
                                Text(
                                    "Com o aparelho desligado, segure Vol+ e Vol- juntos enquanto pluga o cabo USB-C no Hub, depois confirme com Vol+ (PID 0x685D).",
                                    color = c.textSecondary,
                                    fontSize = 11.sp
                                )
                            }
                            OutlinedButton(onClick = { viewModel.rescanUsbHub() }) {
                                Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Varrer", fontSize = 11.sp)
                            }
                        }
                    }
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Button(
                            onClick = { viewModel.odinHandshakeAndReadPit(odinDevice.sessionKey) },
                            enabled = !odinBusy && !flashStatus.isRunning,
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0EA5E9), contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            if (odinBusy) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(15.dp),
                                    color = Color.White,
                                    strokeWidth = 2.dp
                                )
                            } else {
                                Icon(Icons.Default.Security, null, modifier = Modifier.size(16.dp))
                            }
                            Spacer(Modifier.width(6.dp))
                            Text("Ler PIT (LOKE)", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }

                        OutlinedButton(
                            onClick = { viewModel.odinReboot(odinDevice.sessionKey) },
                            enabled = !odinBusy && !flashStatus.isRunning,
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Icon(Icons.Default.RestartAlt, null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Sair Download Mode (Reboot)", fontSize = 12.sp)
                        }

                        if (odinPit?.ok == true) {
                            TextButton(onClick = { showPitTable = !showPitTable }) {
                                Text(
                                    if (showPitTable) "Ocultar PIT (${odinPit?.partitions?.size})"
                                    else "Ver PIT (${odinPit?.partitions?.size} partições)",
                                    fontSize = 12.sp
                                )
                            }
                        }
                    }
                }

                // Resultado do handshake LOKE / PIT
                odinPit?.let { pit ->
                    Surface(
                        color = if (pit.ok) c.verifyGreen.copy(alpha = 0.08f) else c.errorRed.copy(alpha = 0.08f),
                        border = BorderStroke(1.dp, if (pit.ok) c.verifyGreen.copy(alpha = 0.4f) else c.errorRed.copy(alpha = 0.4f)),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = if (pit.ok) {
                                    "LOKE v${pit.protocolVersion} conectado • ${pit.partitions.size} partições lidas do aparelho (PID 0x${pit.productId.toString(16).uppercase()})"
                                } else {
                                    "Erro LOKE/PIT: ${pit.error ?: "falha de comunicação"}"
                                },
                                color = if (pit.ok) c.verifyGreen else c.errorRed,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                            if (pit.ok && showPitTable) {
                                HorizontalDivider(color = c.border, modifier = Modifier.padding(vertical = 4.dp))
                                pit.partitions.take(40).forEach { part ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            "#${part.id} ${part.partitionName}",
                                            color = c.textPrimary,
                                            fontSize = 11.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            part.flashFilename.ifBlank { "—" },
                                            color = c.textSecondary,
                                            fontSize = 11.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                                if (pit.partitions.size > 40) {
                                    Text(
                                        "... e mais ${pit.partitions.size - 40} partições",
                                        color = c.textSecondary,
                                        fontSize = 10.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // 2. Painel de Progresso Ao Vivo do Flash Odin (quando rodando ou finalizado)
        if (flashStatus.isRunning || flashStatus.finished) {
            val accent = when {
                flashStatus.isRunning -> Color(0xFF0EA5E9)
                flashStatus.success -> c.verifyGreen
                else -> c.errorRed
            }
            Card(
                colors = CardDefaults.cardColors(containerColor = accent.copy(alpha = 0.08f)),
                border = BorderStroke(1.dp, accent.copy(alpha = 0.55f)),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = when {
                                flashStatus.isRunning -> "GRAVANDO [${flashStatus.currentIndex}/${flashStatus.totalPartitions}]: ${flashStatus.currentPartition}"
                                flashStatus.success -> "PASS! Firmware Samsung gravado com sucesso"
                                else -> "FAIL! ${flashStatus.errorMessage}"
                            },
                            color = accent,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 13.sp
                        )
                        if (flashStatus.isRunning) {
                            OutlinedButton(
                                onClick = { viewModel.odinCancelFlash() },
                                border = BorderStroke(1.dp, c.errorRed)
                            ) {
                                Icon(Icons.Default.Cancel, null, tint = c.errorRed, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Abortar", color = c.errorRed, fontSize = 11.sp)
                            }
                        }
                    }

                    LinearProgressIndicator(
                        progress = { flashStatus.overallProgress.toFloat().coerceIn(0f, 1f) },
                        color = accent,
                        trackColor = c.border,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(8.dp)
                            .clip(RoundedCornerShape(4.dp))
                    )

                    if (flashStatus.lastLog.isNotBlank()) {
                        Text(
                            text = flashStatus.lastLog,
                            color = c.textSecondary,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }

        // 3. Os 4 Slots Clássicos do Odin (BL / AP / CP / CSC)
        Card(
            colors = CardDefaults.cardColors(containerColor = c.cardBg),
            border = BorderStroke(1.dp, c.border),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Arquivos da Firmware (.tar / .tar.md5)",
                    color = c.textPrimary,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
                Text(
                    "Selecione os pacotes oficiais baixados para o modelo exato. O app verifica o MD5 automaticamente e descompacta .lz4 em streaming.",
                    color = c.textSecondary,
                    fontSize = 11.sp
                )

                OdinSlotType.entries.forEach { slotType ->
                    val slotFile = slots[slotType]
                    val isImportingThis = importingSlot == slotType

                    Surface(
                        color = c.surfaceSubtle,
                        border = BorderStroke(
                            1.dp,
                            when {
                                slotFile?.md5Verified == false -> c.errorRed
                                slotFile != null -> c.verifyGreen.copy(alpha = 0.5f)
                                else -> c.border
                            }
                        ),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Button(
                                onClick = {
                                    pendingPickerSlot = slotType
                                    filePickerLauncher.launch(arrayOf("*/*"))
                                },
                                enabled = importingSlot == null && !flashStatus.isRunning,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = if (slotFile != null) c.accentBlue else c.cardBg,
                                    contentColor = if (slotFile != null) Color.White else c.textPrimary
                                ),
                                border = if (slotFile == null) BorderStroke(1.dp, c.border) else null,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.width(86.dp)
                            ) {
                                if (isImportingThis) {
                                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                                } else {
                                    Text(slotType.code, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                                }
                            }

                            Column(modifier = Modifier.weight(1f)) {
                                if (slotFile == null) {
                                    Text(
                                        text = if (isImportingThis) "Importando e validando MD5..." else "Nenhum arquivo selecionado",
                                        color = c.textSecondary,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium
                                    )
                                    Text(slotType.subtitle, color = c.textSecondary.copy(alpha = 0.8f), fontSize = 10.sp)
                                } else {
                                    Text(
                                        text = slotFile.displayName,
                                        color = c.textPrimary,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${formatBytes(slotFile.totalSizeBytes)} • ${slotFile.entries.size} imagem(ns) • ${slotFile.md5StatusText}",
                                        color = if (slotFile.md5Verified == false) c.errorRed else c.verifyGreen,
                                        fontSize = 10.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }

                            if (slotFile != null && !flashStatus.isRunning) {
                                IconButton(onClick = { viewModel.odinClearSlot(slotType) }) {
                                    Icon(Icons.Default.Close, contentDescription = "Remover ${slotType.code}", tint = c.textSecondary)
                                }
                            } else if (slotFile == null) {
                                IconButton(
                                    enabled = importingSlot == null && !flashStatus.isRunning,
                                    onClick = {
                                        pendingPickerSlot = slotType
                                        filePickerLauncher.launch(arrayOf("*/*"))
                                    }
                                ) {
                                    Icon(Icons.Default.FolderOpen, contentDescription = "Escolher ${slotType.code}", tint = c.accentBlue)
                                }
                            }
                        }
                    }
                }
            }
        }

        // 4. Resumo de Validação PIT Cruzada + Botão START FLASH
        Card(
            colors = CardDefaults.cardColors(containerColor = c.cardBg),
            border = BorderStroke(1.dp, c.border),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Validação Pré-Flash (Segurança PIT)",
                    color = c.textPrimary,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )

                val report = validation
                if (report == null) {
                    Text(
                        "1) Conecte o Samsung em Download Mode e clique em 'Ler PIT (LOKE)'.\n2) Selecione os arquivos BL, AP, CP e CSC/HOME_CSC acima.",
                        color = c.textSecondary,
                        fontSize = 12.sp
                    )
                } else {
                    if (report.matched.isNotEmpty()) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Default.CheckCircle, null, tint = c.verifyGreen, modifier = Modifier.size(18.dp))
                            Text(
                                "${report.matched.size} partição(ões) casadas com o PIT (${formatBytes(report.totalBytes)} em disco)",
                                color = c.verifyGreen,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        }
                        Text(
                            text = report.matched.joinToString(", ") { "${it.pitEntry.partitionName}${if (it.tarEntry.isLz4) " (LZ4)" else ""}" },
                            color = c.textSecondary,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }

                    report.warnings.forEach { warn ->
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Default.Warning, null, tint = c.warningAmber, modifier = Modifier.size(16.dp))
                            Text(warn, color = c.warningAmber, fontSize = 11.sp)
                        }
                    }

                    if (report.unmatched.isNotEmpty()) {
                        Text(
                            "Não casados com PIT: ${report.unmatched.joinToString(", ")}",
                            color = c.errorRed,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }

                Spacer(Modifier.height(4.dp))

                Button(
                    onClick = { showFlashConfirmDialog = true },
                    enabled = odinDevice != null &&
                        validation?.isValid == true &&
                        !flashStatus.isRunning &&
                        importingSlot == null,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0EA5E9), contentColor = Color.White),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (flashStatus.isRunning) "GRAVANDO VIA ODIN/LOKE..." else "START FLASH (SAMSUNG ODIN)",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 14.sp
                    )
                }
            }
        }
    }

    if (showFlashConfirmDialog && odinDevice != null && validation != null) {
        val rep = validation!!
        AlertDialog(
            onDismissRequest = { showFlashConfirmDialog = false },
            title = { Text("Confirmar Flash Samsung Odin?", fontWeight = FontWeight.ExtraBold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Você está prestes a gravar ${rep.matched.size} partições via protocolo LOKE no dispositivo conectado (fd=${odinDevice.fileDescriptor}).")
                    Text("• Re-Partition: DESATIVADO (seguro)", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    Text("• Auto-Reboot ao concluir: ATIVADO", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    if (rep.unmatched.isNotEmpty()) {
                        Text(
                            "ATENÇÃO: ${rep.unmatched.size} arquivo(s) não foram encontrados no PIT. Só continue se tiver certeza absoluta de que a ROM é do modelo exato!",
                            color = c.errorRed,
                            fontSize = 12.sp
                        )
                    }
                    Text("NÃO desconecte o cabo USB-C nem deixe o tablet desligar durante a gravação.", fontSize = 12.sp)
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        showFlashConfirmDialog = false
                        viewModel.odinStartFlash(odinDevice.sessionKey)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0EA5E9), contentColor = Color.White)
                ) {
                    Text("Iniciar Flash Agora", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showFlashConfirmDialog = false }) {
                    Text("Cancelar")
                }
            }
        )
    }
}
