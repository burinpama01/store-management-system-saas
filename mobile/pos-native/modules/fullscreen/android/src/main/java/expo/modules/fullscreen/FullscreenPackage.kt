package expo.modules.fullscreen

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.view.ViewTreeObserver
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/**
 * แอปขายเต็มจอ: ซ่อนแถบปุ่มระบบด้านล่าง (SUNMI T2 เป็น Android 7 — ตัว compat แปลงเป็น immersive sticky ให้เอง)
 * แถบเวลา/แบตด้านบนคงไว้ · Modal ของ React Native ลอกสถานะแถบจาก activity นี้เอง
 */
class FullscreenPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> = listOf(FullscreenListener())
}

private class FullscreenListener : ReactActivityLifecycleListener {
  private var focusListener: ViewTreeObserver.OnWindowFocusChangeListener? = null

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    // ระบบเอาแถบกลับมาหลังปิดคีย์บอร์ด/ไดอาล็อก/สลับแอป → ได้โฟกัสคืนเมื่อไรซ่อนใหม่
    val listener = ViewTreeObserver.OnWindowFocusChangeListener { focused -> if (focused) hide(activity) }
    focusListener = listener
    activity.window.decorView.viewTreeObserver.addOnWindowFocusChangeListener(listener)
    hide(activity)
  }

  override fun onResume(activity: Activity) = hide(activity)

  override fun onDestroy(activity: Activity) {
    val observer = activity.window.decorView.viewTreeObserver
    focusListener?.let { if (observer.isAlive) observer.removeOnWindowFocusChangeListener(it) }
    focusListener = null
  }

  private fun hide(activity: Activity) {
    // มือถือจอเล็กใช้แถบของระบบตามปกติ
    if (activity.resources.configuration.smallestScreenWidthDp < MIN_WIDTH_DP) return
    try {
      val window = activity.window
      WindowCompat.getInsetsController(window, window.decorView).apply {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        hide(WindowInsetsCompat.Type.navigationBars())
      }
    } catch (_: Exception) { /* ซ่อนไม่ได้ = ใช้งานแบบมีแถบเหมือนเดิม */ }
  }

  private companion object { const val MIN_WIDTH_DP = 500 }
}
