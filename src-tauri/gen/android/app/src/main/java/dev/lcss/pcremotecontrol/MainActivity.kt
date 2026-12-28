package dev.lcss.pcremotecontrol

import android.content.res.Configuration
import androidx.core.view.WindowCompat

class MainActivity : TauriActivity() {
  // Tauri keeps the activity when the phone switches theme, so the bars keep the old colors
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)

    val hasLightBars = resources.getBoolean(R.bool.has_light_bars)

    window.statusBarColor = getColor(R.color.status_bar)
    window.navigationBarColor = getColor(R.color.navigation_bar)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = hasLightBars
      isAppearanceLightNavigationBars = hasLightBars
    }
  }
}
