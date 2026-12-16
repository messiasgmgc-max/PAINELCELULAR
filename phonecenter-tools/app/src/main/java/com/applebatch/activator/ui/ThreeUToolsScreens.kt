package com.applebatch.activator.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ClearAll
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.SettingsBackupRestore
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Usb
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.ConsoleLogEntry
import com.applebatch.activator.model.DetailedBatteryPayload
import com.applebatch.activator.model.DeviceDetailRow
import com.applebatch.activator.model.DeviceStatus
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.model.StorageDiagnostics
import com.applebatch.activator.model.VerificationReport
import com.applebatch.activator.model.VerificationStatus
import com.applebatch.activator.model.formatBytes
import com.applebatch.activator.model.formatStorageNominalGb
import com.applebatch.activator.ui.theme.LocalThreeUColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// ============================================================================
// 1. iDevice -> INFO (Layout clássico lado-a-lado do 3uTools)
// ============================================================================

@Composable
fun IDeviceInfoView(
    device: AppleDeviceUiState?,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current

    if (device == null) {
        ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() })
        return
    }

    val info = device.info
    val scroll = rememberScrollState()

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val isWide = maxWidth >= 680.dp

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(scroll)
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Cabeçalho do dispositivo estilo 3uTools (Nome + Status + Botões Verificação/Detalhes)
            Surface(
                color = c.cardBg,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, c.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = info?.deviceName?.takeIf { it.isNotBlank() } ?: device.displayModel,
                                color = c.textPrimary,
                                fontSize = 19.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            StatusPill3u(device.status)
                        }
                        Text(
                            text = "${device.displayModel}  •  iOS ${info?.iosVersion?.ifBlank { "—" } ?: "—"} (${info?.buildVersion?.ifBlank { "—" } ?: "—"})  •  USB Bus ${device.busNum}:${device.devAddr} (FD=${device.fileDescriptor})",
                            color = c.textSecondary,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { viewModel.selectIDeviceSection(IDeviceSideSection.VERIFICATION) },
                            colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                        ) {
                            Icon(Icons.Default.VerifiedUser, null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Verificação", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = { viewModel.refreshDevice(device.udid) },
                            enabled = device.udid.isNotBlank(),
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, c.accentBlue),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                        ) {
                            Icon(Icons.Default.Refresh, null, tint = c.accentBlue, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            // Banner dedicado quando o iPhone está em Modo Recovery (0x1281) ou DFU (0x1227)
            if (device.isRecoveryOrDfu) {
                val rec = device.recoveryInfo
                Surface(
                    color = c.warningAmber.copy(alpha = 0.14f),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, c.warningAmber),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(Icons.Default.SettingsBackupRestore, null, tint = c.warningAmber, modifier = Modifier.size(28.dp))
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = "iPhone em Modo ${rec?.mode ?: "Recovery / DFU"} (PID 0x${device.productId.toString(16).uppercase()})",
                                color = c.textPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp
                            )
                            Text(
                                text = "ECID: ${rec?.ecidHex?.ifBlank { "—" } ?: "—"}  •  CPID: ${rec?.cpid?.ifBlank { "—" } ?: "—"}  •  BDID: ${rec?.bdid?.ifBlank { "—" } ?: "—"}  •  SRTG: ${rec?.srtg?.ifBlank { "—" } ?: "—"}",
                                color = c.textSecondary,
                                fontSize = 11.5.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { viewModel.exitRecoveryMode(device.sessionKey) },
                                colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                                shape = RoundedCornerShape(8.dp)
                            ) {
                                Icon(Icons.Default.SettingsBackupRestore, null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(5.dp))
                                Text("Sair do Recovery", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                            OutlinedButton(
                                onClick = { viewModel.selectMainTab(MainNavTab.FLASH) },
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, c.accentBlue)
                            ) {
                                Icon(Icons.Default.SystemUpdate, null, tint = c.accentBlue, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(5.dp))
                                Text("Smart Flash", color = c.accentBlue, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }

            // Card de status de estoque Phone Center (verificação automática de IMEI + envio/atualização 1 clique)
            PhoneCenterDeviceStockCard(device = device, viewModel = viewModel)

            // Card dedicado para aparelhos Android conectados via USB (Samsung AT / ADB / Descriptors)
            if (device.isAndroid && device.androidInfo != null) {
                val a = device.androidInfo
                Surface(
                    color = c.cardBg,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, Color(0xFF10B981)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "DIAGNÓSTICO ANDROID USB (${a.readMethod})",
                                color = Color(0xFF10B981),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                            OutlinedButton(
                                onClick = { viewModel.refreshAndroidDevice(device.sessionKey) },
                                shape = RoundedCornerShape(8.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.Default.Refresh, null, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Reler Android", fontSize = 11.5.sp)
                            }
                        }
                        val androidRows = listOf(
                            "Marca" to a.brand.ifBlank { "Android" },
                            "Modelo" to a.marketingModel.ifBlank { a.modelCode.ifBlank { "—" } },
                            "Código do Modelo" to a.modelCode.ifBlank { "—" },
                            "Android / Build" to listOf(a.androidVersion.takeIf { it.isNotBlank() }?.let { "Android $it" }, a.buildVersion.takeIf { it.isNotBlank() }).filterNotNull().joinToString(" • ").ifBlank { "—" },
                            "IMEI" to a.imei.ifBlank { "Não lido (ative Depuração USB ou use Leitor de IMEI)" },
                            "Serial" to a.serialNumber.ifBlank { "—" },
                            "Armazenamento" to if (a.storageGb > 0) "${a.storageGb} GB" else "—",
                            "Bateria" to buildString {
                                append(if (a.batteryLevel >= 0) "${a.batteryLevel}%" else "—")
                                if (a.batteryHealth.isNotBlank()) append(" • ${a.batteryHealth}")
                                if (a.batteryCycles >= 0) append(" • ${a.batteryCycles} ciclos")
                                if (a.batteryVoltageMv > 0) append(" • ${a.batteryVoltageMv}mV")
                                if (a.batteryTempC > 0) append(" • ${"%.1f".format(a.batteryTempC)}°C")
                            }
                        )
                        androidRows.forEachIndexed { idx, (k, v) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(if (idx % 2 == 0) c.surfaceSubtle else Color.Transparent)
                                    .padding(horizontal = 8.dp, vertical = 6.dp)
                            ) {
                                Text(k, color = c.textSecondary, fontSize = 12.sp, modifier = Modifier.width(140.dp))
                                Text(v, color = c.textPrimary, fontSize = 12.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
                            }
                        }
                        if (a.note.isNotBlank()) {
                            Text(a.note, color = c.textSecondary, fontSize = 11.sp)
                        }
                    }
                }
                return@Column
            }

            // Banner estilo 3uTools quando o iPhone ainda aguarda "Confiar neste computador?"
            if (info != null && !info.paired) {
                Surface(
                    color = c.warningAmber.copy(alpha = 0.14f),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, c.warningAmber.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(Icons.Default.LockOpen, null, tint = c.warningAmber, modifier = Modifier.size(22.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Aguardando confiança (Trust) no iPhone",
                                color = c.textPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp
                            )
                            Text(
                                text = "Desbloqueie o iPhone, toque em \"Confiar\" na tela do aparelho e clique em Parear para liberar Bateria detalhada, Armazenamento, Apps, Arquivos e Syslog.",
                                color = c.textSecondary,
                                fontSize = 11.5.sp
                            )
                        }
                        Button(
                            onClick = { viewModel.pairDevice(device.udid) },
                            colors = ButtonDefaults.buttonColors(containerColor = c.warningAmber, contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                        ) {
                            Text("Confiar / Parear", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            if (isWide) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    IPhonePreviewColumn(
                        device = device,
                        viewModel = viewModel,
                        modifier = Modifier.width(240.dp)
                    )
                    SpecsTableCard(
                        device = device,
                        viewModel = viewModel,
                        context = context,
                        modifier = Modifier.weight(1f)
                    )
                }
            } else {
                IPhonePreviewColumn(device = device, viewModel = viewModel, modifier = Modifier.fillMaxWidth())
                SpecsTableCard(device = device, viewModel = viewModel, context = context, modifier = Modifier.fillMaxWidth())
            }

            // Barra de armazenamento multi-cor 3uTools
            if (info != null && info.storage.totalDiskBytes > 0) {
                StorageBreakdownCard(storage = info.storage)
            }
        }
    }
}

@Composable
private fun IPhonePreviewColumn(
    device: AppleDeviceUiState,
    viewModel: DashboardViewModel,
    modifier: Modifier
) {
    val c = LocalThreeUColors.current
    val info = device.info

    Surface(
        color = c.cardBg,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, c.border),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Preview 3D Interativo: Wallpaper real (sbservices), Tela de Olá, Dynamic Island/Notch
            // e giro 3D ao passar S Pen / Mouse / Toque revelando a traseira real do aparelho.
            InteractiveIPhonePreview3D(
                device = device,
                viewModel = viewModel
            )

            // Botão principal contextual: Ativar ou Parear
            if (device.canBatchActivate) {
                Button(
                    onClick = { viewModel.activateSingle(device.udid) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White)
                ) {
                    Icon(Icons.Default.Bolt, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Ativar iPhone", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            } else if (info?.paired == false && device.udid.isNotBlank()) {
                Button(
                    onClick = { viewModel.pairDevice(device.udid) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = c.warningAmber, contentColor = Color.White)
                ) {
                    Icon(Icons.Default.LockOpen, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Confiar / Parear", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }

            if (device.udid.isNotBlank()) {
                OutlinedButton(
                    onClick = { viewModel.skipSetupAssistant(device.udid) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, Color(0xFF0D9488)),
                    contentPadding = PaddingValues(vertical = 6.dp)
                ) {
                    Icon(Icons.Default.SkipNext, null, tint = Color(0xFF0D9488), modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(5.dp))
                    Text("Pular Setup Assistant", color = Color(0xFF0D9488), fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                }
            }

            // Botões rápidos de controle estilo 3uTools (Restart / Shutdown / Details)
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                QuickActionMiniButton(
                    label = "Reiniciar",
                    icon = Icons.Default.RestartAlt,
                    tint = c.accentBlue,
                    enabled = device.udid.isNotBlank(),
                    onClick = { viewModel.restartDevice(device.udid) },
                    modifier = Modifier.weight(1f)
                )
                QuickActionMiniButton(
                    label = "Desligar",
                    icon = Icons.Default.PowerSettingsNew,
                    tint = c.errorRed,
                    enabled = device.udid.isNotBlank(),
                    onClick = { viewModel.shutdownDevice(device.udid) },
                    modifier = Modifier.weight(1f)
                )
            }
            OutlinedButton(
                onClick = { viewModel.selectIDeviceSection(IDeviceSideSection.DETAILS) },
                enabled = device.udid.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, c.border),
                contentPadding = PaddingValues(vertical = 6.dp)
            ) {
                Icon(Icons.Default.Info, null, tint = c.accentBlue, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(5.dp))
                Text("View iDevice Details", color = c.textPrimary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun QuickActionMiniButton(
    label: String,
    icon: ImageVector,
    tint: Color,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier
) {
    val c = LocalThreeUColors.current
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, c.border),
        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)
    ) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(4.dp))
        Text(label, color = c.textPrimary, fontSize = 11.sp, maxLines = 1)
    }
}

@Composable
private fun SpecsTableCard(
    device: AppleDeviceUiState,
    viewModel: DashboardViewModel,
    context: Context,
    modifier: Modifier
) {
    val c = LocalThreeUColors.current
    val info = device.info
    val warranties by viewModel.appleWarranties.collectAsStateWithLifecycle()
    val warranty = warranties[device.udid.ifBlank { device.sessionKey }]
    var showManualWarrantyDialog by remember { mutableStateOf(false) }
    var manualWarrantyInput by remember { mutableStateOf(warranty?.shortMonthYear.orEmpty()) }

    fun copyField(label: String, value: String) {
        if (value.isBlank() || value == "—") return
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, value))
        viewModel.showBanner("$label copiado: $value")
    }

    if (showManualWarrantyDialog) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { showManualWarrantyDialog = false },
            title = { Text("Definir Garantia Apple (G.A. MM/AA)", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Informe o mês/ano de vencimento da garantia Apple (ex: 04/27). Será adicionado automaticamente (G.A. MM/AA) nas observações do aparelho.",
                        fontSize = 12.sp
                    )
                    OutlinedTextField(
                        value = manualWarrantyInput,
                        onValueChange = { manualWarrantyInput = it },
                        label = { Text("Vencimento (MM/AA)") },
                        placeholder = { Text("Ex: 04/27") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.setManualAppleWarranty(device, manualWarrantyInput)
                        showManualWarrantyDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White)
                ) {
                    Text("Salvar G.A.")
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (warranty != null) {
                        OutlinedButton(onClick = {
                            viewModel.clearAppleWarranty(device)
                            showManualWarrantyDialog = false
                        }) {
                            Text("Limpar", fontSize = 12.sp)
                        }
                    }
                    OutlinedButton(onClick = { showManualWarrantyDialog = false }) {
                        Text("Cancelar", fontSize = 12.sp)
                    }
                }
            }
        )
    }

    Surface(
        color = c.cardBg,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, c.border),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "INFORMAÇÕES DO DISPOSITIVO (TOQUE PARA COPIAR)",
                    color = c.accentBlue,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.6.sp
                )
                if (info != null && !device.isAndroid && !device.isSamsungDownloadMode) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedButton(
                            onClick = { viewModel.checkAppleWarranty(device, force = true) },
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, c.accentBlue.copy(alpha = 0.7f)),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                            modifier = Modifier.height(26.dp)
                        ) {
                            Text("Garantia API", color = c.accentBlue, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = {
                                val serial = info.serialNumber.trim()
                                if (serial.isNotBlank()) copyField("Serial (CheckCoverage)", serial)
                                runCatching {
                                    val i = android.content.Intent(
                                        android.content.Intent.ACTION_VIEW,
                                        android.net.Uri.parse("https://checkcoverage.apple.com/")
                                    )
                                    i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                                    context.startActivity(i)
                                }
                            },
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, c.border),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                            modifier = Modifier.height(26.dp)
                        ) {
                            Text("CheckCoverage", color = c.textSecondary, fontSize = 10.sp)
                        }
                        OutlinedButton(
                            onClick = {
                                manualWarrantyInput = warranty?.shortMonthYear.orEmpty()
                                showManualWarrantyDialog = true
                            },
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, c.verifyGreen.copy(alpha = 0.7f)),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                            modifier = Modifier.height(26.dp)
                        ) {
                            Text("G.A. MM/AA", color = c.verifyGreen, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            Spacer(Modifier.height(6.dp))

            val activated = info?.security?.activationState?.equals("Activated", true) == true ||
                info?.security?.activationState?.equals("WildcardActivated", true) == true
            val batHealth = info?.battery?.healthPercent ?: -1
            val batCycles = info?.battery?.cycleCount ?: -1
            val warrantyText = warranty?.displaySummary ?: "Não consultada (toque em Garantia API ou G.A. MM/AA)"
            val warrantyColor = when (warranty?.status) {
                com.applebatch.activator.erp.AppleWarrantyStatus.ACTIVE -> c.verifyGreen
                com.applebatch.activator.erp.AppleWarrantyStatus.LOADING -> c.accentBlue
                com.applebatch.activator.erp.AppleWarrantyStatus.ERROR,
                com.applebatch.activator.erp.AppleWarrantyStatus.NEEDS_API_KEY -> c.warningAmber
                else -> c.textSecondary
            }

            val rows = listOf(
                Triple("Product Type", info?.productType?.ifBlank { "—" } ?: "—", c.textPrimary),
                Triple("iOS Version", "${info?.iosVersion?.ifBlank { "—" } ?: "—"} (${info?.buildVersion?.ifBlank { "—" } ?: "—"})", c.textPrimary),
                Triple("Activated", if (activated) "Yes (${info?.security?.activationState})" else (info?.security?.activationState ?: "—"), if (activated) c.verifyGreen else c.warningAmber),
                Triple("Garantia Apple", warrantyText, warrantyColor),
                Triple("Jailbroken", if (info?.jailbroken == true) "Yes" else "No", if (info?.jailbroken == true) c.errorRed else c.verifyGreen),
                Triple("Serial Number", info?.serialNumber?.ifBlank { "—" } ?: "—", c.textPrimary),
                Triple("IMEI", info?.imei?.ifBlank { "—" } ?: "—", c.textPrimary),
                Triple("IMEI 2 / ICCID", listOfNotNull(info?.imei2?.takeIf { it.isNotBlank() }, info?.iccid?.takeIf { it.isNotBlank() }).joinToString(" • ").ifBlank { "—" }, c.textPrimary),
                Triple("ECID", info?.ecidHex?.ifBlank { "—" } ?: "—", c.textPrimary),
                Triple("Sales Model", "${info?.fullSalesModel?.ifBlank { "—" } ?: "—"} (${info?.modelOriginLabel ?: "—"})", c.textPrimary),
                Triple("Sales Region", info?.salesRegionLabel ?: "—", c.textPrimary),
                Triple("Hardware / CPU", "${info?.hardwareModel?.ifBlank { "—" } ?: "—"} • ${info?.cpuArchitecture?.ifBlank { "arm64" } ?: "arm64"}", c.textPrimary),
                Triple("Baseband", info?.basebandVersion?.ifBlank { "—" } ?: "—", c.textPrimary),
                Triple("Wi-Fi / BT MAC", "${info?.wifiAddress?.ifBlank { "—" } ?: "—"} / ${info?.bluetoothAddress?.ifBlank { "—" } ?: "—"}", c.textPrimary),
                Triple("iCloud (Find My)", info?.security?.icloudFmiStatus ?: "—", if (info?.security?.icloudFmiStatus?.startsWith("ON") == true) c.errorRed else c.verifyGreen),
                Triple("MDM Supervision", if (info?.security?.mdmSupervised == true) "SIM (${info.security.mdmOrganization.ifBlank { "Corporativo" }})" else "Não", if (info?.security?.mdmSupervised == true) c.lockedPurple else c.verifyGreen),
                Triple("UDID", device.udid.ifBlank { "—" }, c.textPrimary)
            )

            rows.forEachIndexed { idx, (label, value, valueColor) ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(4.dp))
                        .background(if (idx % 2 == 0) c.surfaceSubtle else Color.Transparent)
                        .clickable { copyField(label, value) }
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(label, color = c.textSecondary, fontSize = 12.sp, modifier = Modifier.width(136.dp))
                    Text(
                        text = value,
                        color = valueColor,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Icon(Icons.Default.ContentCopy, null, tint = c.textSecondary.copy(alpha = 0.45f), modifier = Modifier.size(13.dp))
                }
            }

            // Linha especial de Bateria com link "Detalhes" igualzinho ao 3uTools!
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(6.dp))
                    .background(c.accentBlue.copy(alpha = 0.08f))
                    .clickable { viewModel.selectIDeviceSection(IDeviceSideSection.BATTERY) }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Battery Life", color = c.textSecondary, fontSize = 12.sp, modifier = Modifier.width(136.dp))
                Text(
                    text = "${if (batHealth > 0) "$batHealth%" else "N/D"}  •  Charge Times: ${if (batCycles >= 0) "$batCycles times" else "N/D"}",
                    color = if (batHealth in 1..79) c.errorRed else c.verifyGreen,
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                Text("Detalhes ›", color = c.accentBlue, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun StorageBreakdownCard(storage: StorageDiagnostics) {
    val c = LocalThreeUColors.current
    val total = storage.totalDiskBytes.coerceAtLeast(1L).toFloat()
    val sysFrac = (storage.totalSystemCapacity.coerceAtLeast(0L) / total).coerceIn(0f, 1f)
    val appFrac = (storage.appUsageBytes.coerceAtLeast(0L) / total).coerceIn(0f, 1f - sysFrac)
    val mediaFrac = (storage.mediaUsageBytes.coerceAtLeast(0L) / total).coerceIn(0f, 1f - sysFrac - appFrac)
    val freeFrac = (storage.totalDataAvailable.coerceAtLeast(0L) / total).coerceIn(0f, 1f)
    val otherFrac = (1f - sysFrac - appFrac - mediaFrac - freeFrac).coerceAtLeast(0f)

    Surface(
        color = c.cardBg,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, c.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    text = "Armazenamento NAND (${formatStorageNominalGb(storage.totalDiskBytes)})",
                    color = c.textPrimary,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp
                )
                Text(
                    text = "Livre: ${formatBytes(storage.totalDataAvailable)} / Total: ${formatBytes(storage.totalDiskBytes)}",
                    color = c.textSecondary,
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace
                )
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(14.dp)
                    .clip(RoundedCornerShape(7.dp))
                    .background(c.border)
            ) {
                if (sysFrac > 0.005f) Box(Modifier.fillMaxHeight().weight(sysFrac).background(Color(0xFF64748B)))
                if (appFrac > 0.005f) Box(Modifier.fillMaxHeight().weight(appFrac).background(Color(0xFF0088FF)))
                if (mediaFrac > 0.005f) Box(Modifier.fillMaxHeight().weight(mediaFrac).background(Color(0xFFF59E0B)))
                if (otherFrac > 0.005f) Box(Modifier.fillMaxHeight().weight(otherFrac).background(Color(0xFF8B5CF6)))
                if (freeFrac > 0.005f) Box(Modifier.fillMaxHeight().weight(freeFrac).background(Color(0xFFE2E8F0)))
            }

            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                StorageLegendDot("Sistema", Color(0xFF64748B))
                StorageLegendDot("Apps (${formatBytes(storage.appUsageBytes)})", Color(0xFF0088FF))
                StorageLegendDot("Mídia (${formatBytes(storage.mediaUsageBytes)})", Color(0xFFF59E0B))
                StorageLegendDot("Livre", Color(0xFF94A3B8))
            }
        }
    }
}

