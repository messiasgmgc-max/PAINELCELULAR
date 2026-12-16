package com.applebatch.activator.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.FlipCameraAndroid
import androidx.compose.material.icons.filled.SettingsBackupRestore
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.applebatch.activator.model.AppleDeviceUiState
import com.applebatch.activator.model.DeviceStatus
import com.applebatch.activator.ui.theme.LocalThreeUColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

private enum class FrontHardwareStyle {
    DYNAMIC_ISLAND,
    NARROW_NOTCH,
    WIDE_NOTCH,
    HOME_BUTTON
}

private enum class BackCameraLayout {
    PRO_TRIPLE,
    DIAGONAL_DUAL,
    VERTICAL_SQUARE_DUAL,
    VERTICAL_PILL_DUAL,
    SINGLE
}

private data class DeviceVisualProfile(
    val frontStyle: FrontHardwareStyle,
    val cameraLayout: BackCameraLayout,
    val frameColor: Color,
    val backGradientTop: Color,
    val backGradientBottom: Color,
    val cameraIslandColor: Color,
    val isDarkBack: Boolean,
    val colorNamePt: String,
    val realPhotoUrl: String?
)

/**
 * Resolve o perfil exato de hardware (Dynamic Island vs Notch vs Home, câmeras traseiras,
 * acabamento metálico real por DeviceEnclosureColor e URL de foto real do aparelho).
 */
