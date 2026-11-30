package com.harley.companion.ui.theme

import android.app.Activity
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

private val HarleyDarkColorScheme = darkColorScheme(
    primary = MoltenAmber,
    onPrimary = CharcoalVoid,
    primaryContainer = EmberContainer,
    onPrimaryContainer = BrightAmber,
    secondary = BrightAmber,
    onSecondary = CharcoalVoid,
    secondaryContainer = CharcoalElevated,
    onSecondaryContainer = TextPrimary,
    tertiary = DeepAmber,
    onTertiary = TextPrimary,
    background = CharcoalVoid,
    onBackground = TextPrimary,
    surface = CharcoalSurface,
    onSurface = TextPrimary,
    surfaceVariant = CharcoalCard,
    onSurfaceVariant = TextSecondary,
    outline = CharcoalBorder,
    outlineVariant = DarkEmber,
    error = StatusDanger,
    onError = TextPrimary
)

/**
 * Dynamic ambient alpha / fade glow state shared across Harley screens to mirror
 * the Desktop App's charcoal-to-molten-amber breathing animations.
 */
@Immutable
data class HarleyMotionTokens(
    val ambientGlowAlpha: Float = 0.22f,
    val borderFadeAlpha: Float = 0.35f,
    val surfaceElevated: Color = CharcoalElevated,
    val amberGlow: Color = BrightAmber
)

val LocalHarleyMotion = staticCompositionLocalOf { HarleyMotionTokens() }

@Composable
fun HarleyTheme(
    content: @Composable () -> Unit
) {
    val infiniteTransition = rememberInfiniteTransition(label = "harley_ambient_fade")
    val ambientGlowAlpha by infiniteTransition.animateFloat(
        initialValue = 0.14f,
        targetValue = 0.34f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 3200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "ambient_glow_alpha"
    )
    val borderFadeAlpha by infiniteTransition.animateFloat(
        initialValue = 0.22f,
        targetValue = 0.58f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "border_fade_alpha"
    )

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window
            if (window != null) {
                window.statusBarColor = CharcoalVoid.toArgb()
                window.navigationBarColor = CharcoalSurface.toArgb()
                WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars = false
                WindowCompat.getInsetsController(window, view).isAppearanceLightNavigationBars = false
            }
        }
    }

    val motionTokens = HarleyMotionTokens(
        ambientGlowAlpha = ambientGlowAlpha,
        borderFadeAlpha = borderFadeAlpha
    )

    CompositionLocalProvider(LocalHarleyMotion provides motionTokens) {
        MaterialTheme(
            colorScheme = HarleyDarkColorScheme,
            typography = HarleyTypography,
            content = content
        )
    }
}