@Composable
private fun StorageLegendDot(label: String, color: Color) {
    val c = LocalThreeUColors.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(4.dp))
        Text(label, color = c.textSecondary, fontSize = 11.sp)
    }
}

// ============================================================================
// 2. iDevice -> VERIFICATION REPORT (Relatório 0–100% clássico do 3uTools!)
// ============================================================================

@Composable
fun VerificationReportView(
    device: AppleDeviceUiState?,
    report: VerificationReport?,
    loading: Boolean,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current

    if (device == null || report == null) {
        ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() })
        return
    }

    val scoreColor = when {
        report.score >= 90 -> c.verifyGreen
        report.score >= 75 -> c.warningAmber
        else -> c.errorRed
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Surface(
                color = c.cardBg,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, scoreColor.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    // Círculo icônico do Score 3uTools
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(84.dp)
                            .clip(CircleShape)
                            .background(scoreColor.copy(alpha = 0.12f))
                            .border(4.dp, scoreColor, CircleShape)
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = "${report.score}",
                                color = scoreColor,
                                fontSize = 28.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text("PONTOS", color = scoreColor, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "Relatório de Verificação — ${report.modelName}",
                            color = c.textPrimary,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(report.summary, color = scoreColor, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "Auditoria baseada em dados locais reais via lockdownd + AppleSmartBattery / GasGauge.",
                            color = c.textSecondary,
                            fontSize = 11.sp
                        )
                    }

                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Button(
                            onClick = {
                                val text = viewModel.buildExportableReportText(device)
                                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, "Relatório 3uBatch — ${device.displayModel}")
                                    putExtra(Intent.EXTRA_TEXT, text)
                                }
                                context.startActivity(Intent.createChooser(sendIntent, "Exportar Relatório"))
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Icon(Icons.Default.Share, null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Exportar", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = {
                                viewModel.refreshDevice(device.udid)
                                viewModel.loadBatteryDetails(device.udid)
                            },
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, c.border)
                        ) {
                            if (loading) {
                                CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                            } else {
                                Icon(Icons.Default.Refresh, null, tint = c.accentBlue, modifier = Modifier.size(15.dp))
                            }
                            Spacer(Modifier.width(5.dp))
                            Text("Reavaliar", color = c.textPrimary, fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        // Cabeçalho da tabela estilo 3uTools
        item {
            Surface(
                color = c.accentBlue.copy(alpha = 0.10f),
                shape = RoundedCornerShape(topStart = 8.dp, topEnd = 8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                    Text("Item", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    Text("Referência / Fábrica", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.weight(1.2f))
                    Text("Leitura Atual", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.weight(1.4f))
                    Text("Resultado", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.width(120.dp))
                }
            }
        }

        items(report.items) { item ->
            val (badgeColor, icon) = when (item.status) {
                VerificationStatus.NORMAL -> c.verifyGreen to Icons.Default.CheckCircle
                VerificationStatus.ATTENTION -> c.warningAmber to Icons.Default.Warning
                VerificationStatus.WARNING -> c.errorRed to Icons.Default.Error
            }
            Surface(
                color = c.cardBg,
                border = BorderStroke(1.dp, c.border),
                shape = RoundedCornerShape(6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(item.category, color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    Text(item.referenceValue, color = c.textSecondary, fontSize = 11.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1.2f))
                    Text(item.currentValue, color = c.textPrimary, fontSize = 11.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1.4f))
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.width(120.dp)) {
                        Icon(icon, null, tint = badgeColor, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(5.dp))
                        Text(item.note, color = badgeColor, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                    }
                }
            }
        }
    }
}

