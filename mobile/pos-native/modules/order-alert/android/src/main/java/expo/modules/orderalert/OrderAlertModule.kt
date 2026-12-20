package expo.modules.orderalert

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * ช่องแจ้งเตือนออเดอร์ที่เว็บส่ง FCM มา (src/modules/notifications/push.ts)
 * - storeos_long_alert: ออเดอร์ออนไลน์ (หน้าเว็บสั่งออนไลน์) + ออเดอร์ QR → เสียง alert_long_order (≈29 วิ ไฟล์เดียวกับ AlertNewOrder.caf ของ iOS / แอป JDC; ดู LONG_SOUND)
 * - storeos_orders: ออเดอร์บุฟเฟต์ / เดลิเวอรีจากแพลตฟอร์ม → เสียงแจ้งเตือนปกติของเครื่อง (เสียงเดิม)
 * ต้องมีช่องในเครื่องก่อน push มาถึง ไม่งั้น Android ใช้ช่องสำรองของ FCM
 * Android ล็อกเสียงของช่องไว้หลังสร้าง → เปลี่ยนเสียงในอนาคตต้องใช้ channel id ใหม่ทั้งแอปและเว็บ
 */
class OrderAlertModule : Module() {
  companion object {
    const val LONG_CHANNEL_ID = "storeos_long_alert"
    const val ORDER_CHANNEL_ID = "storeos_orders"
    // ≈29 วิ ไฟล์เดียวกับ AlertNewOrder.caf ของ iOS (res/raw/alert_long_order.mp3 จาก plugins/with-order-alert-sound)
    const val LONG_SOUND = "alert_long_order"
  }

  override fun definition() = ModuleDefinition {
    Name("OrderAlert")
    // สร้างตอนแอปเริ่ม (ซ้ำได้ ไม่มีผลถ้ามีอยู่แล้ว) — ผู้ใช้เปิดแอปอย่างน้อยครั้งแรกเพื่อลงทะเบียน token ก่อนเสมอ
    OnCreate { appContext.reactContext?.let { ensureChannels(it) } }
    Function("ensureChannel") { appContext.reactContext?.let { ensureChannels(it) } ?: false }
  }

  private fun ensureChannels(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val long = Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${context.packageName}/raw/$LONG_SOUND")
    create(manager, LONG_CHANNEL_ID, "ออเดอร์ออนไลน์และ QR", "ออเดอร์จากหน้าเว็บสั่งออนไลน์ (ส่งถึงบ้าน/รับเอง) และออเดอร์ QR จากโต๊ะ พร้อมเสียงเตือนออเดอร์", long)
    create(manager, ORDER_CHANNEL_ID, "ออเดอร์อื่น ๆ", "ออเดอร์บุฟเฟต์ / เดลิเวอรีจากแพลตฟอร์ม",
      RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
    return true
  }

  private fun create(manager: NotificationManager, id: String, name: String, about: String, sound: Uri) {
    if (manager.getNotificationChannel(id) != null) return
    val channel = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
      description = about
      setSound(sound, AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build())
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 400, 200, 400)
    }
    manager.createNotificationChannel(channel)
  }
}
