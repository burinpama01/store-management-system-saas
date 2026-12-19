package expo.modules.orderalert

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.content.Context
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * ช่องแจ้งเตือนออเดอร์ใหม่ "storeos_orders" ที่เว็บส่ง FCM มา (channel_id + sound alert_new_order)
 * ต้องมีช่องนี้ในเครื่องก่อน push มาถึง ไม่งั้น Android ใช้ช่องสำรองของ FCM (เสียงปกติของเครื่อง)
 * Android ล็อกเสียงของช่องไว้หลังสร้าง → เปลี่ยนไฟล์เสียงในอนาคตต้องใช้ channel id ใหม่ทั้งแอปและเว็บ
 */
class OrderAlertModule : Module() {
  companion object {
    const val CHANNEL_ID = "storeos_orders"
    const val SOUND = "alert_new_order"
  }

  override fun definition() = ModuleDefinition {
    Name("OrderAlert")
    // สร้างตอนแอปเริ่ม (ซ้ำได้ ไม่มีผลถ้ามีอยู่แล้ว) — ผู้ใช้เปิดแอปอย่างน้อยครั้งแรกเพื่อลงทะเบียน token ก่อนเสมอ
    OnCreate { appContext.reactContext?.let { ensureChannel(it) } }
    Function("ensureChannel") { appContext.reactContext?.let { ensureChannel(it) } ?: false }
  }

  private fun ensureChannel(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return true
    val sound = Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${context.packageName}/raw/$SOUND")
    val channel = NotificationChannel(CHANNEL_ID, "ออเดอร์ใหม่", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "แจ้งเตือนออเดอร์ใหม่ (ออนไลน์ / QR / เดลิเวอรี) พร้อมเสียงเตือน"
      setSound(sound, AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build())
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 400, 200, 400)
    }
    manager.createNotificationChannel(channel)
    return true
  }
}