private fun resolveDeviceVisualProfile(device: AppleDeviceUiState): DeviceVisualProfile {
    val pt = device.info?.productType.orEmpty()
    val colorName = com.applebatch.activator.erp.PhoneCenterNormalizer.normalizeColorPt(
        enclosureColor = device.info?.enclosureColor.orEmpty(),
        deviceColor = device.info?.deviceColor.orEmpty(),
        productType = pt
    )
    val lower = colorName.lowercase()

    val frontStyle = when {
        pt in setOf(
            "iPhone15,2", "iPhone15,3", "iPhone15,4", "iPhone15,5",
            "iPhone16,1", "iPhone16,2",
            "iPhone17,1", "iPhone17,2", "iPhone17,3", "iPhone17,4"
        ) -> FrontHardwareStyle.DYNAMIC_ISLAND

        pt in setOf(
            "iPhone14,2", "iPhone14,3", "iPhone14,4", "iPhone14,5",
            "iPhone14,7", "iPhone14,8", "iPhone17,5"
        ) -> FrontHardwareStyle.NARROW_NOTCH

        pt in setOf(
            "iPhone10,1", "iPhone10,2", "iPhone10,4", "iPhone10,5",
            "iPhone12,8", "iPhone14,6"
        ) -> FrontHardwareStyle.HOME_BUTTON

        else -> FrontHardwareStyle.WIDE_NOTCH
    }

    val cameraLayout = when {
        pt in setOf(
            "iPhone12,3", "iPhone12,5", "iPhone13,3", "iPhone13,4",
            "iPhone14,2", "iPhone14,3", "iPhone15,2", "iPhone15,3",
            "iPhone16,1", "iPhone16,2", "iPhone17,1", "iPhone17,2"
        ) -> BackCameraLayout.PRO_TRIPLE

        pt in setOf("iPhone14,4", "iPhone14,5", "iPhone14,7", "iPhone14,8") ->
            BackCameraLayout.DIAGONAL_DUAL

        pt in setOf("iPhone17,3", "iPhone17,4") ->
            BackCameraLayout.VERTICAL_PILL_DUAL

        pt in setOf(
            "iPhone10,1", "iPhone10,4", "iPhone11,8", "iPhone12,8",
            "iPhone14,6", "iPhone17,5"
        ) -> BackCameraLayout.SINGLE

        else -> BackCameraLayout.VERTICAL_SQUARE_DUAL
    }

    // Cores fiéis aos acabamentos reais da Apple
    val (frame, top, bottom, island, darkBack) = when {
        "deserto" in lower || "desert" in lower ->
            FiveColors(Color(0xFFC4A78B), Color(0xFFD5BBA2), Color(0xFFB39478), Color(0xFFC9AE94), false)
        "titânio natural" in lower || "natural" in lower ->
            FiveColors(Color(0xFF9E9B94), Color(0xFFB8B4AC), Color(0xFF8C8982), Color(0xFFA7A39B), false)
        "titânio azul" in lower ->
            FiveColors(Color(0xFF3E4B5E), Color(0xFF38465A), Color(0xFF232D3B), Color(0xFF2D394A), true)
        "sierra" in lower || "azul pacífico" in lower ->
            FiveColors(Color(0xFF6B8DA8), Color(0xFF9BB8CE), Color(0xFF7295B0), Color(0xFF86A6BE), false)
        "azul" in lower || "blue" in lower || "ultramarino" in lower ->
            FiveColors(Color(0xFF245787), Color(0xFF2E6DA4), Color(0xFF1A4268), Color(0xFF255988), true)
        "roxo profundo" in lower || "deep purple" in lower ->
            FiveColors(Color(0xFF564761), Color(0xFF5A4C66), Color(0xFF3D3247), Color(0xFF4B3E57), true)
        "roxo" in lower || "purple" in lower || "lilás" in lower ->
            FiveColors(Color(0xFF9E8EC4), Color(0xFFCBBEE6), Color(0xFFA494CC), Color(0xFFB9AAD8), false)
        "verde alpino" in lower || "verde meia-noite" in lower ->
            FiveColors(Color(0xFF475748), Color(0xFF536654), Color(0xFF364537), Color(0xFF455746), true)
        "verde" in lower || "green" in lower || "turquesa" in lower ->
            FiveColors(Color(0xFF355C45), Color(0xFF47785B), Color(0xFF2A4A37), Color(0xFF3A654C), true)
        "vermelho" in lower || "red" in lower ->
            FiveColors(Color(0xFFB71C24), Color(0xFFD6242D), Color(0xFF9A131A), Color(0xFFC11B24), true)
        "rosa" in lower || "pink" in lower ->
            FiveColors(Color(0xFFD9A7B0), Color(0xFFF5D5DC), Color(0xFFE0B4BE), Color(0xFFECBEC8), false)
        "amarelo" in lower || "yellow" in lower ->
            FiveColors(Color(0xFFD8BE5B), Color(0xFFF7E28B), Color(0xFFDEC564), Color(0xFFEBD476), false)
        "dourado" in lower || "gold" in lower ->
            FiveColors(Color(0xFFCBB48B), Color(0xFFEBDAC0), Color(0xFFCEB792), Color(0xFFDDC9A8), false)
        "estelar" in lower || "branco" in lower || "prateado" in lower || "silver" in lower || "white" in lower ->
            FiveColors(Color(0xFFC7CBD1), Color(0xFFF4F5F7), Color(0xFFDDE1E7), Color(0xFFE8EBEF), false)
        else -> // Meia-noite / Preto / Grafite / Titânio Preto
            FiveColors(Color(0xFF374151), Color(0xFF28303D), Color(0xFF141922), Color(0xFF1F2733), true)
    }

    return DeviceVisualProfile(
        frontStyle = frontStyle,
        cameraLayout = cameraLayout,
        frameColor = frame,
        backGradientTop = top,
        backGradientBottom = bottom,
        cameraIslandColor = island,
        isDarkBack = darkBack,
        colorNamePt = colorName.ifBlank { "Padrão" },
        realPhotoUrl = resolveRealDevicePhotoUrl(pt)
    )
}

private data class FiveColors(
    val a: Color,
    val b: Color,
    val c: Color,
    val d: Color,
    val dark: Boolean
)

/**
 * URLs oficiais de banco público de imagens de produto por ProductType.
 * Carregadas em background com cache persistente em disco (`filesDir/device_photos/`).
 */
