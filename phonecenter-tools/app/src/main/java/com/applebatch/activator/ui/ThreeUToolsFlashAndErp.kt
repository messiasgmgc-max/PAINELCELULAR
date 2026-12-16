package com.applebatch.activator.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.SettingsBackupRestore
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.config.ErpAuthType
import com.applebatch.activator.flash.SmartFlashMode
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.formatBytes
import com.applebatch.activator.ui.theme.LocalThreeUColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// ============================================================================
// 1. SMART FLASH VIEW (3uTools Smart Flash — Fase 1: Catálogo, IPSW, TSS SHSH2, Recovery/DFU)
// ============================================================================

@Composable
fun SmartFlashView(
    device: AppleDeviceUiState?,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current

    val catalog by viewModel.flashCatalog.collectAsStateWithLifecycle()
    val catalogLoading by viewModel.flashCatalogLoading.collectAsStateWithLifecycle()
    val catalogError by viewModel.flashCatalogError.collectAsStateWithLifecycle()
    val flashMode by viewModel.flashMode.collectAsStateWithLifecycle()
    val downloadedIpsws by viewModel.downloadedIpsws.collectAsStateWithLifecycle()
    val selectedLabel by viewModel.selectedLocalIpswLabel.collectAsStateWithLifecycle()
    val downloadState by viewModel.downloadState.collectAsStateWithLifecycle()
    val tssResult by viewModel.tssResult.collectAsStateWithLifecycle()
    val tssVerifying by viewModel.tssVerifying.collectAsStateWithLifecycle()
    val flashPreFlightJson by viewModel.flashPreFlightJson.collectAsStateWithLifecycle()
    val flashPreFlightBusy by viewModel.flashPreFlightBusy.collectAsStateWithLifecycle()
    val flashStatus by viewModel.flashStatus.collectAsStateWithLifecycle()
    val automation by viewModel.automationConfig.collectAsStateWithLifecycle()
    var showFlashConfirmDialog by remember { mutableStateOf(false) }

    if (showFlashConfirmDialog) {
        val isErase = flashMode != SmartFlashMode.RETAIN_DATA
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { showFlashConfirmDialog = false },
            title = { Text("Confirmar Smart Flash (iOS)", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Dispositivo: ${device?.displayModel ?: "iPhone"}\nFirmware: ${selectedLabel.orEmpty()}\nModo: ${flashMode.label}",
                        color = c.textPrimary,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace
                    )
                    if (isErase) {
                        Surface(
                            color = c.errorRed.copy(alpha = 0.14f),
                            shape = RoundedCornerShape(6.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "ATENÇÃO: O modo ${flashMode.label} APAGARÁ TODOS OS DADOS do iPhone e fará instalação limpa do iOS.",
                                color = c.errorRed,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(8.dp)
                            )
                        }
                    }
                    Text(
                        text = "• Mantenha o cabo USB-C firme e NÃO desconecte durante a gravação.\n• Mantenha o Galaxy Tab S9 com bateria acima de 30%.\n• Quando o iPhone entrar em Modo Recovery / Restore, aceite a permissão USB do Android se aparecer na tela.",
                        color = c.textSecondary,
                        fontSize = 11.5.sp
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        showFlashConfirmDialog = false
                        viewModel.startIpswFlash(device)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White)
                ) {
                    Text("CONFIRMAR E PASSAR SOFTWARE", fontWeight = FontWeight.ExtraBold)
                }
            },
            dismissButton = {
                androidx.compose.material3.TextButton(onClick = { showFlashConfirmDialog = false }) {
                    Text("Cancelar")
                }
            }
        )
    }

    val pickIpswLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val uri = result.data?.data
        if (uri != null) {
            var name: String? = null
            runCatching {
                context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) name = cursor.getString(0)
                }
            }
            viewModel.selectLocalIpswUri(uri, name)
        }
    }

    fun launchIpswPickerInDownloadDir() {
        val intent = android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(android.content.Intent.CATEGORY_OPENABLE)
            type = "*/*"
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                val initialUri = android.net.Uri.parse(
                    "content://com.android.externalstorage.documents/document/primary%3AAndroid%2Fdata%2F${context.packageName}%2Ffiles%2Fipsw"
                )
                putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, initialUri)
            }
        }
        runCatching { pickIpswLauncher.launch(intent) }
    }

    val productType = device?.resolvedProductType.orEmpty()
    val ecidDisplay = device?.info?.ecidHex?.takeIf { it.isNotBlank() }
        ?: device?.recoveryInfo?.ecidHex.orEmpty()
    val cpidDisplay = device?.info?.chipId?.takeIf { it.isNotBlank() }
        ?: device?.recoveryInfo?.cpid.orEmpty()
    val bdidDisplay = device?.info?.boardId?.takeIf { it.isNotBlank() }
        ?: device?.recoveryInfo?.bdid.orEmpty()

    androidx.compose.runtime.LaunchedEffect(Unit) {
        viewModel.refreshDownloadedIpsws()
    }
    androidx.compose.runtime.LaunchedEffect(productType) {
        viewModel.clearStaleCatalogIfModelChanged(productType)
        if (productType.isNotBlank()) {
            viewModel.loadFirmwareCatalog(productType)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Cabeçalho Smart Flash + Controles de Recovery / DFU
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, if (device?.isRecoveryOrDfu == true) c.warningAmber else c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Icon(Icons.Default.SystemUpdate, null, tint = c.accentBlue, modifier = Modifier.size(28.dp))
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(
                                text = "Smart Flash (IPSW + Apple TSS SHSH2)",
                                color = c.textPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = if (device != null) {
                                    "${device.displayModel} • ECID: ${ecidDisplay.ifBlank { "—" }} • CPID: ${cpidDisplay.ifBlank { "—" }} • BDID: ${bdidDisplay.ifBlank { "—" }}"
                                } else {
                                    "Conecte um iPhone em modo Normal, Recovery (0x1281) ou DFU (0x1227)"
                                },
                                color = c.textSecondary,
                                fontSize = 11.5.sp,
                                fontFamily = FontFamily.Monospace,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (device?.isRecoveryOrDfu == true) {
                            Button(
                                onClick = { viewModel.exitRecoveryMode(device.sessionKey) },
                                colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                                shape = RoundedCornerShape(8.dp)
                            ) {
                                Icon(Icons.Default.SettingsBackupRestore, null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Sair do Recovery", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        } else if (device != null && device.udid.isNotBlank()) {
                            OutlinedButton(
                                onClick = { viewModel.enterRecovery(device.udid) },
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, c.warningAmber)
                            ) {
                                Icon(Icons.Default.SettingsBackupRestore, null, tint = c.warningAmber, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Entrar Recovery", color = c.warningAmber, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }

                // Motor completo Smart Flash nativo ARM64
                Surface(
                    color = c.verifyGreen.copy(alpha = 0.09f),
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, c.verifyGreen.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Default.VerifiedUser, null, tint = c.verifyGreen, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "Smart Flash Completo Ativo: Motor nativo idevicerestore ARM64 + libirecovery (FD Android sem root) + libzip + Apple TSS (gs.apple.com). Suporta Quick Flash (Limpo), Retain User's Data (Manter Dados), Pre-Flight SHSH2 e Sair do Recovery.",
                            color = c.textPrimary,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        }

        // Card 2: Seleção / Catálogo de Firmwares IPSW
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "1. SELECIONAR FIRMWARE IPSW (${productType.ifBlank { "Sem ProductType" }})",
                        color = c.accentBlue,
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { launchIpswPickerInDownloadDir() },
                            shape = RoundedCornerShape(8.dp),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Default.FolderOpen, null, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("Importar .ipsw Local", fontSize = 11.5.sp)
                        }
                        Button(
                            onClick = { viewModel.loadFirmwareCatalog(productType) },
                            enabled = productType.isNotBlank() && !catalogLoading,
                            colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            if (catalogLoading) {
                                CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp, color = Color.White)
                            } else {
                                Icon(Icons.Default.Refresh, null, modifier = Modifier.size(15.dp))
                            }
                            Spacer(Modifier.width(5.dp))
                            Text("Buscar Assinadas", fontSize = 11.5.sp)
                        }
                    }
                }

                // Progresso de download em tempo real
                if (downloadState.isDownloading) {
                    Surface(
                        color = c.surfaceSubtle,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, c.accentBlue.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Baixando iOS ${downloadState.targetVersion} (${downloadState.targetBuildId}) — ${(downloadState.progress * 100).toInt()}%",
                                    color = c.textPrimary,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
                                )
                                OutlinedButton(
                                    onClick = { viewModel.cancelIpswDownload() },
                                    border = BorderStroke(1.dp, c.errorRed),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Icon(Icons.Default.Cancel, null, tint = c.errorRed, modifier = Modifier.size(14.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Cancelar", color = c.errorRed, fontSize = 11.sp)
                                }
                            }
                            LinearProgressIndicator(
                                progress = { downloadState.progress },
                                modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(4.dp)),
                                color = c.accentBlue,
                                trackColor = c.border
                            )
                            Text(
                                text = "${formatBytes(downloadState.downloadedBytes)} / ${formatBytes(downloadState.totalBytes)} • ${formatBytes(downloadState.speedBytesPerSec)}/s",
                                color = c.textSecondary,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }

                if (catalogError != null) {
                    Text("Erro catálogo: $catalogError", color = c.errorRed, fontSize = 12.sp)
                }

                // Lista de firmwares assinadas filtrada ESTRITAMENTE para o modelo conectado
                val signedList = remember(catalog, productType) {
                    if (productType.isBlank()) emptyList()
                    else catalog.filter { it.signed && it.identifier.equals(productType, ignoreCase = true) }.take(6)
                }
                if (signedList.isNotEmpty()) {
                    signedList.forEach { fw ->
                        val modelLabel = com.applebatch.activator.model.AppleModelCatalog.resolveMarketingName(fw.identifier)
                            ?: fw.identifier
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(c.surfaceSubtle)
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("iOS ${fw.version}", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                    Surface(color = c.verifyGreen.copy(alpha = 0.16f), shape = RoundedCornerShape(4.dp)) {
                                        Text(
                                            "ASSINADA",
                                            color = c.verifyGreen,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                    Text(
                                        "$modelLabel (${fw.identifier})",
                                        color = c.accentBlue,
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                                Text(
                                    "Build ${fw.buildid} • ${formatBytes(fw.filesize)} • ${fw.releasedate?.take(10) ?: "—"}",
                                    color = c.textSecondary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                            Button(
                                onClick = { viewModel.downloadIpsw(fw, productType) },
                                enabled = !downloadState.isDownloading,
                                colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                                shape = RoundedCornerShape(8.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                            ) {
                                Icon(Icons.Default.CloudDownload, null, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(5.dp))
                                Text("Baixar", fontSize = 11.5.sp)
                            }
                        }
                    }
                } else if (!catalogLoading && productType.isNotBlank()) {
                    Text(
                        "Clique em \"Buscar Assinadas\" para listar as versões oficiais do iOS disponíveis para $productType ou importe um arquivo .ipsw local.",
                        color = c.textSecondary,
                        fontSize = 12.sp
                    )
                }

                // IPSWs já baixados no tablet (todos os arquivos .ipsw com troca em 1 toque + botão deletar)
                HorizontalDivider(color = c.border)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "IPSWs locais no tablet (${downloadedIpsws.size}):",
                        color = c.textSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold
                    )
                    OutlinedButton(
                        onClick = { viewModel.refreshDownloadedIpsws() },
                        shape = RoundedCornerShape(6.dp),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                        modifier = Modifier.height(26.dp)
                    ) {
                        Icon(Icons.Default.Refresh, null, modifier = Modifier.size(13.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Atualizar lista", fontSize = 10.sp)
                    }
                }
                if (downloadedIpsws.isEmpty()) {
                    Text(
                        "Nenhum arquivo .ipsw salvo na pasta do app ainda.",
                        color = c.textSecondary,
                        fontSize = 11.5.sp
                    )
                } else {
                    val expectedPrefix = productType.replace(",", "_")
                    downloadedIpsws.forEach { f ->
                        val isSel = selectedLabel == f.name
                        val isCompatible = productType.isBlank() ||
                            f.name.startsWith(expectedPrefix, ignoreCase = true) ||
                            f.name.contains(productType, ignoreCase = true)
                        Surface(
                            color = if (isSel) c.accentBlue.copy(alpha = 0.14f) else c.surfaceSubtle,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, if (isSel) c.accentBlue else c.border),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { viewModel.selectLocalIpswFile(f) }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        if (isSel) {
                                            Surface(color = c.verifyGreen.copy(alpha = 0.18f), shape = RoundedCornerShape(4.dp)) {
                                                Text(
                                                    "ATIVO",
                                                    color = c.verifyGreen,
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp)
                                                )
                                            }
                                        }
                                        if (productType.isNotBlank()) {
                                            Surface(
                                                color = (if (isCompatible) c.verifyGreen else c.warningAmber).copy(alpha = 0.14f),
                                                shape = RoundedCornerShape(4.dp)
                                            ) {
                                                Text(
                                                    if (isCompatible) "Compatível ($productType)" else "Outro modelo",
                                                    color = if (isCompatible) c.verifyGreen else c.warningAmber,
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp)
                                                )
                                            }
                                        }
                                    }
                                    Text(
                                        text = f.name,
                                        color = if (isSel) c.accentBlue else c.textPrimary,
                                        fontWeight = if (isSel) FontWeight.Bold else FontWeight.Medium,
                                        fontSize = 11.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Text(
                                    formatBytes(f.length()),
                                    color = c.textSecondary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                                androidx.compose.material3.IconButton(
                                    onClick = { viewModel.deleteLocalIpswFile(f) },
                                    modifier = Modifier.size(32.dp)
                                ) {
                                    Icon(
                                        imageVector = androidx.compose.material.icons.Icons.Default.Delete,
                                        contentDescription = "Excluir IPSW",
                                        tint = c.errorRed,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }
                    }
                }

                if (!selectedLabel.isNullOrBlank()) {
                    Surface(
                        color = c.verifyGreen.copy(alpha = 0.10f),
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, c.verifyGreen.copy(alpha = 0.35f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "IPSW ativo selecionado: $selectedLabel",
                            color = c.verifyGreen,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                        )
                    }
                }
            }
        }

        // Card 3: Modo de Flash 3uTools + Validação TSS (gs.apple.com)
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("2. MODO DE FLASH (3uTools) & TICKET SHSH2", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)

                SmartFlashMode.entries.forEach { mode ->
                    val selected = flashMode == mode
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (selected) c.accentBlue.copy(alpha = 0.10f) else c.surfaceSubtle)
                            .clickable { viewModel.setFlashMode(mode) }
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RadioButton(selected = selected, onClick = { viewModel.setFlashMode(mode) })
                        Column(modifier = Modifier.weight(1f)) {
                            Text(mode.label, color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                            Text(mode.description, color = c.textSecondary, fontSize = 11.sp)
                        }
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = automation.skipSetupOnActivate,
                        onCheckedChange = { checked ->
                            viewModel.updateAutomationConfig { it.copy(skipSetupOnActivate = checked) }
                        }
                    )
                    Text(
                        "Pular Setup Assistant automaticamente após ativar (estilo 3uTools)",
                        color = c.textPrimary,
                        fontSize = 12.sp
                    )
                }

                // Botão Mestre 3uTools: FLASH NOW (idevicerestore ARM64 completo)
                if (flashStatus.isRunning || flashStatus.finished) {
                    val pct = (flashStatus.overallProgress * 100.0).toInt().coerceIn(0, 100)
                    val borderCol = when {
                        flashStatus.isRunning -> c.accentBlue
                        flashStatus.success -> c.verifyGreen
                        else -> c.errorRed
                    }
                    Surface(
                        color = borderCol.copy(alpha = 0.10f),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.5.dp, borderCol),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = flashStatus.stepLabel.ifBlank { "Restaurando iOS..." },
                                    color = borderCol,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 13.sp,
                                    modifier = Modifier.weight(1f)
                                )
                                Text(
                                    text = "$pct%",
                                    color = borderCol,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 16.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                            LinearProgressIndicator(
                                progress = { flashStatus.overallProgress.toFloat().coerceIn(0f, 1f) },
                                modifier = Modifier.fillMaxWidth().height(9.dp).clip(RoundedCornerShape(5.dp)),
                                color = borderCol,
                                trackColor = c.border
                            )
                            if (flashStatus.lastLogLine.isNotBlank()) {
                                Text(
                                    text = flashStatus.lastLogLine,
                                    color = c.textSecondary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            if (flashStatus.errorMessage.isNotBlank()) {
                                Text(
                                    text = "Erro: ${flashStatus.errorMessage}",
                                    color = c.errorRed,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
                                )
                            }
                            if (flashStatus.isRunning) {
                                OutlinedButton(
                                    onClick = { viewModel.cancelIpswFlash() },
                                    border = BorderStroke(1.dp, c.errorRed),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Icon(Icons.Default.Cancel, null, tint = c.errorRed, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Cancelar Flash", color = c.errorRed, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }

                Button(
                    onClick = { showFlashConfirmDialog = true },
                    enabled = !selectedLabel.isNullOrBlank() && !flashStatus.isRunning && device != null && !device.isAndroid,
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White)
                ) {
                    Icon(Icons.Default.SystemUpdate, null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (flashStatus.isRunning) "PASSANDO SOFTWARE..." else "FLASH NOW — PASSAR SOFTWARE (${flashMode.restoreBehavior.uppercase()})",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 14.sp
                    )
                }

                Button(
                    onClick = { viewModel.verifySelectedIpswTss(device) },
                    enabled = !selectedLabel.isNullOrBlank() && !tssVerifying && !flashStatus.isRunning && device != null,
                    modifier = Modifier.fillMaxWidth().height(44.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White)
                ) {
                    if (tssVerifying) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Color.White)
                        Spacer(Modifier.width(8.dp))
                        Text("Consultando gs.apple.com (libtatsu TSS)...", fontWeight = FontWeight.Bold)
                    } else {
                        Icon(Icons.Default.VerifiedUser, null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("VALIDAR IPSW + OBTER TICKET SHSH2 (gs.apple.com)", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                    }
                }

                // Fase 2: Pre-Flight nativo em Recovery/DFU (libirecovery Android FD + libzip + ApNonce REAL de hardware)
                OutlinedButton(
                    onClick = { viewModel.runRecoveryFlashPreFlight(device) },
                    enabled = !selectedLabel.isNullOrBlank() && !flashPreFlightBusy && device?.isRecoveryOrDfu == true,
                    modifier = Modifier.fillMaxWidth().height(44.dp),
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, c.accentBlue)
                ) {
                    if (flashPreFlightBusy) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = c.accentBlue)
                        Spacer(Modifier.width(8.dp))
                        Text("Executando Pre-Flight libirecovery + libzip...", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    } else {
                        Icon(Icons.Default.SystemUpdate, null, tint = c.accentBlue, modifier = Modifier.size(17.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("FASE 2 PRE-FLIGHT RECOVERY (libirecovery + libzip + ApNonce Real)", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                }

                flashPreFlightJson?.let { raw ->
                    val ok = raw.contains("\"readyToFlash\":true")
                    Surface(
                        color = (if (ok) c.verifyGreen else c.warningAmber).copy(alpha = 0.12f),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (ok) c.verifyGreen else c.warningAmber),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = if (ok) "PRE-FLIGHT NATIVO APROVADO (libirecovery + libzip + ApNonce TSS)" else "PRE-FLIGHT RETORNOU ALERTA",
                                color = if (ok) c.verifyGreen else c.warningAmber,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                            Text(
                                text = raw,
                                color = c.textPrimary,
                                fontSize = 10.5.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }

                tssResult?.let { res ->
                    val ok = res.signedByApple
                    Surface(
                        color = (if (ok) c.verifyGreen else c.errorRed).copy(alpha = 0.12f),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (ok) c.verifyGreen else c.errorRed),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Icon(
                                    imageVector = if (ok) Icons.Default.CheckCircle else Icons.Default.Error,
                                    contentDescription = null,
                                    tint = if (ok) c.verifyGreen else c.errorRed,
                                    modifier = Modifier.size(18.dp)
                                )
                                Text(
                                    text = if (ok) "ASSINATURA APPLE CONFIRMADA (ApImg4Ticket válido)" else "FIRMWARE NÃO ASSINADO / INCOMPATÍVEL",
                                    color = if (ok) c.verifyGreen else c.errorRed,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.5.sp
                                )
                            }
                            if (res.iosVersion.isNotBlank()) {
                                Text(
                                    "iOS ${res.iosVersion} (${res.buildVersion}) • DeviceClass: ${res.deviceClass} • Modo: ${res.restoreBehavior} • Ticket: ${res.ticketBytes} bytes",
                                    color = c.textPrimary,
                                    fontSize = 11.5.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                            if (res.savedShshPath.isNotBlank()) {
                                Text("SHSH2 salvo em: ${res.savedShshPath}", color = c.textSecondary, fontSize = 10.5.sp, fontFamily = FontFamily.Monospace)
                            }
                            if (!res.error.isNullOrBlank()) {
                                Text(res.error, color = c.errorRed, fontSize = 11.5.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

// ============================================================================
// 2. ERP / API INTEGRATION VIEW (REST / Webhook configurável para ERP externo)
// ============================================================================

@Composable
fun ErpIntegrationView(
    device: AppleDeviceUiState?,
    devices: List<AppleDeviceUiState>,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current

    val erpConfig by viewModel.erpConfig.collectAsStateWithLifecycle()
    val automation by viewModel.automationConfig.collectAsStateWithLifecycle()
    val history by viewModel.erpSyncHistory.collectAsStateWithLifecycle()
    val busy by viewModel.erpBusy.collectAsStateWithLifecycle()
    val testResult by viewModel.erpTestResult.collectAsStateWithLifecycle()

    var showSecret by remember { mutableStateOf(false) }
    val previewJson = remember(device, erpConfig) { viewModel.buildErpPreviewJson(device) }
    val timeFmt = remember { SimpleDateFormat("HH:mm:ss", Locale.getDefault()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Card principal de configuração REST / Webhook
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, if (erpConfig.enabled) c.accentBlue else c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.CloudUpload, null, tint = c.accentBlue, modifier = Modifier.size(26.dp))
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text("Integração API / ERP (REST / Webhook)", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                            Text("Envie diagnóstico, bateria, IMEI, serial e ativação direto ao seu ERP", color = c.textSecondary, fontSize = 11.5.sp)
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(if (erpConfig.enabled) "ATIVO" else "DESLIGADO", color = if (erpConfig.enabled) c.verifyGreen else c.textSecondary, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                        Spacer(Modifier.width(6.dp))
                        Switch(
                            checked = erpConfig.enabled,
                            onCheckedChange = { enabled -> viewModel.updateErpConfig { it.copy(enabled = enabled) } }
                        )
                    }
                }

                // URL + Método HTTP
                OutlinedTextField(
                    value = erpConfig.endpointUrl,
                    onValueChange = { url -> viewModel.updateErpConfig { it.copy(endpointUrl = url) } },
                    label = { Text("URL do Endpoint / Webhook do ERP") },
                    placeholder = { Text("https://api.seuerp.com.br/v1/iphones/diagnostico") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Método HTTP:", color = c.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    listOf("POST", "PUT", "PATCH").forEach { method ->
                        FilterChip(
                            selected = erpConfig.httpMethod.equals(method, ignoreCase = true),
                            onClick = { viewModel.updateErpConfig { it.copy(httpMethod = method) } },
                            label = { Text(method, fontSize = 11.5.sp) }
                        )
                    }
                }

                // Tipo de autenticação
                Text("Autenticação:", color = c.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    ErpAuthType.entries.forEach { auth ->
                        FilterChip(
                            selected = erpConfig.authType == auth,
                            onClick = { viewModel.updateErpConfig { it.copy(authType = auth) } },
                            label = { Text(auth.name.replace("_", " "), fontSize = 10.5.sp) }
                        )
                    }
                }

                if (erpConfig.authType == ErpAuthType.API_KEY_HEADER) {
                    OutlinedTextField(
                        value = erpConfig.authHeaderName,
                        onValueChange = { v -> viewModel.updateErpConfig { it.copy(authHeaderName = v) } },
                        label = { Text("Nome do Header da API Key") },
                        placeholder = { Text("X-API-Key") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                if (erpConfig.authType != ErpAuthType.NONE) {
                    OutlinedTextField(
                        value = erpConfig.authSecret,
                        onValueChange = { v -> viewModel.updateErpConfig { it.copy(authSecret = v) } },
                        label = {
                            Text(
                                when (erpConfig.authType) {
                                    ErpAuthType.BEARER_TOKEN -> "Bearer Token (JWT / OAuth)"
                                    ErpAuthType.API_KEY_HEADER -> "Valor da API Key"
                                    ErpAuthType.BASIC -> "Credencial Basic (usuario:senha)"
                                    ErpAuthType.NONE -> ""
                                }
                            )
                        },
                        singleLine = true,
                        visualTransformation = if (showSecret) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            IconButton(onClick = { showSecret = !showSecret }) {
                                Icon(if (showSecret) Icons.Default.VisibilityOff else Icons.Default.Visibility, null)
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                // Bancada & Operador
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = erpConfig.workstationId,
                        onValueChange = { v -> viewModel.updateErpConfig { it.copy(workstationId = v) } },
                        label = { Text("ID da Bancada") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = erpConfig.operatorName,
                        onValueChange = { v -> viewModel.updateErpConfig { it.copy(operatorName = v) } },
                        label = { Text("Operador / Técnico") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedTextField(
                    value = erpConfig.customHeadersRaw,
                    onValueChange = { v -> viewModel.updateErpConfig { it.copy(customHeadersRaw = v) } },
                    label = { Text("Headers Extras (opcional, 1 por linha: Chave: Valor)") },
                    placeholder = { Text("X-Tenant-Id: loja-01\nX-Origin: bancada-tab-s9") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )

                // Gatilhos automáticos
                HorizontalDivider(color = c.border)
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Enviar automaticamente ao ler aparelho plugado", color = c.textPrimary, fontSize = 12.5.sp)
                    Switch(
                        checked = automation.autoSyncErpOnRead,
                        onCheckedChange = { checked -> viewModel.updateAutomationConfig { it.copy(autoSyncErpOnRead = checked) } }
                    )
                }
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Enviar automaticamente após ativação concluída", color = c.textPrimary, fontSize = 12.5.sp)
                    Switch(
                        checked = automation.autoSyncErpOnActivate,
                        onCheckedChange = { checked -> viewModel.updateAutomationConfig { it.copy(autoSyncErpOnActivate = checked) } }
                    )
                }

                // Barra de ações
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = { viewModel.testErpConnection() },
                        enabled = !busy,
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Testar API", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    Button(
                        onClick = { device?.let { viewModel.syncDeviceToErp(it.udid, "manual_sync") } },
                        enabled = !busy && device != null && device.udid.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.Send, null, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Enviar Atual", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    Button(
                        onClick = { viewModel.syncAllDevicesToErp() },
                        enabled = !busy && devices.any { it.udid.isNotBlank() },
                        colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.CloudUpload, null, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Enviar Hub (${devices.count { it.udid.isNotBlank() }})", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }

                testResult?.let { (ok, msg) ->
                    Surface(
                        color = (if (ok) c.verifyGreen else c.errorRed).copy(alpha = 0.12f),
                        shape = RoundedCornerShape(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(msg, color = if (ok) c.verifyGreen else c.errorRed, fontSize = 11.5.sp, modifier = Modifier.padding(8.dp))
                    }
                }
            }
        }

        // Card 2: Preview do JSON enviado ao ERP
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("PREVIEW DO PAYLOAD JSON (SCHEMA v1.0)", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    OutlinedButton(
                        onClick = {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cm.setPrimaryClip(ClipData.newPlainText("ERP JSON", previewJson))
                            viewModel.showBanner("JSON de exemplo copiado para a área de transferência.")
                        },
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) {
                        Icon(Icons.Default.ContentCopy, null, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(5.dp))
                        Text("Copiar JSON", fontSize = 11.sp)
                    }
                }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(Color(0xFF0F172A))
                        .padding(10.dp)
                ) {
                    Text(
                        text = previewJson,
                        color = Color(0xFF93C5FD),
                        fontSize = 10.5.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }

        // Card 3: Histórico de Envios ERP
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("HISTÓRICO DE SINCRONIZAÇÃO ERP (${history.size})", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                if (history.isEmpty()) {
                    Text("Nenhum envio realizado nesta sessão.", color = c.textSecondary, fontSize = 12.sp)
                } else {
                    history.take(15).forEach { rec ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(6.dp))
                                .background(c.surfaceSubtle)
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = if (rec.success) Icons.Default.CheckCircle else Icons.Default.Error,
                                contentDescription = null,
                                tint = if (rec.success) c.verifyGreen else c.errorRed,
                                modifier = Modifier.size(16.dp)
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "${rec.model} (${rec.serialNumber.ifBlank { rec.udid.take(8) }}) • ${rec.event}",
                                    color = c.textPrimary,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 12.sp
                                )
                                Text(
                                    text = "${timeFmt.format(Date(rec.timestampMs))} • HTTP ${rec.httpCode} • ${rec.latencyMs}ms • ${rec.responsePreview}",
                                    color = c.textSecondary,
                                    fontSize = 10.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
