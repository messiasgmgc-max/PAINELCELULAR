package com.applebatch.activator.ui

import android.content.Intent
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.NoEncryption
import androidx.compose.material.icons.filled.PhoneIphone
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.SettingsBackupRestore
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.AlertDialog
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
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.model.AfcDirectoryPayload
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.BatchActivationProgress
import com.applebatch.activator.model.DeviceStatus
import com.applebatch.activator.model.InstalledAppInfo
import com.applebatch.activator.model.formatBytes
import com.applebatch.activator.ui.theme.LocalThreeUColors

// ============================================================================
// 1. BATCH HUB VIEW (Ativação em Lote Multi-iPhone via Hub USB-C Energizado)
// ============================================================================

@Composable
fun BatchHubView(
    devices: List<AppleDeviceUiState>,
    batchProgress: BatchActivationProgress,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val automation by viewModel.automationConfig.collectAsStateWithLifecycle()
    val activatableCount = remember(devices) { devices.count { it.canBatchActivate } }
    val activatedCount = remember(devices) { devices.count { it.status == DeviceStatus.ACTIVATED } }
    val lockedOrErr = remember(devices) {
        devices.count { it.status == DeviceStatus.LOCKED_ICLOUD_OR_MDM || it.status == DeviceStatus.ERROR }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // KPIs do Hub
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                BatchKpi("PLUGADOS NO HUB", devices.size.toString(), c.accentBlue, Modifier.weight(1f))
                BatchKpi("PRONTOS P/ ATIVAR", activatableCount.toString(), c.warningAmber, Modifier.weight(1f))
                BatchKpi("ATIVADOS", activatedCount.toString(), c.verifyGreen, Modifier.weight(1f))
                BatchKpi("BLOQ. / ERRO", lockedOrErr.toString(), c.errorRed, Modifier.weight(1f))
            }
        }

        // Painel de Automação 3uTools (Auto-Pareamento, Auto-Ativação ao plugar, Pular Setup)
        item {
            Surface(
                color = c.cardBg,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, if (automation.autoActivateOnAttach) c.verifyGreen else c.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = "AUTOMAÇÃO DE BANCADA (ESTILO 3uTools)",
                            color = c.accentBlue,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.5.sp
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("pt-BR", "en-US", "es-ES").forEach { lang ->
                                FilterChip(
                                    selected = automation.setupLanguage == lang,
                                    onClick = { viewModel.updateAutomationConfig { it.copy(setupLanguage = lang) } },
                                    label = { Text(lang, fontSize = 10.5.sp) }
                                )
                            }
                        }
                    }

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        AutomationToggleRow(
                            title = "Pareamento / Confiança Automática",
                            subtitle = "Tenta parear automaticamente ao plugar",
                            checked = automation.autoPairOnAttach,
                            onCheckedChange = { v -> viewModel.updateAutomationConfig { it.copy(autoPairOnAttach = v) } },
                            modifier = Modifier.weight(1f)
                        )
                        AutomationToggleRow(
                            title = "Ativar Automaticamente ao Plugar",
                            subtitle = "Ativa qualquer iPhone Unactivated plugado",
                            checked = automation.autoActivateOnAttach,
                            onCheckedChange = { v -> viewModel.updateAutomationConfig { it.copy(autoActivateOnAttach = v) } },
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        AutomationToggleRow(
                            title = "Pular Setup Assistant após Ativar",
                            subtitle = "Configura PurpleBuddy / Setup após ativação",
                            checked = automation.skipSetupOnActivate,
                            onCheckedChange = { v -> viewModel.updateAutomationConfig { it.copy(skipSetupOnActivate = v) } },
                            modifier = Modifier.weight(1f)
                        )
                        AutomationToggleRow(
                            title = "Reiniciar após Pular Setup",
                            subtitle = "Aplica restart via diagnostics_relay",
                            checked = automation.restartAfterSkipSetup,
                            onCheckedChange = { v -> viewModel.updateAutomationConfig { it.copy(restartAfterSkipSetup = v) } },
                            modifier = Modifier.weight(1f)
                        )
                    }

                    // Parâmetro de Consulta Automática de Garantia Apple -> adiciona (G.A. MM/AA) nas observações
                    AutomationToggleRow(
                        title = "Consultar Garantia Apple Automaticamente",
                        subtitle = "Quando ativa, adiciona (G.A. MM/AA) automaticamente nas observações do aparelho",
                        checked = automation.autoCheckAppleWarranty,
                        onCheckedChange = { v -> viewModel.updateAutomationConfig { it.copy(autoCheckAppleWarranty = v) } },
                        modifier = Modifier.fillMaxWidth()
                    )

                    if (automation.autoCheckAppleWarranty) {
                        val curProvider = com.applebatch.activator.erp.AppleWarrantyProvider.fromId(automation.warrantyProvider)
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(c.surfaceSubtle)
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("Provedor:", color = c.textSecondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                com.applebatch.activator.erp.AppleWarrantyProvider.entries.forEach { prov ->
                                    FilterChip(
                                        selected = curProvider == prov,
                                        onClick = { viewModel.updateAutomationConfig { it.copy(warrantyProvider = prov.id) } },
                                        label = { Text(prov.label, fontSize = 10.5.sp) }
                                    )
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                androidx.compose.material3.OutlinedTextField(
                                    value = automation.warrantyApiKey,
                                    onValueChange = { v -> viewModel.updateAutomationConfig { it.copy(warrantyApiKey = v) } },
                                    label = { Text("API Key (${curProvider.label})", fontSize = 11.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                                if (curProvider != com.applebatch.activator.erp.AppleWarrantyProvider.CUSTOM_URL) {
                                    androidx.compose.material3.OutlinedTextField(
                                        value = automation.warrantyServiceId,
                                        onValueChange = { v -> viewModel.updateAutomationConfig { it.copy(warrantyServiceId = v) } },
                                        label = { Text("Service ID", fontSize = 11.sp) },
                                        singleLine = true,
                                        modifier = Modifier.width(108.dp)
                                    )
                                }
                            }
                            if (curProvider == com.applebatch.activator.erp.AppleWarrantyProvider.CUSTOM_URL) {
                                androidx.compose.material3.OutlinedTextField(
                                    value = automation.warrantyCustomUrl,
                                    onValueChange = { v -> viewModel.updateAutomationConfig { it.copy(warrantyCustomUrl = v) } },
                                    label = { Text("URL com {imei} ou {serial}", fontSize = 11.sp) },
                                    placeholder = { Text("https://app.phonecenter.tech/api/warranty?imei={imei}", fontSize = 11.sp) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                }
            }
        }

        // Botão mestre ATIVAR TODOS EM LOTE
        item {
            Surface(
                color = c.cardBg,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, if (batchProgress.isRunning) c.accentBlue else c.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Button(
                            onClick = { viewModel.activateAllBatch() },
                            enabled = !batchProgress.isRunning && activatableCount > 0,
                            modifier = Modifier.weight(1f).height(48.dp),
                            shape = RoundedCornerShape(8.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White)
                        ) {
                            if (batchProgress.isRunning) {
                                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Color.White)
                                Spacer(Modifier.width(10.dp))
                                Text(
                                    "ATIVANDO LOTE (${batchProgress.completedCount}/${batchProgress.totalTargets})...",
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 14.sp
                                )
                            } else {
                                Icon(Icons.Default.Bolt, null, modifier = Modifier.size(20.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    "ATIVAR TODOS EM LOTE ($activatableCount)" +
                                        if (automation.skipSetupOnActivate) " + PULAR SETUP" else "",
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 14.sp
                                )
                            }
                        }

                        if (batchProgress.isRunning) {
                            OutlinedButton(
                                onClick = { viewModel.cancelBatch() },
                                modifier = Modifier.height(48.dp),
                                border = BorderStroke(1.dp, c.errorRed),
                                shape = RoundedCornerShape(8.dp)
                            ) {
                                Icon(Icons.Default.Cancel, null, tint = c.errorRed)
                                Spacer(Modifier.width(6.dp))
                                Text("Cancelar", color = c.errorRed, fontWeight = FontWeight.Bold)
                            }
                        }
                    }

                    if (batchProgress.isRunning && batchProgress.totalTargets > 0) {
                        LinearProgressIndicator(
                            progress = { batchProgress.completedCount.toFloat() / batchProgress.totalTargets.toFloat() },
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                            color = c.accentBlue,
                            trackColor = c.border
                        )
                    }
                }
            }
        }

        // Lista multi-dispositivo do Hub
        if (devices.isEmpty()) {
            item { ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() }) }
        } else {
            items(devices, key = { it.sessionKey }) { dev ->
                val info = dev.info
                Card(
                    colors = CardDefaults.cardColors(containerColor = c.cardBg),
                    border = BorderStroke(1.dp, if (dev.isRecoveryOrDfu) c.warningAmber else c.border),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.PhoneIphone, null, tint = if (dev.isRecoveryOrDfu) c.warningAmber else c.accentBlue, modifier = Modifier.size(28.dp))
                            Spacer(Modifier.width(10.dp))
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(dev.displayModel, color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    StatusPill3u(dev.status)
                                }
                                Text(
                                    text = if (dev.isRecoveryOrDfu) {
                                        "ECID: ${dev.recoveryInfo?.ecidHex.orEmpty()} • CPID: ${dev.recoveryInfo?.cpid.orEmpty()} • BDID: ${dev.recoveryInfo?.bdid.orEmpty()}"
                                    } else {
                                        "iOS ${info?.iosVersion?.ifBlank { "—" } ?: "—"} • SN: ${info?.serialNumber?.ifBlank { "—" } ?: "—"} • IMEI: ${info?.imei?.ifBlank { "—" } ?: "—"} • Bat: ${if ((info?.battery?.healthPercent ?: -1) > 0) "${info!!.battery.healthPercent}% (${info.battery.cycleCount}c)" else "—"}"
                                    },
                                    color = c.textSecondary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "BUS ${dev.busNum}:${dev.devAddr} • FD=${dev.fileDescriptor} • ${dev.statusDetail}",
                                    color = c.textSecondary,
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            PhoneCenterBatchActionButton(device = dev, viewModel = viewModel)
                            OutlinedButton(
                                onClick = {
                                    viewModel.selectDevice(dev.sessionKey)
                                    viewModel.selectIDeviceSection(IDeviceSideSection.INFO)
                                },
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, c.accentBlue),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Text("Abrir 3u", color = c.accentBlue, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                            if (dev.isRecoveryOrDfu) {
                                Button(
                                    onClick = { viewModel.exitRecoveryMode(dev.sessionKey) },
                                    shape = RoundedCornerShape(8.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = c.warningAmber, contentColor = Color.White),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                ) {
                                    Text("Sair Recovery", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            } else if (dev.canBatchActivate) {
                                Button(
                                    onClick = { viewModel.activateSingle(dev.udid) },
                                    enabled = !batchProgress.isRunning,
                                    shape = RoundedCornerShape(8.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                ) {
                                    Text("Ativar", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AutomationToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalThreeUColors.current
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(c.surfaceSubtle)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(title, color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, color = c.textSecondary, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

@Composable
private fun BatchKpi(label: String, value: String, color: Color, modifier: Modifier) {
    val c = LocalThreeUColors.current
    Surface(color = c.cardBg, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, c.border), modifier = modifier) {
        Column(Modifier.padding(12.dp)) {
            Text(label, color = c.textSecondary, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            Text(value, color = color, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
        }
    }
}

// ============================================================================
// 2. APPS MANAGER VIEW (installation_proxy real)
// ============================================================================

@Composable
fun AppsManagerView(
    device: AppleDeviceUiState?,
    apps: List<InstalledAppInfo>,
    appsError: String?,
    loading: Boolean,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    var query by remember { mutableStateOf("") }
    var filterType by remember { mutableStateOf("User") }
    var appToUninstall by remember { mutableStateOf<InstalledAppInfo?>(null) }

    if (device == null) {
        ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() })
        return
    }

    val filtered = remember(apps, query, filterType) {
        apps.filter { app ->
            val typeOk = filterType == "All" || app.appType.equals(filterType, ignoreCase = true)
            val queryOk = query.isBlank() ||
                app.name.contains(query, ignoreCase = true) ||
                app.bundleId.contains(query, ignoreCase = true)
            typeOk && queryOk
        }
    }

    appToUninstall?.let { target ->
        AlertDialog(
            onDismissRequest = { appToUninstall = null },
            title = { Text("Desinstalar Aplicativo") },
            text = { Text("Deseja remover \"${target.name}\" (${target.bundleId}) do ${device.displayModel}?") },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.uninstallApp(target.bundleId)
                        appToUninstall = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = c.errorRed, contentColor = Color.White)
                ) { Text("Desinstalar") }
            },
            dismissButton = { TextButton(onClick = { appToUninstall = null }) { Text("Cancelar") } }
        )
    }

    Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Buscar app ou Bundle ID...", fontSize = 12.sp) },
                leadingIcon = { Icon(Icons.Default.Search, null, modifier = Modifier.size(18.dp)) },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            FilterChip(selected = filterType == "User", onClick = { filterType = "User" }, label = { Text("Usuário", fontSize = 11.sp) })
            FilterChip(selected = filterType == "System", onClick = { filterType = "System" }, label = { Text("Sistema", fontSize = 11.sp) })
            FilterChip(selected = filterType == "All", onClick = { filterType = "All" }, label = { Text("Todos (${apps.size})", fontSize = 11.sp) })
            Button(
                onClick = { viewModel.loadInstalledApps(device.udid) },
                enabled = !loading,
                colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White)
            ) {
                if (loading) CircularProgressIndicator(Modifier.size(15.dp), strokeWidth = 2.dp, color = Color.White)
                else Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(5.dp))
                Text("Atualizar", fontSize = 12.sp)
            }
        }

        if (appsError != null) {
            ErrorNoticeCard(
                title = "Erro no installation_proxy",
                message = appsError,
                actionLabel = "Confiar / Parear",
                onAction = { viewModel.pairDevice(device.udid) }
            )
            return@Column
        }

        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            LazyColumn(contentPadding = PaddingValues(8.dp)) {
                items(filtered, key = { it.bundleId }) { app ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(36.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(c.accentBlue.copy(alpha = 0.12f))
                        ) {
                            Icon(Icons.Default.Apps, null, tint = c.accentBlue, modifier = Modifier.size(20.dp))
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(app.name, color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${app.bundleId} • v${app.version.ifBlank { "?" }}", color = c.textSecondary, fontSize = 11.sp, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Column(horizontalAlignment = Alignment.End, modifier = Modifier.padding(horizontal = 10.dp)) {
                            Text(formatBytes(app.totalBytes), color = c.textPrimary, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold)
                            Text(app.appType, color = c.textSecondary, fontSize = 10.sp)
                        }
                        if (app.appType.equals("User", ignoreCase = true)) {
                            IconButton(onClick = { appToUninstall = app }) {
                                Icon(Icons.Default.Delete, contentDescription = "Desinstalar", tint = c.errorRed, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                    HorizontalDivider(color = c.border.copy(alpha = 0.4f))
                }
            }
        }
    }
}

// ============================================================================
// 3. FILES EXPLORER VIEW (com.apple.afc real)
// ============================================================================

@Composable
fun FilesExplorerView(
    device: AppleDeviceUiState?,
    dir: AfcDirectoryPayload,
    loading: Boolean,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    if (device == null) {
        ConnectIPhoneWelcomeCard(onRescan = { viewModel.rescanUsbHub() })
        return
    }

    Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        // Barra de atalhos 3uTools (Raiz / DCIM / Downloads / Recordings)
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = { viewModel.navigateAfcUp() },
                enabled = dir.path != "/",
                shape = RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
            ) {
                Icon(Icons.Default.ArrowUpward, null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text("Subir", fontSize = 12.sp)
            }

            listOf("/", "/DCIM", "/Downloads", "/Recordings", "/PhotoData").forEach { quick ->
                FilterChip(
                    selected = dir.path == quick,
                    onClick = { viewModel.browseAfcDirectory(device.udid, quick) },
                    label = { Text(if (quick == "/") "Raiz" else quick.removePrefix("/"), fontSize = 11.sp) }
                )
            }

            Spacer(Modifier.weight(1f))

            Button(
                onClick = { viewModel.browseAfcDirectory(device.udid, dir.path) },
                enabled = !loading,
                colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White)
            ) {
                if (loading) CircularProgressIndicator(Modifier.size(15.dp), strokeWidth = 2.dp, color = Color.White)
                else Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
            }
        }

        Text(
            text = "Caminho AFC: ${dir.path}  (${dir.entries.size} itens)",
            color = c.textSecondary,
            fontSize = 12.sp,
            fontFamily = FontFamily.Monospace
        )

        if (dir.error != null) {
            ErrorNoticeCard(
                title = "Erro ao acessar AFC",
                message = dir.error,
                actionLabel = "Confiar / Parear",
                onAction = { viewModel.pairDevice(device.udid) }
            )
            return@Column
        }

        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            LazyColumn(contentPadding = PaddingValues(8.dp)) {
                items(dir.entries, key = { it.path }) { entry ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = entry.isDirectory) {
                                viewModel.browseAfcDirectory(device.udid, entry.path)
                            }
                            .padding(horizontal = 10.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (entry.isDirectory) Icons.Default.Folder else Icons.Default.Description,
                            contentDescription = null,
                            tint = if (entry.isDirectory) Color(0xFFF59E0B) else c.accentBlue,
                            modifier = Modifier.size(22.dp)
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = entry.name,
                            color = c.textPrimary,
                            fontWeight = if (entry.isDirectory) FontWeight.Bold else FontWeight.Normal,
                            fontSize = 13.sp,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = if (entry.isDirectory) "Pasta" else formatBytes(entry.sizeBytes),
                            color = c.textSecondary,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                    HorizontalDivider(color = c.border.copy(alpha = 0.4f))
                }
            }
        }
    }
}

// ============================================================================
// 4. TOOLBOX VIEW (Grade colorida icônica do 3uTools!)
// ============================================================================

private data class ToolboxActionTile(
    val title: String,
    val subtitle: String,
    val icon: ImageVector,
    val accent: Color,
    val requiresConfirm: String? = null,
    val onExecute: () -> Unit
)

@Composable
fun ToolboxGridView(
    device: AppleDeviceUiState?,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current
    var pendingConfirm by remember { mutableStateOf<ToolboxActionTile?>(null) }

    pendingConfirm?.let { tile ->
        AlertDialog(
            onDismissRequest = { pendingConfirm = null },
            title = { Text(tile.title) },
            text = { Text(tile.requiresConfirm ?: "Confirmar execução?") },
            confirmButton = {
                Button(
                    onClick = {
                        tile.onExecute()
                        pendingConfirm = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = tile.accent, contentColor = Color.White)
                ) { Text("Confirmar") }
            },
            dismissButton = { TextButton(onClick = { pendingConfirm = null }) { Text("Cancelar") } }
        )
    }

    val udid = device?.udid.orEmpty()
    val tiles = listOf(
        ToolboxActionTile(
            title = "Ativar iDevice",
            subtitle = "Fluxo oficial albert.apple.com",
            icon = Icons.Default.Bolt,
            accent = c.verifyGreen
        ) { if (udid.isNotBlank()) viewModel.activateSingle(udid) else viewModel.showBanner("Conecte um iPhone primeiro.") },

        ToolboxActionTile(
            title = "Pular Setup Assistant",
            subtitle = "Configura PurpleBuddy + idioma",
            icon = Icons.Default.SkipNext,
            accent = Color(0xFF0D9488)
        ) { if (udid.isNotBlank()) viewModel.skipSetupAssistant(udid) else viewModel.showBanner("Conecte um iPhone em modo normal primeiro.") },

        ToolboxActionTile(
            title = "Ativação em Lote",
            subtitle = "Todos os iPhones no Hub USB-C",
            icon = Icons.Default.PhoneIphone,
            accent = c.accentBlue
        ) { viewModel.selectMainTab(MainNavTab.BATCH_HUB) },

        ToolboxActionTile(
            title = "Smart Flash (IPSW)",
            subtitle = "Catálogo, SHSH2 TSS e Recovery",
            icon = Icons.Default.SystemUpdate,
            accent = Color(0xFF2563EB)
        ) { viewModel.selectMainTab(MainNavTab.FLASH) },

        ToolboxActionTile(
            title = "Verification Report",
            subtitle = "Score 0–100 de integridade",
            icon = Icons.Default.VerifiedUser,
            accent = Color(0xFF10B981)
        ) { viewModel.selectIDeviceSection(IDeviceSideSection.VERIFICATION) },

        ToolboxActionTile(
            title = "Detalhes de Bateria",
            subtitle = "Ciclos, mAh real, mV, °C, Serial",
            icon = Icons.Default.BatteryChargingFull,
            accent = Color(0xFF22C55E)
        ) { viewModel.selectIDeviceSection(IDeviceSideSection.BATTERY) },

        ToolboxActionTile(
            title = "Confiar / Parear",
            subtitle = "Envia prompt lockdownd_pair",
            icon = Icons.Default.LockOpen,
            accent = Color(0xFF0284C7)
        ) { if (udid.isNotBlank()) viewModel.pairDevice(udid) else viewModel.showBanner("Conecte um iPhone primeiro.") },

        ToolboxActionTile(
            title = "Realtime Syslog",
            subtitle = "Console ao vivo do iOS",
            icon = Icons.Default.Terminal,
            accent = Color(0xFF6366F1)
        ) {
            viewModel.selectIDeviceSection(IDeviceSideSection.REALTIME_LOG)
            if (udid.isNotBlank()) viewModel.toggleSyslog()
        },

        ToolboxActionTile(
            title = "Reiniciar iDevice",
            subtitle = "diagnostics_relay_restart",
            icon = Icons.Default.RestartAlt,
            accent = Color(0xFF0EA5E9),
            requiresConfirm = "Deseja reiniciar o dispositivo conectado agora?"
        ) { if (udid.isNotBlank()) viewModel.restartDevice(udid) else viewModel.showBanner("Conecte um iPhone primeiro.") },

        ToolboxActionTile(
            title = "Desligar iDevice",
            subtitle = "diagnostics_relay_shutdown",
            icon = Icons.Default.PowerSettingsNew,
            accent = c.errorRed,
            requiresConfirm = "Deseja desligar completamente o dispositivo conectado?"
        ) { if (udid.isNotBlank()) viewModel.shutdownDevice(udid) else viewModel.showBanner("Conecte um iPhone primeiro.") },

        ToolboxActionTile(
            title = "Entrar em Recovery",
            subtitle = "lockdownd_enter_recovery",
            icon = Icons.Default.SettingsBackupRestore,
            accent = c.warningAmber,
            requiresConfirm = "O iPhone será reiniciado em Modo Recovery (tela do cabo/PC). Continuar?"
        ) { if (udid.isNotBlank()) viewModel.enterRecovery(udid) else viewModel.showBanner("Conecte um iPhone primeiro.") },

        ToolboxActionTile(
            title = "Sair do Recovery",
            subtitle = "iBoot auto-boot true + reboot",
            icon = Icons.Default.SettingsBackupRestore,
            accent = c.verifyGreen
        ) {
            if (device?.isRecoveryOrDfu == true) {
                viewModel.exitRecoveryMode(device.sessionKey)
            } else {
                viewModel.showBanner("Selecione um iPhone conectado em Modo Recovery (0x1281).")
            }
        },

        ToolboxActionTile(
            title = "Desativar iDevice",
            subtitle = "mobileactivation_deactivate",
            icon = Icons.Default.NoEncryption,
            accent = c.lockedPurple,
            requiresConfirm = "Isso removerá o ticket de ativação atual e levará o iPhone para a tela 'Olá'. Continuar?"
        ) { if (udid.isNotBlank()) viewModel.deactivateDevice(udid) else viewModel.showBanner("Conecte um iPhone primeiro.") },

        ToolboxActionTile(
            title = "Detalhes Completos",
            subtitle = "Dump lockdownd chave-valor",
            icon = Icons.Default.Info,
            accent = Color(0xFF0891B2)
        ) { viewModel.selectIDeviceSection(IDeviceSideSection.DETAILS) },

        ToolboxActionTile(
            title = "Exportar Relatório",
            subtitle = "Compartilhar diagnóstico técnico",
            icon = Icons.Default.Share,
            accent = Color(0xFF2563EB)
        ) {
            if (device != null) {
                val txt = viewModel.buildExportableReportText(device)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_SUBJECT, "3uBatch Pro — ${device.displayModel}")
                    putExtra(Intent.EXTRA_TEXT, txt)
                }
                context.startActivity(Intent.createChooser(intent, "Exportar Relatório"))
            } else {
                viewModel.showBanner("Conecte um iPhone para exportar o relatório.")
            }
        }
    )

    Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text = "Caixa de Ferramentas (Toolbox 3uTools) • ${device?.displayModel ?: "Nenhum aparelho selecionado"}",
            color = c.textPrimary,
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp
        )
        LazyVerticalGrid(
            columns = GridCells.Adaptive(minSize = 185.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            items(tiles) { tile ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = c.cardBg),
                    border = BorderStroke(1.dp, c.border),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            if (tile.requiresConfirm != null && udid.isNotBlank()) {
                                pendingConfirm = tile
                            } else {
                                tile.onExecute()
                            }
                        }
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(42.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(tile.accent.copy(alpha = 0.14f))
                        ) {
                            Icon(tile.icon, null, tint = tile.accent, modifier = Modifier.size(24.dp))
                        }
                        Spacer(Modifier.width(12.dp))
                        Column {
                            Text(tile.title, color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1)
                            Text(tile.subtitle, color = c.textSecondary, fontSize = 11.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}