private fun resolveRealDevicePhotoUrl(productType: String): String? = when (productType) {
    "iPhone10,1", "iPhone10,4" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-8-new.jpg"
    "iPhone10,2", "iPhone10,5" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-8-plus-new.jpg"
    "iPhone10,3", "iPhone10,6" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-x.jpg"
    "iPhone11,2" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-xs-new.jpg"
    "iPhone11,4", "iPhone11,6" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-xs-max-new1.jpg"
    "iPhone11,8" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-xr-new.jpg"
    "iPhone12,1" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-11.jpg"
    "iPhone12,3" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-11-pro.jpg"
    "iPhone12,5" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-11-pro-max-.jpg"
    "iPhone12,8" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-se-2020.jpg"
    "iPhone13,1" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-12-mini.jpg"
    "iPhone13,2" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-12.jpg"
    "iPhone13,3" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-12-pro--.jpg"
    "iPhone13,4" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-12-pro-max-.jpg"
    "iPhone14,2" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-13-pro.jpg"
    "iPhone14,3" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-13-pro-max.jpg"
    "iPhone14,4" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-13-mini.jpg"
    "iPhone14,5" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-13.jpg"
    "iPhone14,6" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-se-2022.jpg"
    "iPhone14,7" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-14.jpg"
    "iPhone14,8" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-14-plus.jpg"
    "iPhone15,2" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-14-pro.jpg"
    "iPhone15,3" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-14-pro-max-.jpg"
    "iPhone15,4" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15.jpg"
    "iPhone15,5" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-plus-.jpg"
    "iPhone16,1" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro.jpg"
    "iPhone16,2" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro-max.jpg"
    "iPhone17,1" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro.jpg"
    "iPhone17,2" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro-max.jpg"
    "iPhone17,3" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16.jpg"
    "iPhone17,4" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-plus.jpg"
    "iPhone17,5" -> "https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16e.jpg"
    else -> null
}

private object DevicePhotoCache {
    private val memory = mutableMapOf<String, Bitmap>()

    suspend fun load(context: Context, key: String, url: String): Bitmap? {
        memory[key]?.let { return it }
        return withContext(Dispatchers.IO) {
            val dir = File(context.filesDir, "device_photos").apply { mkdirs() }
            val file = File(dir, "${key.replace(",", "_")}.jpg")
            if (file.exists() && file.length() > 1024) {
                BitmapFactory.decodeFile(file.absolutePath)?.also { memory[key] = it }
            } else {
                runCatching {
                    val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 6000
                        readTimeout = 8000
                        setRequestProperty("User-Agent", "PhoneCenterTools/2.7 Android")
                    }
                    if (conn.responseCode in 200..299) {
                        val bytes = conn.inputStream.use { it.readBytes() }
                        if (bytes.size > 1024) {
                            file.writeBytes(bytes)
                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.also { memory[key] = it }
                        } else null
                    } else null
                }.getOrNull()
            }
        }
    }
}

/**
 * Preview interativo 3D do iPhone:
 *  - Frente: Espelha o Wallpaper real via `sbservices`, mostra a "Tela de Olá" autêntica quando
 *    não ativado/setup, e adapta Dynamic Island / Notch / Botão Home ao modelo exato.
 *  - Hover (S Pen ou Mouse) ou Toque: gira suavemente em 3D (180°) revelando a traseira real
 *    (foto oficial em cache + hardware vetorial na cor e arranjo de câmeras exatos do modelo).
 */
