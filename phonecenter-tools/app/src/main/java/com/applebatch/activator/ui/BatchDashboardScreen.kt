package com.applebatch.activator.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.ListAlt
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.PhoneIphone
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Usb
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.ui.theme.LocalThreeUColors

@Composable
fun BatchDashboardScreen(viewModel: DashboardViewModel) {
    val c = LocalThreeUColors.current
    val devices by viewModel.devices.collectAsStateWithLifecycle()
    val selectedKey by viewModel.selectedUdid.collectAsStateWithLifecycle()
    val activeTab by viewModel.activeTab.collectAsStateWithLifecycle()
    val activeSection by viewModel.activeSection.collectAsStateWithLifecycle()
    val isDark by viewModel.isDarkTheme.collectAsStateWithLifecycle()
    val nativeReady by viewModel.nativeReady.collectAsStateWithLifecycle()
    val batchProgress by viewModel.batchProgress.collectAsStateWithLifecycle()
    val logs by viewModel.logs.collectAsStateWithLifecycle()
    val syslogRunning by viewModel.syslogRunning.collectAsStateWithLifecycle()
    val batteryDetails by viewModel.batteryDetails.collectAsStateWithLifecycle()
    val batteryLoading by viewModel.batteryLoading.collectAsStateWithLifecycle()
    val fullDetails by viewModel.fullDetails.collectAsStateWithLifecycle()
    val detailsLoading by viewModel.detailsLoading.collectAsStateWithLifecycle()
    val installedApps by viewModel.installedApps.collectAsStateWithLifecycle()
    val appsError by viewModel.appsError.collectAsStateWithLifecycle()
    val appsLoading by viewModel.appsLoading.collectAsStateWithLifecycle()
    val afcDirectory by viewModel.afcDirectory.collectAsStateWithLifecycle()
    val afcLoading by viewModel.afcLoading.collectAsStateWithLifecycle()
    val actionBanner by viewModel.actionBanner.collectAsStateWithLifecycle()
    val phoneCenterConfig by viewModel.phoneCenterConfig.collectAsStateWithLifecycle()
    val showPhoneCenterModal by viewModel.showPhoneCenterModal.collectAsStateWithLifecycle()
    val showManualAddModal by viewModel.showManualAddModal.collectAsStateWithLifecycle()
    val showWebErpMode by viewModel.showWebErpMode.collectAsStateWithLifecycle()

    if (showWebErpMode) {
        PhoneCenterWebErpView(
            baseUrl = phoneCenterConfig.baseUrl,
            connectedUsbCount = devices.size,
            onSwitchToTools = { viewModel.setWebErpMode(false) }
        )
        return
    }

    if (showPhoneCenterModal) {
        PhoneCenterConnectModal(viewModel = viewModel)
    }
    if (showManualAddModal) {
        ManualOrAndroidDeviceModal(viewModel = viewModel)
    }

    val selectedDevice = remember(devices, selectedKey) {
        devices.firstOrNull { it.sessionKey == selectedKey } ?: devices.firstOrNull()
    }
    val verificationReport = remember(selectedDevice, batteryDetails) {
        viewModel.buildVerificationReport(selectedDevice)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.background)
    ) {
        // ====================================================================
        // 1. TOP BAR AZUL CLÁSSICA 3uTools (#007CEB -> #00A0FF)
        // ====================================================================
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(Brush.horizontalGradient(listOf(c.headerBlueStart, c.headerBlueEnd)))
                .statusBarsPadding()
                .padding(horizontal = 14.dp, vertical = 6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                // Logo oficial Phone Center + título PhoneCenterTools (split branco/ciano)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(38.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color.White)
                            .padding(3.dp)
                    ) {
                        androidx.compose.foundation.Image(
                            painter = androidx.compose.ui.res.painterResource(id = com.applebatch.activator.R.drawable.phonecenter_logo),
                            contentDescription = "PhoneCenterTools",
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("PhoneCenter", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                            Text("Tools", color = Color(0xFF38BDF8), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                        }
                        Text(
                            text = if (nativeReady) "Soluções completas para seu dispositivo" else "Iniciando stack ARM64...",
                            color = Color.White.copy(alpha = 0.72f),
                            fontSize = 10.sp
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Box(
                        modifier = Modifier
                            .width(1.dp)
                            .height(34.dp)
                            .background(Color.White.copy(alpha = 0.14f))
                    )
                }

                // Abas superiores horizontais com ícone em cima + label + barra ciano inferior
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .padding(horizontal = 10.dp)
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    MainNavTab.entries.forEach { tab ->
                        val selected = activeTab == tab
                        val icon = when (tab) {
                            MainNavTab.IDEVICE -> Icons.Default.PhoneIphone
                            MainNavTab.BATCH_HUB -> Icons.Default.Bolt
                            MainNavTab.FLASH -> Icons.Default.SystemUpdate
                            MainNavTab.ODIN -> Icons.Default.Memory
                            MainNavTab.APPS -> Icons.Default.Apps
                            MainNavTab.FILES -> Icons.Default.Folder
                            MainNavTab.TOOLBOX -> Icons.Default.Build
                            MainNavTab.ERP_API -> Icons.Default.CloudUpload
                        }
                        val odinCount = devices.count { it.isSamsungDownloadMode }
                        val badge = when {
                            tab == MainNavTab.BATCH_HUB && devices.isNotEmpty() -> " (${devices.size})"
                            tab == MainNavTab.ODIN && odinCount > 0 -> " ($odinCount)"
                            else -> ""
                        }
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(
                                    if (selected) {
                                        Brush.verticalGradient(
                                            listOf(
                                                Color(0xFF1E6FB8).copy(alpha = 0.42f),
                                                Color(0xFF0EA5E9).copy(alpha = 0.18f)
                                            )
                                        )
                                    } else {
                                        Brush.verticalGradient(listOf(Color.Transparent, Color.Transparent))
                                    }
                                )
                                .clickable { viewModel.selectMainTab(tab) }
                                .padding(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(
                                imageVector = icon,
                                contentDescription = null,
                                tint = if (selected) Color(0xFF38BDF8) else Color.White.copy(alpha = 0.78f),
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.height(3.dp))
                            Text(
                                text = "${tab.label}$badge",
                                color = if (selected) Color.White else Color.White.copy(alpha = 0.80f),
                                fontSize = 11.5.sp,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                maxLines = 1
                            )
                            Spacer(Modifier.height(4.dp))
                            Box(
                                modifier = Modifier
                                    .width(if (selected) 36.dp else 0.dp)
                                    .height(2.5.dp)
                                    .clip(RoundedCornerShape(50))
                                    .background(if (selected) Color(0xFF38BDF8) else Color.Transparent)
                            )
                        }
                    }
                }

                // Botão 1-clique Painel ERP + Selo Phone Center + Ações rápidas do topo
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Surface(
                        color = Color(0xFF0EA5E9).copy(alpha = 0.22f),
                        shape = RoundedCornerShape(50),
                        border = BorderStroke(1.dp, Color(0xFF38BDF8).copy(alpha = 0.8f)),
                        modifier = Modifier.clickable { viewModel.setWebErpMode(true) }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.CloudUpload,
                                contentDescription = "Abrir Painel ERP",
                                tint = Color(0xFF38BDF8),
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = "Painel ERP",
                                color = Color.White,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                        }
                    }

                    Surface(
                        color = if (phoneCenterConfig.isReady) Color(0xFF0B3B2B) else Color.White.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(50),
                        border = BorderStroke(
                            1.dp,
                            if (phoneCenterConfig.isReady) Color(0xFF10B981).copy(alpha = 0.75f) else Color.White.copy(alpha = 0.35f)
                        ),
                        modifier = Modifier.clickable { viewModel.openPhoneCenterModal() }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(if (phoneCenterConfig.isReady) Color(0xFF34D399) else Color(0xFFFBBF24))
                            )
                            Text(
                                text = if (phoneCenterConfig.isReady) "Conectado: ${phoneCenterConfig.storeName}" else "Conectar Phone Center",
                                color = Color.White,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    IconButton(onClick = { viewModel.rescanUsbHub() }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Varrer Hub e autorizar acesso USB", tint = Color.White.copy(alpha = 0.9f))
                    }
                    IconButton(onClick = { viewModel.toggleTheme() }) {
                        Icon(
                            imageVector = if (isDark) Icons.Default.LightMode else Icons.Default.DarkMode,
                            contentDescription = "Alternar Tema",
                            tint = Color.White.copy(alpha = 0.9f)
                        )
                    }
                }
            }
        }

        // ====================================================================
        // 2. FAIXA SELETORA MULTI-DISPOSITIVO DO HUB USB-C
        // ====================================================================
        DeviceSwitcherStrip(
            devices = devices,
            selectedDevice = selectedDevice,
            onSelect = { viewModel.selectDevice(it) },
            onOpenBatch = { viewModel.selectMainTab(MainNavTab.BATCH_HUB) }
        )

        // Banner de feedback instantâneo (cópia, pareamento, ativação, reboot)
        actionBanner?.let { msg ->
            Surface(
                color = c.accentBlue.copy(alpha = 0.14f),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(msg, color = c.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                    IconButton(onClick = { viewModel.dismissBanner() }, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Default.Close, null, tint = c.textSecondary, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }

        // ====================================================================
        // 3. ÁREA PRINCIPAL (Adaptativa para Tab S9 Landscape / DeX e Portrait)
        // ====================================================================
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            when (activeTab) {
                MainNavTab.IDEVICE -> {
                    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
                        val useLeftRail = maxWidth >= 700.dp
                        if (useLeftRail) {
                            Row(modifier = Modifier.fillMaxSize()) {
                                IDeviceLeftSidebar(
                                    activeSection = activeSection,
                                    onSelect = { viewModel.selectIDeviceSection(it) },
                                    modifier = Modifier.width(184.dp).fillMaxHeight()
                                )
                                VerticalDivider(color = c.border)
                                Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                                    IDeviceSectionHost(
                                        section = activeSection,
                                        selectedDevice = selectedDevice,
                                        verificationReport = verificationReport,
                                        batteryDetails = batteryDetails,
                                        batteryLoading = batteryLoading,
                                        fullDetails = fullDetails,
                                        detailsLoading = detailsLoading,
                                        logs = logs,
                                        syslogRunning = syslogRunning,
                                        viewModel = viewModel
                                    )
                                }
                            }
                        } else {
                            Column(modifier = Modifier.fillMaxSize()) {
                                IDeviceCompactSubTabs(
                                    activeSection = activeSection,
                                    onSelect = { viewModel.selectIDeviceSection(it) }
                                )
                                HorizontalDivider(color = c.border)
                                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                                    IDeviceSectionHost(
                                        section = activeSection,
                                        selectedDevice = selectedDevice,
                                        verificationReport = verificationReport,
                                        batteryDetails = batteryDetails,
                                        batteryLoading = batteryLoading,
                                        fullDetails = fullDetails,
                                        detailsLoading = detailsLoading,
                                        logs = logs,
                                        syslogRunning = syslogRunning,
                                        viewModel = viewModel
                                    )
                                }
                            }
                        }
                    }
                }

                MainNavTab.BATCH_HUB -> BatchHubView(
                    devices = devices,
                    batchProgress = batchProgress,
                    viewModel = viewModel
                )

                MainNavTab.FLASH -> SmartFlashView(
                    device = selectedDevice,
                    viewModel = viewModel
                )

                MainNavTab.ODIN -> SamsungOdinView(
                    devices = devices,
                    viewModel = viewModel
                )

                MainNavTab.APPS -> AppsManagerView(
                    device = selectedDevice,
                    apps = installedApps,
                    appsError = appsError,
                    loading = appsLoading,
                    viewModel = viewModel
                )

                MainNavTab.FILES -> FilesExplorerView(
                    device = selectedDevice,
                    dir = afcDirectory,
                    loading = afcLoading,
                    viewModel = viewModel
                )

                MainNavTab.TOOLBOX -> ToolboxGridView(
                    device = selectedDevice,
                    viewModel = viewModel
                )

                MainNavTab.ERP_API -> PhoneCenterWorkspaceView(
                    device = selectedDevice,
                    devices = devices,
                    viewModel = viewModel
                )
            }
        }
    }
}