// ============================================================================
// 3. iDevice -> BATTERY DETAILS (AppleSmartBattery IORegistry)
// ============================================================================

@Composable
fun BatteryDetailsView(
    device: AppleDeviceUiState?,
    battery: DetailedBatteryPayload?,
    loading: Boolean,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    if (device == null) {
        ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() })
        return
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("Detalhes da Bateria (AppleSmartBattery)", color = c.textPrimary, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                Text("Leitura direta via IORegistry + GasGauge do iPhone", color = c.textSecondary, fontSize = 12.sp)
            }
            Button(
                onClick = { viewModel.loadBatteryDetails(device.udid) },
                enabled = !loading && device.udid.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                shape = RoundedCornerShape(8.dp)
            ) {
                if (loading) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                else Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Atualizar Bateria", fontSize = 12.sp)
            }
        }

        if (battery?.error != null) {
            ErrorNoticeCard(
                title = "Não foi possível ler AppleSmartBattery",
                message = battery.error,
                actionLabel = "Parear / Confiar",
                onAction = { viewModel.pairDevice(device.udid) }
            )
            return@Column
        }

        val health = battery?.healthPercent?.takeIf { it > 0 } ?: device.info?.battery?.healthPercent ?: -1
        val cycles = battery?.cycleCount?.takeIf { it >= 0 } ?: device.info?.battery?.cycleCount ?: -1
        val healthColor = if (health in 1..79) c.errorRed else c.verifyGreen

        // Cards KPI de Bateria
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            BatteryKpiCard("Saúde da Bateria", if (health > 0) "$health%" else "—", healthColor, Modifier.weight(1f))
            BatteryKpiCard("Ciclos de Carga", if (cycles >= 0) "$cycles" else "—", c.accentBlue, Modifier.weight(1f))
            BatteryKpiCard("Capacidade Atual", if ((battery?.actualCapacityMah ?: -1) > 0) "${battery!!.actualCapacityMah} mAh" else "—", c.verifyGreen, Modifier.weight(1f))
            BatteryKpiCard("Capacidade Design", if ((battery?.designCapacityMah ?: -1) > 0) "${battery!!.designCapacityMah} mAh" else "—", c.textPrimary, Modifier.weight(1f))
        }

        if (health > 0) {
            Surface(color = c.cardBg, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, c.border)) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Vida Útil vs Capacidade de Fábrica ($health%)", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    LinearProgressIndicator(
                        progress = { (health / 100f).coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)),
                        color = healthColor,
                        trackColor = c.border
                    )
                }
            }
        }

        // Tabela técnica elétrica
        Surface(color = c.cardBg, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, c.border)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("TELEMETRIA ELÉTRICA EM TEMPO REAL", color = c.accentBlue, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                DetailPairRow("Serial da Bateria", battery?.batterySerial?.ifBlank { "—" } ?: "—")
                DetailPairRow("Nível de Carga", if ((battery?.currentPercent ?: -1) >= 0) "${battery!!.currentPercent}%" else "${device.info?.battery?.currentCapacity ?: -1}%")
                DetailPairRow("Tensão (Voltage)", if ((battery?.voltageMv ?: -1) > 0) "${battery!!.voltageMv} mV (${String.format("%.2f", battery.voltageMv / 1000.0)} V)" else "—")
                DetailPairRow("Corrente Instantânea", if (battery != null) "${battery.instantAmperageMa} mA" else "—")
                DetailPairRow("Temperatura", if ((battery?.temperatureC ?: -1.0) > 0) "${battery!!.temperatureC} °C" else "—")
                DetailPairRow("Carregando / Fonte Externa", "${if (battery?.isCharging == true) "Sim" else "Não"} / ${if (battery?.externalConnected == true) "Conectada" else "Desconectada"}")
                DetailPairRow("Carregador / Hub USB-C", if ((battery?.adapterWatts ?: -1) > 0) "${battery!!.adapterWatts}W (${battery.adapterVoltageMv} mV • ${battery.adapterCurrentMa} mA)" else "Padrão USB")
            }
        }
    }
}