@Composable
fun InteractiveIPhonePreview3D(
    device: AppleDeviceUiState,
    viewModel: DashboardViewModel,
    modifier: Modifier = Modifier
) {
    val c = LocalThreeUColors.current
    val context = LocalContext.current
    val density = LocalDensity.current.density
    val wallpapers by viewModel.deviceWallpapers.collectAsStateWithLifecycle()

    val info = device.info
    val profile = remember(info?.productType, info?.enclosureColor, info?.deviceColor) {
        resolveDeviceVisualProfile(device)
    }

    val isHelloScreen = remember(device.status, info?.security?.activationState, info?.security?.activationAcknowledged) {
        val actState = info?.security?.activationState.orEmpty()
        !device.isRecoveryOrDfu && (
            device.status == DeviceStatus.READY_UNACTIVATED ||
                actState.equals("Unactivated", ignoreCase = true) ||
                actState.contains("Unactivated", ignoreCase = true) ||
                (info != null && !info.security.activationAcknowledged && !actState.equals("Activated", ignoreCase = true))
            )
    }

    // Busca wallpaper real do iPhone via SpringBoardServices quando pareado e ativado
    LaunchedEffect(device.udid, info?.paired, isHelloScreen) {
        if (device.udid.isNotBlank() && info?.paired == true && !isHelloScreen) {
            viewModel.loadDeviceWallpaper(device.udid)
        }
    }

    // Carrega foto real do modelo em background (com cache em disco)
    var realBackBitmap by remember(info?.productType) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(info?.productType, profile.realPhotoUrl) {
        val pt = info?.productType.orEmpty()
        val url = profile.realPhotoUrl
        if (pt.isNotBlank() && !url.isNullOrBlank()) {
            realBackBitmap = DevicePhotoCache.load(context, pt, url)
        }
    }

    // Controle de giro 3D: hover (S Pen / Mouse) OU toque (dedo)
    var isHovered by remember { mutableStateOf(false) }
    var isTapFlipped by remember { mutableStateOf(false) }
    val showBack = isHovered || isTapFlipped

    val rotationY by animateFloatAsState(
        targetValue = if (showBack) 180f else 0f,
        animationSpec = tween(durationMillis = 480, easing = FastOutSlowInEasing),
        label = "iphone_3d_flip"
    )

    val liveWallpaper = wallpapers[device.udid]

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(width = 166.dp, height = 308.dp)
                .pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) {
                            val event = awaitPointerEvent()
                            when (event.type) {
                                PointerEventType.Enter -> isHovered = true
                                PointerEventType.Exit -> isHovered = false
                                else -> Unit
                            }
                        }
                    }
                }
                .clickable { isTapFlipped = !isTapFlipped }
        ) {
            Box(
                modifier = Modifier
                    .width(152.dp)
                    .height(296.dp)
                    .graphicsLayer {
                        this.rotationY = rotationY
                        cameraDistance = 14f * density
                    }
            ) {
                if (rotationY <= 90f) {
                    // FRENTE DO IPHONE (Wallpaper Real / Tela de Olá / Recovery)
                    IPhoneFrontFace(
                        device = device,
                        profile = profile,
                        wallpaper = liveWallpaper,
                        isHelloScreen = isHelloScreen
                    )
                } else {
                    // TRASEIRA DO IPHONE (des-espelhada em 180°)
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .graphicsLayer { this.rotationY = 180f }
                    ) {
                        IPhoneBackFace(
                            device = device,
                            profile = profile,
                            realPhoto = realBackBitmap
                        )
                    }
                }
            }
        }

        // Legenda interativa discreta abaixo do aparelho
        Surface(
            color = c.surfaceSubtle,
            shape = RoundedCornerShape(50),
            border = BorderStroke(1.dp, c.border),
            modifier = Modifier.clickable { isTapFlipped = !isTapFlipped }
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                Icon(Icons.Default.FlipCameraAndroid, null, tint = c.accentBlue, modifier = Modifier.size(13.dp))
                Text(
                    text = if (showBack) "Traseira • ${profile.colorNamePt}" else "Passe S Pen / toque p/ traseira",
                    color = c.textSecondary,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun IPhoneFrontFace(
    device: AppleDeviceUiState,
    profile: DeviceVisualProfile,
    wallpaper: Bitmap?,
    isHelloScreen: Boolean
) {
    val info = device.info
    val isHomeButton = profile.frontStyle == FrontHardwareStyle.HOME_BUTTON
    val outerRadius = if (isHomeButton) 24.dp else 28.dp
    val screenRadius = if (isHomeButton) 6.dp else 22.dp

    Box(modifier = Modifier.fillMaxSize()) {
        // Botões laterais físicos (Volume + Power)
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset(x = (-2).dp, y = 62.dp)
                .width(3.dp)
                .height(22.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(profile.frameColor)
        )
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset(x = (-2).dp, y = 92.dp)
                .width(3.dp)
                .height(22.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(profile.frameColor)
        )
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .offset(x = 2.dp, y = 78.dp)
                .width(3.dp)
                .height(34.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(profile.frameColor)
        )

        // Chassi metálico + vidro frontal preto
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(outerRadius))
                .background(Color(0xFF0A0D12))
                .border(3.dp, profile.frameColor, RoundedCornerShape(outerRadius))
                .padding(
                    start = 6.dp,
                    end = 6.dp,
                    top = if (isHomeButton) 26.dp else 6.dp,
                    bottom = if (isHomeButton) 30.dp else 6.dp
                )
        ) {
            // Tela ativa do iPhone
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(RoundedCornerShape(screenRadius))
            ) {
                when {
                    device.isRecoveryOrDfu -> {
                        // Tela Recovery / DFU
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(Color(0xFF07090D)),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Default.SettingsBackupRestore, null, tint = Color(0xFFF59E0B), modifier = Modifier.size(34.dp))
                                Text(
                                    text = device.recoveryInfo?.mode ?: "Recovery",
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                                Text(
                                    text = "support.apple.com",
                                    color = Color.White.copy(alpha = 0.6f),
                                    fontSize = 9.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                    }

                    isHelloScreen -> {
                        // TELA DE OLÁ AUTÊNTICA DO iOS (Setup Assistant)
                        HelloScreenContent()
                    }

                    wallpaper != null -> {
                        // WALLPAPER REAL DO USUÁRIO LIDO VIA SPRINGBOARDSERVICES!
                        Image(
                            bitmap = wallpaper.asImageBitmap(),
                            contentDescription = "Wallpaper real do iPhone",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                        // Sutil gradiente escuro apenas no topo/centro para legibilidade do overlay
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.verticalGradient(
                                        listOf(
                                            Color.Black.copy(alpha = 0.30f),
                                            Color.Transparent,
                                            Color.Black.copy(alpha = 0.45f)
                                        )
                                    )
                                )
                        )
                        IOSOverlayInfo(device = device, hasRealWallpaper = true)
                    }

                    else -> {
                        // Fallback estilizado com cor harmonizada do aparelho enquanto lê wallpaper
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.verticalGradient(
                                        listOf(
                                            Color(0xFF0EA5E9),
                                            Color(0xFF0284C7),
                                            Color(0xFF0C2340)
                                        )
                                    )
                                )
                        )
                        IOSOverlayInfo(device = device, hasRealWallpaper = false)
                    }
                }

                // Recorte superior fiel ao modelo (Dynamic Island ou Notch)
                when (profile.frontStyle) {
                    FrontHardwareStyle.DYNAMIC_ISLAND -> {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopCenter)
                                .padding(top = 7.dp)
                                .width(46.dp)
                                .height(13.dp)
                                .clip(RoundedCornerShape(50))
                                .background(Color.Black)
                        ) {
                            // Lente frontal com reflexo azulado
                            Box(
                                modifier = Modifier
                                    .align(Alignment.CenterEnd)
                                    .padding(end = 4.dp)
                                    .size(6.dp)
                                    .clip(CircleShape)
                                    .background(Color(0xFF1E3A5F))
                                    .border(1.dp, Color(0xFF0F172A), CircleShape)
                            )
                        }
                    }

                    FrontHardwareStyle.NARROW_NOTCH -> {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopCenter)
                                .width(54.dp)
                                .height(14.dp)
                                .clip(RoundedCornerShape(bottomStart = 10.dp, bottomEnd = 10.dp))
                                .background(Color.Black)
                        ) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .padding(top = 3.dp)
                                    .width(22.dp)
                                    .height(2.dp)
                                    .clip(RoundedCornerShape(50))
                                    .background(Color(0xFF334155))
                            )
                        }
                    }

                    FrontHardwareStyle.WIDE_NOTCH -> {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopCenter)
                                .width(68.dp)
                                .height(14.dp)
                                .clip(RoundedCornerShape(bottomStart = 10.dp, bottomEnd = 10.dp))
                                .background(Color.Black)
                        ) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.Center)
                                    .width(24.dp)
                                    .height(2.5.dp)
                                    .clip(RoundedCornerShape(50))
                                    .background(Color(0xFF334155))
                            )
                        }
                    }

                    FrontHardwareStyle.HOME_BUTTON -> Unit
                }

                // Barra Home iOS (para modelos sem botão físico)
                if (!isHomeButton) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(bottom = 5.dp)
                            .width(48.dp)
                            .height(3.5.dp)
                            .clip(RoundedCornerShape(50))
                            .background(if (isHelloScreen) Color(0xFF1E293B).copy(alpha = 0.55f) else Color.White.copy(alpha = 0.85f))
                    )
                }
            }
        }

        // Botão Home Touch ID (iPhone 8 / SE 2 / SE 3)
        if (isHomeButton) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 6.dp)
                    .size(20.dp)
                    .clip(CircleShape)
                    .background(Color(0xFF141820))
                    .border(1.5.dp, profile.frameColor.copy(alpha = 0.85f), CircleShape)
            )
        }
    }
}