@Composable
private fun DeviceSwitcherStrip(
    devices: List<AppleDeviceUiState>,
    selectedDevice: AppleDeviceUiState?,
    onSelect: (String) -> Unit,
    onOpenBatch: () -> Unit
) {
    val c = LocalThreeUColors.current
    Surface(color = c.sidebarBg, modifier = Modifier.fillMaxWidth()) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Default.Usb, null, tint = c.accentBlue, modifier = Modifier.size(16.dp))
                if (devices.isEmpty()) {
                    Text(
                        text = "Nenhum iPhone plugado no Hub USB-C (VID 0x05AC)",
                        color = c.textSecondary,
                        fontSize = 12.sp
                    )
                } else {
                    devices.forEach { dev ->
                        val isSel = selectedDevice?.sessionKey == dev.sessionKey
                        Surface(
                            color = if (isSel) c.accentBlue.copy(alpha = 0.14f) else c.surfaceSubtle,
                            shape = RoundedCornerShape(50),
                            border = BorderStroke(1.dp, if (isSel) c.accentBlue else c.border),
                            modifier = Modifier.clickable { onSelect(dev.sessionKey) }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Box(
                                    Modifier
                                        .size(7.dp)
                                        .clip(CircleShape)
                                        .background(if (isSel) c.accentBlue else c.verifyGreen)
                                )
                                Text(
                                    text = "${dev.displayModel} [${dev.busNum}:${dev.devAddr}]",
                                    color = if (isSel) c.accentBlue else c.textPrimary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                    if (devices.size > 1) {
                        Surface(
                            color = c.verifyGreen.copy(alpha = 0.14f),
                            shape = RoundedCornerShape(50),
                            border = BorderStroke(1.dp, c.verifyGreen),
                            modifier = Modifier.clickable { onOpenBatch() }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Bolt, null, tint = c.verifyGreen, modifier = Modifier.size(13.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Lote (${devices.size})", color = c.verifyGreen, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                    selectedDevice?.let { sel ->
                        val iosText = sel.info?.iosVersion?.takeIf { it.isNotBlank() }?.let { v ->
                            val b = sel.info.buildVersion.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: ""
                            "iOS $v$b"
                        } ?: sel.status.label
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "${sel.displayModel}  •  $iosText  •  USB: BUS ${sel.busNum}.${sel.devAddr} (FD=${sel.fileDescriptor})",
                            color = c.textSecondary,
                            fontSize = 11.5.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
            HorizontalDivider(color = c.border)
        }
    }
}

@Composable
private fun IDeviceLeftSidebar(
    activeSection: IDeviceSideSection,
    onSelect: (IDeviceSideSection) -> Unit,
    modifier: Modifier
) {
    val c = LocalThreeUColors.current
    Column(
        modifier = modifier
            .background(c.sidebarBg)
            .padding(vertical = 12.dp, horizontal = 8.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp)
    ) {
        Text(
            text = "MENU iDEVICE",
            color = c.textSecondary,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
        )
        IDeviceSideSection.entries.forEach { sec ->
            val selected = activeSection == sec
            val icon = sideSectionIcon(sec)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(
                        if (selected) {
                            Brush.horizontalGradient(
                                listOf(c.accentBlue.copy(alpha = 0.24f), c.accentBlue.copy(alpha = 0.08f))
                            )
                        } else {
                            Brush.horizontalGradient(listOf(Color.Transparent, Color.Transparent))
                        }
                    )
                    .clickable { onSelect(sec) }
                    .padding(vertical = 10.dp, horizontal = 8.dp)
            ) {
                Box(
                    modifier = Modifier
                        .width(3.5.dp)
                        .height(20.dp)
                        .clip(RoundedCornerShape(50))
                        .background(if (selected) c.accentBlue else Color.Transparent)
                )
                Spacer(Modifier.width(8.dp))
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (selected) c.accentBlue else c.textSecondary,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = sec.label,
                    color = if (selected) Color.White.takeIf { c.background.red < 0.2f } ?: c.accentBlue else c.textPrimary,
                    fontSize = 13.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                )
            }
        }
    }
}

@Composable
private fun IDeviceCompactSubTabs(
    activeSection: IDeviceSideSection,
    onSelect: (IDeviceSideSection) -> Unit
) {
    val c = LocalThreeUColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(c.sidebarBg)
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 10.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        IDeviceSideSection.entries.forEach { sec ->
            val selected = activeSection == sec
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (selected) c.accentBlue else c.surfaceSubtle)
                    .clickable { onSelect(sec) }
                    .padding(horizontal = 10.dp, vertical = 6.dp)
            ) {
                Icon(sideSectionIcon(sec), null, tint = if (selected) Color.White else c.textSecondary, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(5.dp))
                Text(sec.label, color = if (selected) Color.White else c.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun IDeviceSectionHost(
    section: IDeviceSideSection,
    selectedDevice: AppleDeviceUiState?,
    verificationReport: com.applebatch.activator.model.VerificationReport?,
    batteryDetails: com.applebatch.activator.model.DetailedBatteryPayload?,
    batteryLoading: Boolean,
    fullDetails: List<com.applebatch.activator.model.DeviceDetailRow>,
    detailsLoading: Boolean,
    logs: List<com.applebatch.activator.model.ConsoleLogEntry>,
    syslogRunning: Boolean,
    viewModel: DashboardViewModel
) {
    when (section) {
        IDeviceSideSection.INFO -> IDeviceInfoView(device = selectedDevice, viewModel = viewModel)
        IDeviceSideSection.VERIFICATION -> VerificationReportView(
            device = selectedDevice,
            report = verificationReport,
            loading = batteryLoading,
            viewModel = viewModel
        )
        IDeviceSideSection.BATTERY -> BatteryDetailsView(
            device = selectedDevice,
            battery = batteryDetails,
            loading = batteryLoading,
            viewModel = viewModel
        )
        IDeviceSideSection.DETAILS -> DeviceDetailsView(
            device = selectedDevice,
            details = fullDetails,
            loading = detailsLoading,
            viewModel = viewModel
        )
        IDeviceSideSection.REALTIME_LOG -> RealtimeLogView(
            logs = logs,
            syslogRunning = syslogRunning,
            viewModel = viewModel
        )
    }
}

private fun sideSectionIcon(section: IDeviceSideSection): ImageVector = when (section) {
    IDeviceSideSection.INFO -> Icons.Default.Info
    IDeviceSideSection.VERIFICATION -> Icons.Default.VerifiedUser
    IDeviceSideSection.BATTERY -> Icons.Default.BatteryChargingFull
    IDeviceSideSection.DETAILS -> Icons.Default.ListAlt
    IDeviceSideSection.REALTIME_LOG -> Icons.Default.Terminal
}
