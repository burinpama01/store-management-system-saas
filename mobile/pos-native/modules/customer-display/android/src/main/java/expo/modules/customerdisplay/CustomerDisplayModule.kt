package expo.modules.customerdisplay

import android.app.Presentation
import android.content.Context
import android.content.res.Configuration
import android.hardware.display.DisplayManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.WindowManager
import com.facebook.react.ReactApplication
import com.facebook.react.interfaces.fabric.ReactSurface
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * จอลูกค้าบนจอที่สองของเครื่อง (POS Android 2 จอ, ต่อ HDMI/USB-C) ผ่าน Android Presentation API.
 * จอที่สองโฮสต์ React root แยกชื่อ "CustomerDisplay" ใน JS runtime เดียวกับแอป จึงรับบิลจากจอหลัก
 * ได้ทันทีในเครื่อง (ไม่ผ่านเน็ต) — ไม่ย้าย view ข้ามหน้าต่าง ซึ่งไม่ปลอดภัยกับ Fabric.
 */
class CustomerDisplayModule : Module() {
  private var presentation: Presentation? = null
  private var surface: ReactSurface? = null
  private var listener: DisplayManager.DisplayListener? = null
  private val main = Handler(Looper.getMainLooper())

  private fun displayManager(): DisplayManager? =
    appContext.reactContext?.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager

  /**
   * จอที่ระบบประกาศเป็นจอนำเสนอก่อน — POS 2 จอบางรุ่นไม่ประกาศจอหลังเครื่องเป็นจอนำเสนอ
   * จึงใช้จอที่สองจอไหนก็ได้ที่ไม่ใช่จอส่วนตัวของแอปอื่น (เช่น จออัดหน้าจอ)
   */
  private fun secondaryDisplays(): List<Display> {
    val manager = displayManager() ?: return emptyList()
    val usable = { d: Display -> d.displayId != Display.DEFAULT_DISPLAY && d.state != Display.STATE_OFF }
    return manager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION).filter(usable)
      .ifEmpty { manager.displays.filter { usable(it) && (it.flags and Display.FLAG_PRIVATE) == 0 } }
  }

  private fun describe(display: Display): Map<String, Any> {
    val mode = display.mode
    return mapOf("id" to display.displayId, "name" to display.name, "width" to mode.physicalWidth, "height" to mode.physicalHeight)
  }

  private fun emitChange() {
    sendEvent("onDisplaysChanged", mapOf("displays" to secondaryDisplays().map(::describe), "showing" to (presentation?.isShowing == true)))
  }

  private fun hideNow() {
    val s = surface; val p = presentation
    surface = null; presentation = null
    try { s?.stop(); s?.detach() } catch (_: Throwable) {}
    try { if (p?.isShowing == true) p.dismiss() } catch (_: Throwable) {}
  }

  private fun showNow(displayId: Int?): Boolean {
    val activity = appContext.currentActivity ?: return false
    val displays = secondaryDisplays()
    val display = displays.firstOrNull { it.displayId == displayId } ?: displays.firstOrNull() ?: return false
    if (presentation?.isShowing == true && presentation?.display?.displayId == display.displayId) return true
    hideNow()
    val host = (activity.application as? ReactApplication)?.reactHost ?: return false
    val p = Presentation(activity, display)
    // React วัด layout ด้วยความหนาแน่นจอหลัก (ค่ากลางของทั้งแอป) — ให้จอที่สองวาดด้วยค่าเดียวกัน
    // ไม่งั้นตัวอักษรล้น/ถูกตัด เมื่อ DPI จอสองต่างจากจอหลัก
    val config = Configuration(p.context.resources.configuration).apply { densityDpi = activity.resources.configuration.densityDpi }
    val s = host.createSurface(p.context.createConfigurationContext(config), "CustomerDisplay", Bundle())
    val view = s.view ?: run { try { s.stop(); s.detach() } catch (_: Throwable) {}; return false }
    p.setContentView(view)
    p.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_FULLSCREEN)
    // เต็มจอที่สองเสมอ ไม่ขึ้นกับธีมไดอาล็อกของเครื่อง
    p.window?.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
    p.setOnDismissListener { if (presentation === p) { presentation = null; try { surface?.stop(); surface?.detach() } catch (_: Throwable) {}; surface = null; emitChange() } }
    presentation = p; surface = s
    // เปิดไม่สำเร็จต้องไม่ทิ้ง surface ค้าง (กิน RAM และรอบหน้าจะคิดว่ามีจออยู่)
    try { s.start(); p.show() } catch (e: Throwable) { hideNow(); throw e }
    return true
  }

  override fun definition() = ModuleDefinition {
    Name("CustomerDisplay")
    Events("onDisplaysChanged")

    OnCreate {
      val l = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) = emitChange()
        override fun onDisplayChanged(displayId: Int) = emitChange()
        override fun onDisplayRemoved(displayId: Int) {
          if (presentation?.display?.displayId == displayId) hideNow()
          emitChange()
        }
      }
      listener = l
      displayManager()?.registerDisplayListener(l, main)
    }

    OnDestroy {
      listener?.let { displayManager()?.unregisterDisplayListener(it) }
      listener = null
      main.post { hideNow() }
    }

    // Presentation ผูกกับ Activity — Activity ถูกทำลาย (แต่ JS ยังอยู่) ต้องปิดก่อน ไม่งั้น window leak
    OnActivityDestroys { hideNow(); emitChange() }
    // กลับมาหน้าแอป: แจ้ง JS ให้เปิดจอลูกค้าใหม่ถ้ายังมีจอที่สองแต่ไม่ได้แสดง
    OnActivityEntersForeground { emitChange() }

    Function("displays") { secondaryDisplays().map(::describe) }

    Function("isShowing") { presentation?.isShowing == true }

    AsyncFunction("show") { displayId: Int?, promise: Promise ->
      // แจ้งเปลี่ยนเฉพาะตอนเปิดได้ — ถ้าแจ้งตอนเปิดไม่ได้ JS จะสั่งเปิดซ้ำวนไม่จบ
      try { val shown = showNow(displayId); promise.resolve(shown); if (shown) emitChange() } catch (e: Throwable) { promise.reject("E_CUSTOMER_DISPLAY", e.message ?: "show failed", e) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("hide") { promise: Promise ->
      hideNow(); promise.resolve(null); emitChange()
    }.runOnQueue(Queues.MAIN)
  }
}