@Composable
private fun BatteryKpiCard(title: String, value: String, color: Color, modifier: Modifier) {
    val c = LocalThreeUColors.current
    Surface(color = c.cardBg, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, c.border), modifier = modifier) {
        Column(Modifier.padding(12.dp)) {
            Text(title, color = c.textSecondary, fontSize = 11.sp, maxLines = 1)
            Spacer(Modifier.height(4.dp))
            Text(value, color = color, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
        }
    }
}

@Composable
private fun DetailPairRow(label: String, value: String) {
    val c = LocalThreeUColors.current
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, color = c.textSecondary, fontSize = 12.sp)
        Text(value, color = c.textPrimary, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Medium)
    }
    HorizontalDivider(color = c.border.copy(alpha = 0.5f))
}

// ============================================================================
// 4. iDevice -> DEVICE DETAILS (Dump Completo lockdownd)
// ============================================================================

@Composable
fun DeviceDetailsView(
    device: AppleDeviceUiState?,
    details: List<DeviceDetailRow>,
    loading: Boolean,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current
    var query by remember { mutableStateOf("") }

    if (device == null) {
        ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() })
        return
    }

    val filtered = remember(details, query) {
        if (query.isBlank()) details
        else details.filter {
            it.key.contains(query, ignoreCase = true) || it.value.contains(query, ignoreCase = true)
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Filtrar propriedades lockdownd (${details.size} chaves)...", fontSize = 12.sp) },
                leadingIcon = { Icon(Icons.Default.Search, null, modifier = Modifier.size(18.dp)) },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Button(
                onClick = { viewModel.loadFullDeviceDetails(device.udid) },
                enabled = !loading,
                colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White)
            ) {
                if (loading) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                else Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Recarregar", fontSize = 12.sp)
            }
        }

        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            LazyColumn(contentPadding = PaddingValues(8.dp)) {
                items(filtered, key = { it.key }) { row ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                cm.setPrimaryClip(ClipData.newPlainText(row.key, row.value))
                                viewModel.showBanner("${row.key} copiado")
                            }
                            .padding(horizontal = 8.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(row.key, color = c.accentBlue, fontSize = 12.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
                        Spacer(Modifier.width(10.dp))
                        Text(row.value, color = c.textPrimary, fontSize = 12.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1.4f))
                    }
                    HorizontalDivider(color = c.border.copy(alpha = 0.4f))
                }
            }
        }
    }
}

