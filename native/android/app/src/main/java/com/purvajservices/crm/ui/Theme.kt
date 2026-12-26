package com.purvajservices.crm.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object PurvajColors {
    val Charcoal = Color(0xFF1E242B)
    val Bronze = Color(0xFF9E6327)
    val BronzeLight = Color(0xFFC68B42)
    val Background = Color(0xFFF6F3EE)
    val Surface = Color(0xFFFFFFFF)
    val Linen = Color(0xFFEFEAE2)
    val Muted = Color(0xFF666E77)
    val Danger = Color(0xFFB42318)
    val DangerBg = Color(0xFFFEF3F2)
    val Ok = Color(0xFF067647)
    val OkBg = Color(0xFFECFDF3)
    val WhatsApp = Color(0xFF1FAD53)
}

fun parseHexColor(hex: String): Color {
    return try {
        Color(android.graphics.Color.parseColor(hex))
    } catch (_: Exception) {
        PurvajColors.Bronze
    }
}

fun statusColors(status: String): Pair<Color, Color> = when (status) {
    "new" -> Color(0xFFFEF3C7) to Color(0xFF92400E)
    "contacted" -> Color(0xFFE0F2FE) to Color(0xFF075985)
    "site_visit" -> Color(0xFFEDE9FE) to Color(0xFF5B21B6)
    "quoted" -> Color(0xFFFFEDD5) to Color(0xFF9A3412)
    "won" -> Color(0xFFECFDF3) to Color(0xFF067647)
    else -> Color(0xFFF2F4F7) to Color(0xFF475467)
}

private val LightPalette = lightColorScheme(
    primary = PurvajColors.Bronze,
    onPrimary = Color.White,
    secondary = PurvajColors.Charcoal,
    onSecondary = Color.White,
    background = PurvajColors.Background,
    onBackground = PurvajColors.Charcoal,
    surface = PurvajColors.Surface,
    onSurface = PurvajColors.Charcoal,
)

@Composable
fun PurvajTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = LightPalette, content = content)
}