@Composable
private fun HelloScreenContent() {
    val greetings = remember { listOf("olá", "hello", "hola", "bonjour", "ciao") }
    var idx by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(2200)
            idx = (idx + 1) % greetings.size
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(
                        Color(0xFFF8FAFC),
                        Color(0xFFE0ECFF),
                        Color(0xFFEDE9FE),
                        Color(0xFFF1F5F9)
                    )
                )
            )
            .padding(horizontal = 10.dp, vertical = 22.dp)
    ) {
        Column(
            modifier = Modifier.align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            AnimatedContent(
                targetState = greetings[idx],
                transitionSpec = { fadeIn(tween(500)) togetherWith fadeOut(tween(400)) },
                label = "ios_hello_greeting"
            ) { word ->
                Text(
                    text = word,
                    color = Color(0xFF0F172A),
                    fontSize = 30.sp,
                    fontWeight = FontWeight.Light,
                    fontFamily = FontFamily.Serif,
                    fontStyle = FontStyle.Italic
                )
            }
            Spacer(Modifier.height(6.dp))
            Surface(
                color = Color(0xFF0EA5E9).copy(alpha = 0.14f),
                shape = RoundedCornerShape(50)
            ) {
                Text(
                    text = "Tela de Olá",
                    color = Color(0xFF0369A1),
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                )
            }
        }

        Text(
            text = "Deslize para cima para abrir",
            color = Color(0xFF475569),
            fontSize = 8.sp,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 12.dp)
        )
    }
}

