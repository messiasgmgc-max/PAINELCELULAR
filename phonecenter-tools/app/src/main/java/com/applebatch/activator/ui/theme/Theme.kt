package com.applebatch.activator.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * Paleta oficial inspirada no 3uTools Desktop (modo Claro clássico azul #0088FF
 * + modo Escuro de bancada técnica com troca em 1 toque no topo).
 */
data class ThreeUColors(
    val headerBlueStart: Color,
    val headerBlueEnd: Color,
    val background: Color,
    val sidebarBg: Color,
    val cardBg: Color,
    val surfaceSubtle: Color,
    val border: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val accentBlue: Color,
    val verifyGreen: Color,
    val warningAmber: Color,
    val errorRed: Color,
    val lockedPurple: Color,
    val consoleBg: Color,
    val consoleText: Color
)

val Light3uColors = ThreeUColors(
    headerBlueStart = Color(0xFF007CEB),
    headerBlueEnd = Color(0xFF00A0FF),
    background = Color(0xFFF2F6FA),
    sidebarBg = Color(0xFFFFFFFF),
    cardBg = Color(0xFFFFFFFF),
    surfaceSubtle = Color(0xFFF7FAFD),
    border = Color(0xFFDCE5F0),
    textPrimary = Color(0xFF1F2937),
    textSecondary = Color(0xFF64748B),
    accentBlue = Color(0xFF0088FF),
    verifyGreen = Color(0xFF16A34A),
    warningAmber = Color(0xFFD97706),
    errorRed = Color(0xFFDC2626),
    lockedPurple = Color(0xFF9333EA),
    consoleBg = Color(0xFF0F172A),
    consoleText = Color(0xFFE2E8F0)
)

val Dark3uColors = ThreeUColors(
    headerBlueStart = Color(0xFF071226),
    headerBlueEnd = Color(0xFF0E2240),
    background = Color(0xFF081221),
    sidebarBg = Color(0xFF0B1628),
    cardBg = Color(0xFF101D33),
    surfaceSubtle = Color(0xFF152540),
    border = Color(0xFF1F3659),
    textPrimary = Color(0xFFEAF2FF),
    textSecondary = Color(0xFF8EA4C2),
    accentBlue = Color(0xFF22A7F0),
    verifyGreen = Color(0xFF10B981),
    warningAmber = Color(0xFFF59E0B),
    errorRed = Color(0xFFEF4444),
    lockedPurple = Color(0xFFC084FC),
    consoleBg = Color(0xFF060D19),
    consoleText = Color(0xFFE2E8F0)
)

val LocalThreeUColors = staticCompositionLocalOf { Dark3uColors }

@Composable
fun AppleBatchTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit
) {
    val palette = if (darkTheme) Dark3uColors else Light3uColors
    val colorScheme = if (darkTheme) {
        darkColorScheme(
            primary = palette.accentBlue,
            secondary = palette.verifyGreen,
            background = palette.background,
            surface = palette.cardBg,
            onBackground = palette.textPrimary,
            onSurface = palette.textPrimary,
            error = palette.errorRed,
            outline = palette.border
        )
    } else {
        lightColorScheme(
            primary = palette.accentBlue,
            onPrimary = Color.White,
            secondary = palette.verifyGreen,
            onSecondary = Color.White,
            background = palette.background,
            surface = palette.cardBg,
            onBackground = palette.textPrimary,
            onSurface = palette.textPrimary,
            error = palette.errorRed,
            outline = palette.border
        )
    }

    CompositionLocalProvider(LocalThreeUColors provides palette) {
        MaterialTheme(
            colorScheme = colorScheme,
            content = content
        )
    }
}
