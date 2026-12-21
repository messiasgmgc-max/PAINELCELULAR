package com.applebatch.activator.ui

import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.ContentPaste
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Store
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.erp.PhoneCenterConfig
import com.applebatch.activator.erp.PhoneCenterNormalizer
import com.applebatch.activator.erp.PhoneCenterStockStatus
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.ui.theme.LocalThreeUColors
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private fun formatBrl(value: Double): String {
    if (value <= 0.0) return "Sem preço"
    return runCatching {
        NumberFormat.getCurrencyInstance(Locale("pt", "BR")).format(value)
    }.getOrElse { "R$ ${"%.2f".format(value)}" }
}

@Composable
fun PhoneCenterConnectModal(viewModel: DashboardViewModel) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current
    val config by viewModel.phoneCenterConfig.collectAsStateWithLifecycle()
    val busy by viewModel.phoneCenterConnectBusy.collectAsStateWithLifecycle()
    val error by viewModel.phoneCenterConnectError.collectAsStateWithLifecycle()

    var email by remember { mutableStateOf("") }
    var senha by remember { mutableStateOf("") }
    var visivel by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = { if (!busy) viewModel.closePhoneCenterModal() },
        title = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.Store, null, tint = c.accentBlue)
                Text("Conectar ao Phone Center", fontWeight = FontWeight.Bold, fontSize = 18.sp)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                if (config.isReady) {
                    Surface(
                        color = c.verifyGreen.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, c.verifyGreen),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Default.CloudDone, null, tint = c.verifyGreen, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Column {
                                    Text("Conectado: ${config.storeName}", color = c.verifyGreen, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                    Text(config.cleanBaseUrl, color = c.textSecondary, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                                }
                            }
                            TextButton(onClick = { viewModel.disconnectPhoneCenter() }) {
                                Text("Desconectar", color = c.errorRed, fontWeight = FontWeight.Bold, fontSize = 11.5.sp)
                            }
                        }
                    }
                }

                Text("Use a conta da sua loja no painel. Ao expirar a sessão, entre novamente.", color = c.textSecondary)
                OutlinedTextField(
                    value = email, onValueChange = { email = it },
                    label = { Text("E-mail da conta") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    enabled = !busy, modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = senha, onValueChange = { senha = it },
                    label = { Text("Senha") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    visualTransformation = if (visivel) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = { IconButton(onClick = { visivel = !visivel }) {
                        Icon(if (visivel) Icons.Default.VisibilityOff else Icons.Default.Visibility, "Mostrar ou ocultar senha")
                    } },
                    enabled = !busy, modifier = Modifier.fillMaxWidth()
                )

                if (!error.isNullOrBlank()) {
                    Surface(
                        color = c.errorRed.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(error!!, color = c.errorRed, fontSize = 11.5.sp, modifier = Modifier.padding(8.dp))
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { viewModel.connectPhoneCenter(email.trim(), senha); senha = "" },
                enabled = !busy && email.isNotBlank() && senha.isNotEmpty(),
                colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                shape = RoundedCornerShape(8.dp)
            ) {
                if (busy) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                    Spacer(Modifier.width(8.dp))
                    Text("Validando...")
                } else {
                    Text("Entrar", fontWeight = FontWeight.Bold)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = { viewModel.closePhoneCenterModal() }, enabled = !busy) {
                Text("Fechar")
            }
        }
    )
}

// ============================================================================
// 2. CARD DE STATUS DE ESTOQUE DO PHONE CENTER (1-CLIQUE NO CARD DO APARELHO)
// ============================================================================

