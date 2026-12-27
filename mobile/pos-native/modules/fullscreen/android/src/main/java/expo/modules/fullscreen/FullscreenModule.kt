package expo.modules.fullscreen

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** ไม่มีฟังก์ชันให้ JS — มีไว้ให้ autolinking เห็นโมดูล งานจริงอยู่ใน FullscreenPackage */
class FullscreenModule : Module() {
  override fun definition() = ModuleDefinition { Name("Fullscreen") }
}