// ============================================================================
// 5. iDevice -> REALTIME LOG (Syslog iOS + usbmuxd / lockdownd / albert.apple.com)
// ============================================================================

@Composable
fun RealtimeLogView(
    logs: List<ConsoleLogEntry>,
    syslogRunning: Boolean,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    var filterTag by remember { mutableStateOf("ALL") }
    val listState = rememberLazyListState()
    val fmt = remember { SimpleDateFormat("HH:mm:ss.SSS", Locale.US) }

    val filtered = remember(logs, filterTag) {
        when (filterTag) {
            "ALL" -> logs
            "SYSLOG" -> logs.filter { it.tag == "iOS-Syslog" }
            "ACTIVATION" -> logs.filter { it.tag in setOf("activation", "albert.apple.com", "Batch") }
            "USB" -> logs.filter { it.tag in setOf("usbmuxd", "UsbHost", "UsbPerm", "lockdownd") }
            else -> logs
        }
    }

    LaunchedEffect(filtered.size) {
        if (filtered.isNotEmpty()) {
            listState.animateScrollToItem(filtered.lastIndex)
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = filterTag == "ALL", onClick = { filterTag = "ALL" }, label = { Text("Todos", fontSize = 11.sp) })
                FilterChip(selected = filterTag == "SYSLOG", onClick = { filterTag = "SYSLOG" }, label = { Text("iOS Syslog", fontSize = 11.sp) })
                FilterChip(selected = filterTag == "ACTIVATION", onClick = { filterTag = "ACTIVATION" }, label = { Text("Ativação Apple", fontSize = 11.sp) })
                FilterChip(selected = filterTag == "USB", onClick = { filterTag = "USB" }, label = { Text("USB / lockdownd", fontSize = 11.sp) })
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { viewModel.toggleSyslog() },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (syslogRunning) c.errorRed else c.verifyGreen,
                        contentColor = Color.White
                    ),
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Icon(if (syslogRunning) Icons.Default.Stop else Icons.Default.PlayArrow, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(if (syslogRunning) "Parar Syslog iOS" else "Capturar Syslog iOS", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                IconButton(onClick = { viewModel.clearLogs() }) {
                    Icon(Icons.Default.ClearAll, contentDescription = "Limpar logs", tint = c.textSecondary)
                }
            }
        }

        Surface(
            color = c.consoleBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            LazyColumn(
                state = listState,
                contentPadding = PaddingValues(10.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                items(filtered, key = { it.id }) { entry ->
                    val lineColor = when (entry.level) {
                        NativeLogLevel.ERROR -> Color(0xFFF87171)
                        NativeLogLevel.WARN -> Color(0xFFFBBF24)
                        NativeLogLevel.SUCCESS -> Color(0xFF4ADE80)
                        NativeLogLevel.INFO -> Color(0xFF38BDF8)
                        NativeLogLevel.DEBUG -> c.consoleText
                    }
                    Text(
                        text = "${fmt.format(Date(entry.timestampMs))} [${entry.level.tagLabel}][${entry.tag}] ${entry.message}",
                        color = lineColor,
                        fontSize = 11.sp,
                        lineHeight = 15.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }
    }
}

// ============================================================================
// Componentes Compartilhados 3uTools
// ============================================================================

@Composable
fun StatusPill3u(status: DeviceStatus) {
    val c = LocalThreeUColors.current
    val color = when (status) {
        DeviceStatus.ACTIVATED -> c.verifyGreen
        DeviceStatus.ACTIVATING, DeviceStatus.READING_INFO -> c.accentBlue
        DeviceStatus.READY_UNACTIVATED, DeviceStatus.CONNECTED, DeviceStatus.PENDING_PERMISSION -> c.warningAmber
        DeviceStatus.LOCKED_ICLOUD_OR_MDM -> c.lockedPurple
        DeviceStatus.ANDROID_USB -> Color(0xFF10B981)
        DeviceStatus.SAMSUNG_ODIN -> Color(0xFF0EA5E9)
        DeviceStatus.RECOVERY_OR_DFU, DeviceStatus.ERROR -> c.errorRed
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .background(color.copy(alpha = 0.14f), RoundedCornerShape(50))
            .border(1.dp, color.copy(alpha = 0.55f), RoundedCornerShape(50))
            .padding(horizontal = 9.dp, vertical = 3.dp)
    ) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(5.dp))
        Text(status.label, color = color, fontSize = 10.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
fun ConnectIPhoneWelcomeCard(onRescan: () -> Unit) {
    val c = LocalThreeUColors.current
    Box(modifier = Modifier.fillMaxSize().padding(20.dp), contentAlignment = Alignment.Center) {
        Card(
            colors = CardDefaults.cardColors(containerColor = c.cardBg),
            border = BorderStroke(1.dp, c.border),
            shape = RoundedCornerShape(14.dp)
        ) {
            Column(
                modifier = Modifier.padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(72.dp)
                        .clip(CircleShape)
                        .background(c.accentBlue.copy(alpha = 0.12f))
                ) {
                    Icon(Icons.Default.Usb, null, tint = c.accentBlue, modifier = Modifier.size(38.dp))
                }
                Text(
                    text = "Conecte iPhones ou aparelhos Android no Hub USB-C",
                    color = c.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "Suporta Apple (iPhone/iPad em Normal, Recovery e DFU) e Android (Samsung AT sem depuração, Xiaomi, Motorola, Realme via ADB/USB).",
                    color = c.textSecondary,
                    fontSize = 13.sp
                )
                Spacer(Modifier.height(6.dp))
                Button(
                    onClick = onRescan,
                    colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Varrer Barramento USB-C", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
fun ErrorNoticeCard(
    title: String,
    message: String,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null
) {
    val c = LocalThreeUColors.current
    Surface(
        color = c.errorRed.copy(alpha = 0.08f),
        border = BorderStroke(1.dp, c.errorRed.copy(alpha = 0.45f)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(Icons.Default.Warning, null, tint = c.errorRed, modifier = Modifier.size(22.dp))
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(title, color = c.errorRed, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Text(message, color = c.textPrimary, fontSize = 12.sp)
                }
            }
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.width(10.dp))
                Button(
                    onClick = onAction,
                    colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White)
                ) {
                    Text(actionLabel, fontSize = 12.sp)
                }
            }
        }
    }
}