@Composable
private fun IOSOverlayInfo(
    device: AppleDeviceUiState,
    hasRealWallpaper: Boolean
) {
    val info = device.info
    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 8.dp, vertical = 24.dp)
    ) {
        Column(
            modifier = Modifier.align(if (hasRealWallpaper) Alignment.BottomCenter else Alignment.Center)
                .padding(bottom = if (hasRealWallpaper) 14.dp else 0.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Surface(
                color = Color.Black.copy(alpha = if (hasRealWallpaper) 0.50f else 0.22f),
                shape = RoundedCornerShape(10.dp)
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = info?.iosVersion?.takeIf { it.isNotBlank() }?.let { "iOS $it" } ?: "iPhone",
                        color = Color.White,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 13.sp
                    )
                    Text(
                        text = device.displayModel,
                        color = Color.White.copy(alpha = 0.9f),
                        fontSize = 10.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val bat = info?.battery?.currentCapacity ?: -1
                    if (bat >= 0) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.BatteryChargingFull, null, tint = Color(0xFF4ADE80), modifier = Modifier.size(12.dp))
                            Spacer(Modifier.width(2.dp))
                            Text("$bat%", color = Color(0xFF4ADE80), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IPhoneBackFace(
    device: AppleDeviceUiState,
    profile: DeviceVisualProfile,
    realPhoto: Bitmap?
) {
    val outerRadius = if (profile.frontStyle == FrontHardwareStyle.HOME_BUTTON) 24.dp else 28.dp

    Box(
        modifier = Modifier
            .fillMaxSize()
            .clip(RoundedCornerShape(outerRadius))
            .background(
                Brush.verticalGradient(
                    listOf(profile.backGradientTop, profile.backGradientBottom)
                )
            )
            .border(3.dp, profile.frameColor, RoundedCornerShape(outerRadius))
    ) {
        if (realPhoto != null) {
            // Foto real oficial do aparelho (com overlay discreto do modelo + cor)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.White)
                    .padding(6.dp),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    bitmap = realPhoto.asImageBitmap(),
                    contentDescription = "Foto real ${device.displayModel}",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize()
                )
            }
            // Badge inferior indicando modelo e cor real lida
            Surface(
                color = Color(0xFF081221).copy(alpha = 0.84f),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 10.dp, start = 8.dp, end = 8.dp)
            ) {
                Text(
                    text = "${device.displayModel} • ${profile.colorNamePt}",
                    color = Color.White,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                )
            }
        } else {
            // Hardware vetorial fotorrealista na cor exata + arranjo exato de câmeras (funciona 100% offline!)
            Canvas(modifier = Modifier.fillMaxSize()) {
                val w = size.width
                val h = size.height

                // Brilho sutil diagonal no vidro traseiro
                drawRect(
                    brush = Brush.linearGradient(
                        colors = listOf(
                            Color.White.copy(alpha = 0.14f),
                            Color.Transparent,
                            Color.Black.copy(alpha = 0.12f)
                        ),
                        start = Offset(0f, 0f),
                        end = Offset(w, h)
                    )
                )

                fun drawLens(center: Offset, radius: Float) {
                    // Anel metálico externo
                    drawCircle(color = profile.frameColor, radius = radius, center = center)
                    // Aro preto interno
                    drawCircle(color = Color(0xFF0A0D12), radius = radius * 0.84f, center = center)
                    // Vidro safira com reflexo azulado
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(Color(0xFF1D3557), Color(0xFF0B111A), Color.Black),
                            center = Offset(center.x - radius * 0.2f, center.y - radius * 0.2f),
                            radius = radius * 0.7f
                        ),
                        radius = radius * 0.56f,
                        center = center
                    )
                    // Ponto de brilho especular
                    drawCircle(
                        color = Color.White.copy(alpha = 0.55f),
                        radius = radius * 0.14f,
                        center = Offset(center.x - radius * 0.22f, center.y - radius * 0.22f)
                    )
                }

                when (profile.cameraLayout) {
                    BackCameraLayout.PRO_TRIPLE -> {
                        val boxSize = w * 0.44f
                        val pad = w * 0.08f
                        drawRoundRect(
                            color = profile.cameraIslandColor,
                            topLeft = Offset(pad, pad),
                            size = Size(boxSize, boxSize),
                            cornerRadius = CornerRadius(boxSize * 0.24f, boxSize * 0.24f)
                        )
                        drawRoundRect(
                            color = Color.White.copy(alpha = 0.18f),
                            topLeft = Offset(pad, pad),
                            size = Size(boxSize, boxSize),
                            cornerRadius = CornerRadius(boxSize * 0.24f, boxSize * 0.24f),
                            style = Stroke(width = 2f)
                        )
                        val r = boxSize * 0.20f
                        drawLens(Offset(pad + boxSize * 0.28f, pad + boxSize * 0.28f), r)
                        drawLens(Offset(pad + boxSize * 0.28f, pad + boxSize * 0.72f), r)
                        drawLens(Offset(pad + boxSize * 0.72f, pad + boxSize * 0.50f), r)
                        // Flash True Tone + LiDAR
                        drawCircle(Color(0xFFFDE68A), r * 0.36f, Offset(pad + boxSize * 0.72f, pad + boxSize * 0.22f))
                        drawCircle(Color(0xFF111827), r * 0.34f, Offset(pad + boxSize * 0.72f, pad + boxSize * 0.78f))
                    }

                    BackCameraLayout.DIAGONAL_DUAL -> {
                        val boxSize = w * 0.40f
                        val pad = w * 0.08f
                        drawRoundRect(
                            color = profile.cameraIslandColor,
                            topLeft = Offset(pad, pad),
                            size = Size(boxSize, boxSize),
                            cornerRadius = CornerRadius(boxSize * 0.24f, boxSize * 0.24f)
                        )
                        val r = boxSize * 0.20f
                        drawLens(Offset(pad + boxSize * 0.28f, pad + boxSize * 0.28f), r)
                        drawLens(Offset(pad + boxSize * 0.72f, pad + boxSize * 0.72f), r)
                        drawCircle(Color(0xFFFDE68A), r * 0.36f, Offset(pad + boxSize * 0.72f, pad + boxSize * 0.26f))
                        drawCircle(Color(0xFF111827), r * 0.18f, Offset(pad + boxSize * 0.26f, pad + boxSize * 0.74f))
                    }

                    BackCameraLayout.VERTICAL_PILL_DUAL -> {
                        val pillW = w * 0.22f
                        val pillH = w * 0.44f
                        val pad = w * 0.09f
                        drawRoundRect(
                            color = profile.cameraIslandColor,
                            topLeft = Offset(pad, pad),
                            size = Size(pillW, pillH),
                            cornerRadius = CornerRadius(pillW * 0.5f, pillW * 0.5f)
                        )
                        val r = pillW * 0.37f
                        drawLens(Offset(pad + pillW * 0.5f, pad + pillH * 0.27f), r)
                        drawLens(Offset(pad + pillW * 0.5f, pad + pillH * 0.73f), r)
                        drawCircle(Color(0xFFFDE68A), r * 0.35f, Offset(pad + pillW + 14f, pad + pillH * 0.5f))
                    }

                    BackCameraLayout.VERTICAL_SQUARE_DUAL -> {
                        val boxSize = w * 0.38f
                        val pad = w * 0.08f
                        drawRoundRect(
                            color = profile.cameraIslandColor,
                            topLeft = Offset(pad, pad),
                            size = Size(boxSize, boxSize),
                            cornerRadius = CornerRadius(boxSize * 0.24f, boxSize * 0.24f)
                        )
                        val r = boxSize * 0.19f
                        drawLens(Offset(pad + boxSize * 0.30f, pad + boxSize * 0.28f), r)
                        drawLens(Offset(pad + boxSize * 0.30f, pad + boxSize * 0.72f), r)
                        drawCircle(Color(0xFFFDE68A), r * 0.36f, Offset(pad + boxSize * 0.74f, pad + boxSize * 0.50f))
                    }

                    BackCameraLayout.SINGLE -> {
                        val pad = w * 0.12f
                        val r = w * 0.09f
                        drawLens(Offset(pad + r, pad + r), r)
                        drawCircle(Color(0xFFFDE68A), r * 0.36f, Offset(pad + r * 2.8f, pad + r))
                    }
                }

                // Emblema circular discreto no centro da traseira
                val logoColor = if (profile.isDarkBack) Color.White.copy(alpha = 0.22f) else Color.Black.copy(alpha = 0.18f)
                drawCircle(color = logoColor, radius = w * 0.095f, center = Offset(w * 0.5f, h * 0.50f))
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = device.displayModel,
                    color = if (profile.isDarkBack) Color.White.copy(alpha = 0.85f) else Color(0xFF0F172A),
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = profile.colorNamePt,
                    color = if (profile.isDarkBack) Color.White.copy(alpha = 0.65f) else Color(0xFF334155),
                    fontSize = 9.sp
                )
            }
        }
    }
}