@Composable
fun PhoneCenterDeviceStockCard(
    device: AppleDeviceUiState,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val config by viewModel.phoneCenterConfig.collectAsStateWithLifecycle()
    val lookups by viewModel.phoneCenterLookups.collectAsStateWithLifecycle()
    val sendingKeys by viewModel.phoneCenterSendingKeys.collectAsStateWithLifecycle()
    val batteryDetails by viewModel.batteryDetails.collectAsStateWithLifecycle()

    if ((device.info == null && device.androidInfo == null) || device.isRecoveryOrDfu) return

    var showEditDialogForUpdate by remember { mutableStateOf<Boolean?>(null) }
    val lookup = lookups[device.sessionKey]
    val isSending = device.sessionKey in sendingKeys
    val storeName = lookup?.response?.loja?.nome?.ifBlank { config.storeName } ?: config.storeName

    showEditDialogForUpdate?.let { isUpdateMode ->
        val bat = batteryDetails?.takeIf { it.udid == device.udid && it.error == null }
        val preview = remember(device, bat, isUpdateMode) {
            PhoneCenterNormalizer.normalize(device, bat, forUpdate = isUpdateMode)
        }
        PhoneCenterEditAndSendDialog(
            initial = preview,
            storeName = storeName.ifBlank { "Phone Center" },
            isUpdateMode = isUpdateMode,
            isSending = isSending,
            onDismiss = { showEditDialogForUpdate = null },
            onConfirm = { editedPayload, custo, preco ->
                showEditDialogForUpdate = null
                if (isUpdateMode) {
                    val item = lookup?.activeItem
                    viewModel.updateDeviceInPhoneCenter(
                        device = device,
                        imeiOuId = item?.id?.ifBlank { item.imei }.orEmpty(),
                        overridePayload = editedPayload
                    )
                } else {
                    viewModel.sendDeviceToPhoneCenter(
                        device = device,
                        custo = custo,
                        preco = preco,
                        overridePayload = editedPayload
                    )
                }
            }
        )
    }

    if (!config.isReady) {
        Surface(
            color = c.accentBlue.copy(alpha = 0.08f),
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.accentBlue.copy(alpha = 0.30f)),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    Icon(Icons.Default.Store, null, tint = c.accentBlue, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text("ERP Phone Center não conectado", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Text("Entre com e-mail e senha para checar IMEI no estoque e enviar em 1 clique.", color = c.textSecondary, fontSize = 11.sp)
                    }
                }
                Button(
                    onClick = { viewModel.openPhoneCenterModal() },
                    colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                    shape = RoundedCornerShape(8.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 7.dp)
                ) {
                    Text("Conectar", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        return
    }

    val status = lookup?.status ?: PhoneCenterStockStatus.IDLE
    val borderColor = when (status) {
        PhoneCenterStockStatus.RESTRICTED -> c.errorRed
        PhoneCenterStockStatus.IN_STOCK -> c.verifyGreen
        PhoneCenterStockStatus.PREVIOUS_HISTORY -> c.warningAmber
        PhoneCenterStockStatus.NOT_FOUND -> c.accentBlue
        PhoneCenterStockStatus.ERROR -> c.errorRed.copy(alpha = 0.6f)
        else -> c.border
    }
    val bgTint = when (status) {
        PhoneCenterStockStatus.RESTRICTED -> c.errorRed.copy(alpha = 0.12f)
        PhoneCenterStockStatus.IN_STOCK -> c.verifyGreen.copy(alpha = 0.09f)
        PhoneCenterStockStatus.PREVIOUS_HISTORY -> c.warningAmber.copy(alpha = 0.11f)
        PhoneCenterStockStatus.NOT_FOUND -> c.accentBlue.copy(alpha = 0.08f)
        else -> c.cardBg
    }

    Surface(
        color = bgTint,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.5.dp, borderColor),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    when (status) {
                        PhoneCenterStockStatus.LOADING -> {
                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = c.accentBlue)
                            Spacer(Modifier.width(10.dp))
                            Text("Verificando IMEI no estoque ($storeName)...", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                        }
                        PhoneCenterStockStatus.RESTRICTED -> {
                            Icon(Icons.Default.Warning, null, tint = c.errorRed, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text("ALERTA DE RESTRIÇÃO INTERNA ($storeName)", color = c.errorRed, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                                Text(
                                    text = lookup?.response?.motivoRestricao?.takeIf { it.isNotBlank() }
                                        ?: "Este IMEI possui restrição interna registrada na loja.",
                                    color = c.textPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                        }
                        PhoneCenterStockStatus.IN_STOCK -> {
                            val item = lookup?.activeItem
                            Icon(Icons.Default.CheckCircle, null, tint = c.verifyGreen, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text("Já cadastrado no estoque ($storeName)", color = c.verifyGreen, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                                if (item != null) {
                                    Text(
                                        text = "${item.modelo} ${item.capacidade} ${item.cor} • Status: ${item.status.uppercase()} • Preço: ${formatBrl(item.preco)}",
                                        color = c.textPrimary,
                                        fontSize = 11.5.sp,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                            }
                        }
                        PhoneCenterStockStatus.PREVIOUS_HISTORY -> {
                            val hist = lookup?.historyItem
                            Icon(Icons.Default.History, null, tint = c.warningAmber, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text(
                                    text = "Já passou pela loja anteriormente (${hist?.status ?: "histórico"})",
                                    color = c.warningAmber,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 13.sp
                                )
                                Text(
                                    text = "${hist?.modelo.orEmpty()} • Último preço: ${formatBrl(hist?.preco ?: 0.0)} — Liberado para nova entrada.",
                                    color = c.textSecondary,
                                    fontSize = 11.5.sp
                                )
                            }
                        }
                        PhoneCenterStockStatus.NOT_FOUND -> {
                            Icon(Icons.Default.CloudUpload, null, tint = c.accentBlue, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text("Novo no estoque ($storeName)", color = c.accentBlue, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                                Text(
                                    text = "IMEI ${lookup?.imeiQueried.orEmpty()} ainda não está cadastrado. Envie com 1 clique.",
                                    color = c.textSecondary,
                                    fontSize = 11.5.sp
                                )
                            }
                        }
                        PhoneCenterStockStatus.ERROR -> {
                            Icon(Icons.Default.Error, null, tint = c.errorRed, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text("Erro ao consultar Phone Center", color = c.errorRed, fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                                Text(lookup?.errorMessage.orEmpty(), color = c.textSecondary, fontSize = 11.sp)
                            }
                        }
                        PhoneCenterStockStatus.IDLE -> {
                            Icon(Icons.Default.Store, null, tint = c.accentBlue, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Phone Center ($storeName) pronto para consulta", color = c.textPrimary, fontSize = 12.5.sp)
                        }
                    }
                }

                IconButton(
                    onClick = { viewModel.lookupPhoneCenterImei(device, force = true) },
                    enabled = status != PhoneCenterStockStatus.LOADING && !isSending,
                    modifier = Modifier.size(32.dp)
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = "Reconsultar IMEI", tint = c.accentBlue, modifier = Modifier.size(18.dp))
                }
            }

            // Botões de ação 1-clique + Editar Dados conforme status no estoque
            when (status) {
                PhoneCenterStockStatus.IN_STOCK -> {
                    val item = lookup?.activeItem
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = {
                                viewModel.updateDeviceInPhoneCenter(
                                    device = device,
                                    imeiOuId = item?.id?.ifBlank { item.imei }.orEmpty()
                                )
                            },
                            enabled = !isSending,
                            colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.weight(1f).height(42.dp)
                        ) {
                            if (isSending) {
                                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                                Spacer(Modifier.width(8.dp))
                                Text("Atualizando...", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                            } else {
                                Icon(Icons.Default.Sync, null, modifier = Modifier.size(17.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Atualizar no Phone Center", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                            }
                        }
                        OutlinedButton(
                            onClick = { showEditDialogForUpdate = true },
                            enabled = !isSending,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, c.verifyGreen),
                            modifier = Modifier.height(42.dp)
                        ) {
                            Icon(Icons.Default.Edit, null, tint = c.verifyGreen, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Editar dados", color = c.verifyGreen, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                PhoneCenterStockStatus.NOT_FOUND, PhoneCenterStockStatus.PREVIOUS_HISTORY -> {
                    val primaryLabel = if (status == PhoneCenterStockStatus.PREVIOUS_HISTORY) {
                        "Cadastrar nova entrada (1 clique)"
                    } else {
                        "Enviar para $storeName (1 clique)"
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = { viewModel.sendDeviceToPhoneCenter(device, custo = 0.0, preco = 0.0) },
                            enabled = !isSending,
                            colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.weight(1f).height(42.dp)
                        ) {
                            if (isSending) {
                                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                                Spacer(Modifier.width(8.dp))
                                Text("Enviando...", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                            } else {
                                Icon(Icons.Default.AddCircle, null, modifier = Modifier.size(17.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(primaryLabel, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        OutlinedButton(
                            onClick = { showEditDialogForUpdate = false },
                            enabled = !isSending,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, c.accentBlue),
                            modifier = Modifier.height(42.dp)
                        ) {
                            Icon(Icons.Default.Edit, null, tint = c.accentBlue, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Editar dados", color = c.accentBlue, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                else -> Unit
            }
        }
    }
}

@Composable
private fun PhoneCenterEditAndSendDialog(
    initial: com.applebatch.activator.erp.NormalizedPhoneCenterPayload,
    storeName: String,
    isUpdateMode: Boolean,
    isSending: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (com.applebatch.activator.erp.NormalizedPhoneCenterPayload, Double, Double) -> Unit
) {
    val c = LocalThreeUColors.current
    var marca by remember(initial) { mutableStateOf(initial.marca) }
    var modelo by remember(initial) { mutableStateOf(initial.modelo) }
    var capacidade by remember(initial) { mutableStateOf(initial.capacidade) }
    var cor by remember(initial) { mutableStateOf(initial.cor) }
    var bateriaText by remember(initial) { mutableStateOf(initial.saudeBateria.toString()) }
    var condicao by remember(initial) { mutableStateOf(initial.condicao) }
    var imei by remember(initial) { mutableStateOf(initial.imei) }
    var custoText by remember { mutableStateOf("") }
    var precoText by remember { mutableStateOf("") }
    var observacoes by remember(initial) { mutableStateOf(initial.observacoes) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = if (isUpdateMode) "Editar e Atualizar — $storeName" else "Editar e Enviar — $storeName",
                fontWeight = FontWeight.Bold,
                fontSize = 16.sp
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (!isUpdateMode) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = marca,
                            onValueChange = { marca = it },
                            label = { Text("Marca") },
                            singleLine = true,
                            modifier = Modifier.weight(0.4f)
                        )
                        OutlinedTextField(
                            value = modelo,
                            onValueChange = { modelo = it },
                            label = { Text("Modelo") },
                            singleLine = true,
                            modifier = Modifier.weight(0.6f)
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = cor,
                        onValueChange = { cor = it },
                        label = { Text("Cor") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = capacidade,
                        onValueChange = { capacidade = it },
                        label = { Text("Capacidade") },
                        placeholder = { Text("128GB") },
                        singleLine = true,
                        modifier = Modifier.weight(0.75f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = bateriaText,
                        onValueChange = { bateriaText = it.filter { ch -> ch.isDigit() }.take(3) },
                        label = { Text("Saúde Bateria (%)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    if (!isUpdateMode) {
                        OutlinedTextField(
                            value = imei,
                            onValueChange = { imei = it },
                            label = { Text("IMEI / Serial") },
                            singleLine = true,
                            modifier = Modifier.weight(1.2f)
                        )
                    }
                }

                if (!isUpdateMode) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text("Condição:", color = c.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        listOf("seminovo", "novo").forEach { opt ->
                            androidx.compose.material3.FilterChip(
                                selected = condicao.equals(opt, ignoreCase = true),
                                onClick = { condicao = opt },
                                label = { Text(opt.replaceFirstChar { it.uppercase() }, fontSize = 11.5.sp) }
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = custoText,
                            onValueChange = { custoText = it.filter { ch -> ch.isDigit() || ch == '.' || ch == ',' } },
                            label = { Text("Custo (R$)") },
                            placeholder = { Text("0") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = precoText,
                            onValueChange = { precoText = it.filter { ch -> ch.isDigit() || ch == '.' || ch == ',' } },
                            label = { Text("Preço (R$)") },
                            placeholder = { Text("0") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                OutlinedTextField(
                    value = observacoes,
                    onValueChange = { observacoes = it },
                    label = { Text("Observações") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val batInt = (bateriaText.toIntOrNull() ?: initial.saudeBateria).coerceIn(0, 100)
                    val custo = custoText.replace(',', '.').toDoubleOrNull() ?: 0.0
                    val preco = precoText.replace(',', '.').toDoubleOrNull() ?: 0.0
                    val edited = initial.copy(
                        marca = marca.trim().ifBlank { initial.marca },
                        modelo = modelo.trim().ifBlank { initial.modelo },
                        capacidade = capacidade.trim().ifBlank { initial.capacidade },
                        cor = cor.trim().ifBlank { initial.cor },
                        imei = imei.trim().ifBlank { initial.imei },
                        saudeBateria = batInt,
                        condicao = condicao,
                        observacoes = observacoes.trim()
                    )
                    onConfirm(edited, custo, preco)
                },
                enabled = !isSending,
                colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White)
            ) {
                Text(if (isUpdateMode) "Atualizar agora" else "Enviar agora", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancelar") }
        }
    )
}

// ============================================================================
// 3. BOTÃO COMPACTO PHONE CENTER PARA CARDS DO LOTE HUB
// ============================================================================

@Composable
fun PhoneCenterBatchActionButton(
    device: AppleDeviceUiState,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val config by viewModel.phoneCenterConfig.collectAsStateWithLifecycle()
    val lookups by viewModel.phoneCenterLookups.collectAsStateWithLifecycle()
    val sendingKeys by viewModel.phoneCenterSendingKeys.collectAsStateWithLifecycle()

    if (!config.isReady || (device.info == null && device.androidInfo == null) || device.isRecoveryOrDfu) return

    val lookup = lookups[device.sessionKey]
    val isSending = device.sessionKey in sendingKeys
    val status = lookup?.status ?: PhoneCenterStockStatus.IDLE

    when (status) {
        PhoneCenterStockStatus.RESTRICTED -> {
            Surface(color = c.errorRed.copy(alpha = 0.16f), shape = RoundedCornerShape(6.dp)) {
                Text(
                    "RESTRIÇÃO PC",
                    color = c.errorRed,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                )
            }
        }
        PhoneCenterStockStatus.IN_STOCK -> {
            val item = lookup?.activeItem
            OutlinedButton(
                onClick = { viewModel.updateDeviceInPhoneCenter(device, item?.id?.ifBlank { item.imei }.orEmpty()) },
                enabled = !isSending,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, c.verifyGreen),
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)
            ) {
                if (isSending) CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 2.dp, color = c.verifyGreen)
                else Text("Atualizar PC", color = c.verifyGreen, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
            }
        }
        PhoneCenterStockStatus.NOT_FOUND, PhoneCenterStockStatus.PREVIOUS_HISTORY -> {
            Button(
                onClick = { viewModel.sendDeviceToPhoneCenter(device) },
                enabled = !isSending,
                shape = RoundedCornerShape(8.dp),
                colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)
            ) {
                if (isSending) CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 2.dp, color = Color.White)
                else Text("Enviar PC", fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
            }
        }
        else -> Unit
    }
}

// ============================================================================
// 4. ABA DEDICADA "PHONE CENTER" (Status, 1-Clique, Outro Aparelho, Histórico)
// ============================================================================

@Composable
private fun FilaUpgradeUsb(viewModel: DashboardViewModel) {
    val estado by viewModel.upgradeUsb.collectAsStateWithLifecycle()
    val c = LocalThreeUColors.current
    Surface(
        color = c.cardBg,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, c.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Fila de upgrade", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            estado.mensagem?.let { Text(it, color = c.textPrimary, fontSize = 13.sp) }
            val item = estado.selecionado
            if (item != null) {
                Text("${item.modelo} • Venda #${item.venda}", color = c.textPrimary, fontWeight = FontWeight.Bold)
                Text("Conecte agora esse telefone no USB. A leitura será aplicada à unidade selecionada.",
                    color = c.textSecondary, fontSize = 12.sp)
                estado.leitura?.let { leitura ->
                    val detalhes = listOf(
                        leitura.modelo, leitura.capacidade, leitura.cor,
                        "IMEI ${leitura.imei}",
                        leitura.saudeBateria.takeIf { it > 0 }?.let { "Bateria $it%" }.orEmpty()
                    ).filter { it.isNotBlank() }
                    Text(detalhes.joinToString(" · "), color = c.textPrimary, fontSize = 13.sp)
                }
                estado.bateria?.let { Text(it, color = c.textPrimary, fontSize = 13.sp) }
                if (estado.enviando) Text("Conferindo e cadastrando…", color = c.textSecondary, fontSize = 12.sp)
                if (estado.bateria != null) {
                    Button(onClick = { viewModel.enviarUpgradeUsb(confirmarBateria = true) }) {
                        Text("Confirmar leitura e cadastrar")
                    }
                } else if (!estado.enviando && estado.leitura != null) {
                    OutlinedButton(onClick = { viewModel.enviarUpgradeUsb() }) { Text("Tentar novamente") }
                }
                TextButton(onClick = { viewModel.cancelarSelecaoUpgrade() }, enabled = !estado.enviando) {
                    Text("Cancelar seleção")
                }
            } else {
                if (estado.carregando) Text("Carregando…", color = c.textSecondary)
                else if (estado.lista.isEmpty() && estado.mensagem == null) Text("Nenhum upgrade pendente.", color = c.textSecondary)
                estado.lista.forEach { upgrade ->
                    OutlinedButton(
                        onClick = { viewModel.selecionarUpgrade(upgrade) },
                        enabled = !estado.carregando,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.fillMaxWidth()) {
                            Text("${upgrade.modelo} ${upgrade.capacidade}".trim(), fontWeight = FontWeight.Bold)
                            val detalhes = listOf(
                                upgrade.cor,
                                upgrade.bateria.takeIf { it.isNotBlank() }?.let { "Bateria $it" }.orEmpty(),
                                if (upgrade.imeiFinal.isBlank()) "Sem IMEI" else "IMEI final ${upgrade.imeiFinal}",
                                "Venda #${upgrade.venda}"
                            )
                            Text(detalhes.filter { it.isNotBlank() }.joinToString(" · "), fontSize = 11.sp)
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = { viewModel.carregarFilaUpgrade(estado.pagina) }, enabled = !estado.carregando) {
                        Text("Atualizar")
                    }
                    if (estado.pagina > 0) TextButton(onClick = { viewModel.carregarFilaUpgrade(estado.pagina - 1) }) { Text("Voltar") }
                    if (estado.temMais) TextButton(onClick = { viewModel.carregarFilaUpgrade(estado.pagina + 1) }) { Text("Mais") }
                }
            }
        }
    }
}

@Composable
fun PhoneCenterWorkspaceView(
    device: AppleDeviceUiState?,
    devices: List<AppleDeviceUiState>,
    viewModel: DashboardViewModel
) {
    val c = LocalThreeUColors.current
    val config by viewModel.phoneCenterConfig.collectAsStateWithLifecycle()
    val history by viewModel.phoneCenterHistory.collectAsStateWithLifecycle()
    val batteryDetails by viewModel.batteryDetails.collectAsStateWithLifecycle()
    var showGenericErp by remember { mutableStateOf(false) }
    var showUpgrade by remember(config.storeId) { mutableStateOf(false) }
    val filaUpgrade by viewModel.upgradeUsb.collectAsStateWithLifecycle()
    val timeFmt = remember { SimpleDateFormat("dd/MM HH:mm:ss", Locale.getDefault()) }

    if (showGenericErp) {
        Column(modifier = Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(c.sidebarBg)
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("Webhook / ERP Genérico (Avançado)", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                OutlinedButton(onClick = { showGenericErp = false }, shape = RoundedCornerShape(8.dp)) {
                    Text("Voltar para Phone Center", fontSize = 11.5.sp)
                }
            }
            ErpIntegrationView(device = device, devices = devices, viewModel = viewModel)
        }
        return
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Card de Conexão com a Loja Phone Center
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, if (config.isReady) c.verifyGreen else c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    Icon(
                        imageVector = if (config.isReady) Icons.Default.CloudDone else Icons.Default.CloudOff,
                        contentDescription = null,
                        tint = if (config.isReady) c.verifyGreen else c.textSecondary,
                        modifier = Modifier.size(30.dp)
                    )
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(
                            text = if (config.isReady) "Conectado: ${config.storeName}" else "ERP Phone Center — Desconectado",
                            color = if (config.isReady) c.verifyGreen else c.textPrimary,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 16.sp
                        )
                        Text(
                            text = if (config.isReady) "${config.cleanBaseUrl} • Sessão protegida"
                            else "Entre com e-mail e senha para consulta automática de IMEI e envio em 1 clique.",
                            color = c.textSecondary,
                            fontSize = 11.5.sp
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { viewModel.openManualAddModal() },
                        colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Icon(Icons.Default.QrCodeScanner, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(5.dp))
                        Text("Android / IMEI", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    Button(
                        onClick = { viewModel.openPhoneCenterModal() },
                        colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(if (config.isReady) "Trocar Loja" else "Conectar", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    if (config.isReady) {
                        OutlinedButton(
                            onClick = { viewModel.disconnectPhoneCenter() },
                            border = BorderStroke(1.dp, c.errorRed),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text("Sair", color = c.errorRed, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        if (config.isReady) {
            OutlinedButton(enabled = !filaUpgrade.enviando, onClick = {
                showUpgrade = !showUpgrade
                if (showUpgrade) viewModel.carregarFilaUpgrade() else viewModel.cancelarSelecaoUpgrade()
            }) {
                Text(if (showUpgrade) "Fechar fila de upgrade" else "Fila de upgrade")
            }
            if (showUpgrade) FilaUpgradeUsb(viewModel)
        }

        // Card do aparelho conectado atualmente (iPhone ou Android USB)
        if (device != null && (device.info != null || device.androidInfo != null)) {
            PhoneCenterDeviceStockCard(device = device, viewModel = viewModel)

            // Preview dos dados normalizados que serão enviados
            val bat = batteryDetails?.takeIf { it.udid == device.udid && it.error == null }
            val norm = remember(device, bat) { PhoneCenterNormalizer.normalize(device, bat) }
            Surface(
                color = c.cardBg,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, c.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("DADOS NORMALIZADOS PARA ENVIO (MCP)", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 11.5.sp)
                    Text(
                        text = "Marca: ${norm.marca}  |  Modelo: ${norm.modelo}  |  Capacidade: ${norm.capacidade}  |  Cor: ${norm.cor}",
                        color = c.textPrimary,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = "IMEI: ${norm.imei}  |  Saúde Bateria: ${norm.saudeBateria}%  |  Condição: ${norm.condicao}",
                        color = c.textPrimary,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = "Obs: ${norm.observacoes}",
                        color = c.textSecondary,
                        fontSize = 11.5.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        } else {
            Surface(
                color = c.cardBg,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, c.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "Plugue um iPhone ou Android no Hub USB-C para consultar automaticamente o IMEI no estoque, ou clique em 'Android / IMEI' acima para escanear o código de barras da caixa / *#06#.",
                    color = c.textSecondary,
                    fontSize = 12.5.sp,
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        // Histórico recente de bancada (persistido localmente)
        Surface(
            color = c.cardBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("HISTÓRICO RECENTE NA BANCADA (${history.size})", color = c.accentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    if (history.isNotEmpty()) {
                        TextButton(onClick = { viewModel.clearPhoneCenterHistory() }) {
                            Icon(Icons.Default.DeleteOutline, null, tint = c.textSecondary, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Limpar", color = c.textSecondary, fontSize = 11.sp)
                        }
                    }
                }

                if (history.isEmpty()) {
                    Text("Nenhum aparelho enviado ao Phone Center ainda.", color = c.textSecondary, fontSize = 12.sp)
                } else {
                    history.take(25).forEach { entry ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(6.dp))
                                .background(c.surfaceSubtle)
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = if (entry.success) Icons.Default.CheckCircle else Icons.Default.Error,
                                contentDescription = null,
                                tint = if (entry.success) c.verifyGreen else c.errorRed,
                                modifier = Modifier.size(17.dp)
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "${entry.modelo} • IMEI: ${entry.imei} • [${entry.action}]",
                                    color = c.textPrimary,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "${timeFmt.format(Date(entry.timestampMs))} • ${entry.loja} • ${entry.message}",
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

        // Link discreto para Webhook/ERP Genérico
        HorizontalDivider(color = c.border)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End
        ) {
            TextButton(onClick = { showGenericErp = true }) {
                Text("Configurar Webhook / Outro ERP genérico ›", color = c.textSecondary, fontSize = 11.5.sp)
            }
        }
    }
}

// ============================================================================
// 5. MODAL "+ OUTRO APARELHO (ANDROID / CÓDIGO DE BARRAS IMEI)"
// ============================================================================

@Composable
fun ManualOrAndroidDeviceModal(viewModel: DashboardViewModel) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current
    val config by viewModel.phoneCenterConfig.collectAsStateWithLifecycle()
    val lookup by viewModel.manualLookupState.collectAsStateWithLifecycle()
    val sending by viewModel.manualSending.collectAsStateWithLifecycle()

    var imei by remember { mutableStateOf("") }
    var marca by remember { mutableStateOf("Samsung") }
    var modelo by remember { mutableStateOf("") }
    var capacidade by remember { mutableStateOf("128GB") }
    var cor by remember { mutableStateOf("Preto") }
    var bateriaText by remember { mutableStateOf("100") }
    var condicao by remember { mutableStateOf("seminovo") }
    var custoText by remember { mutableStateOf("") }
    var precoText by remember { mutableStateOf("") }
    var observacoes by remember { mutableStateOf("") }

    fun scanImeiBarcode() {
        runCatching {
            val options = GmsBarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS)
                .enableAutoZoom()
                .build()
            GmsBarcodeScanning.getClient(context, options)
                .startScan()
                .addOnSuccessListener { barcode ->
                    val raw = barcode.rawValue.orEmpty().trim()
                    val digits = raw.filter { it.isDigit() }
                    val picked = if (digits.length >= 14) digits.take(15) else raw
                    if (picked.isNotBlank()) {
                        imei = picked
                        viewModel.lookupManualImei(picked)
                    }
                }
                .addOnFailureListener { err ->
                    viewModel.showBanner("Leitor de código indisponível (${err.message}). Digite o IMEI manualmente.")
                }
        }.onFailure { err ->
            viewModel.showBanner("Erro ao abrir scanner: ${err.message}")
        }
    }

    val existingItem = lookup.activeItem
    val isUpdate = lookup.status == PhoneCenterStockStatus.IN_STOCK && existingItem != null

    AlertDialog(
        onDismissRequest = { if (!sending) viewModel.closeManualAddModal() },
        title = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.QrCodeScanner, null, tint = c.accentBlue)
                Text("Checar / Cadastrar Outro Aparelho", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = imei,
                        onValueChange = { imei = it },
                        label = { Text("IMEI / Serial") },
                        placeholder = { Text("15 dígitos ou escaneie") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = { scanImeiBarcode() }) {
                        Icon(Icons.Default.QrCodeScanner, contentDescription = "Escanear código de barras IMEI", tint = c.accentBlue)
                    }
                    Button(
                        onClick = { viewModel.lookupManualImei(imei) },
                        enabled = imei.isNotBlank() && lookup.status != PhoneCenterStockStatus.LOADING,
                        colors = ButtonDefaults.buttonColors(containerColor = c.accentBlue, contentColor = Color.White),
                        shape = RoundedCornerShape(8.dp),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                    ) {
                        Text("Checar", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                }

                // Resultado da consulta na loja
                when (lookup.status) {
                    PhoneCenterStockStatus.LOADING -> {
                        Text("Consultando IMEI em ${config.storeName}...", color = c.accentBlue, fontSize = 12.sp)
                    }
                    PhoneCenterStockStatus.RESTRICTED -> {
                        Surface(color = c.errorRed.copy(alpha = 0.14f), shape = RoundedCornerShape(6.dp), modifier = Modifier.fillMaxWidth()) {
                            Text(
                                "ALERTA RESTRIÇÃO INTERNA: ${lookup.response?.motivoRestricao ?: "IMEI bloqueado na loja"}",
                                color = c.errorRed,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(8.dp)
                            )
                        }
                    }
                    PhoneCenterStockStatus.IN_STOCK -> {
                        Surface(color = c.verifyGreen.copy(alpha = 0.14f), shape = RoundedCornerShape(6.dp), modifier = Modifier.fillMaxWidth()) {
                            Text(
                                "Já no estoque (${config.storeName}): ${existingItem?.modelo.orEmpty()} ${existingItem?.capacidade.orEmpty()} ${existingItem?.cor.orEmpty()} • ${formatBrl(existingItem?.preco ?: 0.0)}",
                                color = c.verifyGreen,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(8.dp)
                            )
                        }
                    }
                    PhoneCenterStockStatus.PREVIOUS_HISTORY -> {
                        Surface(color = c.warningAmber.copy(alpha = 0.14f), shape = RoundedCornerShape(6.dp), modifier = Modifier.fillMaxWidth()) {
                            Text(
                                "Já passou pela loja (${lookup.historyItem?.status ?: "histórico"}). Liberado para nova entrada.",
                                color = c.warningAmber,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(8.dp)
                            )
                        }
                    }
                    PhoneCenterStockStatus.NOT_FOUND -> {
                        Text("IMEI livre — não encontrado no estoque de ${config.storeName}.", color = c.accentBlue, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
                    }
                    PhoneCenterStockStatus.ERROR -> {
                        Text("Erro: ${lookup.errorMessage.orEmpty()}", color = c.errorRed, fontSize = 11.5.sp)
                    }
                    else -> Unit
                }

                Text("Marca:", color = c.textSecondary, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf("Samsung", "Xiaomi", "Motorola", "Apple", "Realme").forEach { m ->
                        androidx.compose.material3.FilterChip(
                            selected = marca.equals(m, ignoreCase = true),
                            onClick = { marca = m },
                            label = { Text(m, fontSize = 10.5.sp) }
                        )
                    }
                }

                OutlinedTextField(
                    value = modelo,
                    onValueChange = { modelo = it },
                    label = { Text("Modelo Comercial (ex.: Galaxy S24 Ultra, Redmi Note 13)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = cor,
                        onValueChange = { cor = it },
                        label = { Text("Cor") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = capacidade,
                        onValueChange = { capacidade = it },
                        label = { Text("Capacidade") },
                        singleLine = true,
                        modifier = Modifier.weight(0.75f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = bateriaText,
                        onValueChange = { bateriaText = it.filter { ch -> ch.isDigit() }.take(3) },
                        label = { Text("Bateria (%)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.weight(0.7f)
                    )
                    OutlinedTextField(
                        value = custoText,
                        onValueChange = { custoText = it.filter { ch -> ch.isDigit() || ch == '.' || ch == ',' } },
                        label = { Text("Custo (R$)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = precoText,
                        onValueChange = { precoText = it.filter { ch -> ch.isDigit() || ch == '.' || ch == ',' } },
                        label = { Text("Preço (R$)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Condição:", color = c.textSecondary, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
                    listOf("seminovo", "novo").forEach { opt ->
                        androidx.compose.material3.FilterChip(
                            selected = condicao == opt,
                            onClick = { condicao = opt },
                            label = { Text(opt.replaceFirstChar { it.uppercase() }, fontSize = 11.sp) }
                        )
                    }
                }

                OutlinedTextField(
                    value = observacoes,
                    onValueChange = { observacoes = it },
                    label = { Text("Observações") },
                    minLines = 2,
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val payload = com.applebatch.activator.erp.NormalizedPhoneCenterPayload(
                        marca = marca.trim(),
                        modelo = modelo.trim().ifBlank { "$marca Smartphone" },
                        capacidade = capacidade.trim().ifBlank { "128GB" },
                        cor = cor.trim().ifBlank { "Preto" },
                        imei = imei.trim(),
                        saudeBateria = (bateriaText.toIntOrNull() ?: 100).coerceIn(0, 100),
                        condicao = condicao,
                        observacoes = observacoes.trim()
                    )
                    val custo = custoText.replace(',', '.').toDoubleOrNull() ?: 0.0
                    val preco = precoText.replace(',', '.').toDoubleOrNull() ?: 0.0
                    viewModel.submitManualDeviceToPhoneCenter(
                        payload = payload,
                        custo = custo,
                        preco = preco,
                        updateExistingId = if (isUpdate) existingItem?.id?.ifBlank { existingItem.imei } else null
                    )
                },
                enabled = !sending && imei.isNotBlank() && (isUpdate || modelo.isNotBlank()),
                colors = ButtonDefaults.buttonColors(containerColor = c.verifyGreen, contentColor = Color.White)
            ) {
                if (sending) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                    Spacer(Modifier.width(6.dp))
                    Text("Enviando...")
                } else {
                    Text(if (isUpdate) "Atualizar no Phone Center" else "Cadastrar no Phone Center", fontWeight = FontWeight.Bold)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = { viewModel.closeManualAddModal() }, enabled = !sending) {
                Text("Fechar")
            }
        }
    )
}
