package expo.modules.posdevice

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/**
 * งานที่เครื่อง POS CPU ช้า (เช่น SUNMI T2) ทำใน JS ไม่ไหว + เสียงของเครื่อง
 * - raster: ภาพใบพิมพ์ → ESC/POS ผลต้องตรงกับ src/domain/raster.ts ทุกไบต์ (แก้ที่ไหนต้องแก้ทั้งสองที่)
 * - volume: ระดับเสียงสื่อ (เพลง) ของเครื่อง
 */
class PosDeviceModule : Module() {
  private val audio: AudioManager?
    get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  @Suppress("DEPRECATION")
  private fun volume(): Map<String, Any>? = audio?.let {
    mapOf(
      "level" to it.getStreamVolume(AudioManager.STREAM_MUSIC),
      "max" to it.getStreamMaxVolume(AudioManager.STREAM_MUSIC),
      "bluetooth" to it.isBluetoothA2dpOn,
    )
  }

  override fun definition() = ModuleDefinition {
    Name("PosDevice")

    Function("volume") { volume() }

    Function("setVolume") { level: Int ->
      audio?.let {
        val safe = level.coerceIn(0, it.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
        // โหมดห้ามรบกวนบางเครื่องไม่ให้เปลี่ยนเสียง: คงระดับเดิม หน้าจอจะแสดงค่าจริงที่อ่านได้
        try { it.setStreamVolume(AudioManager.STREAM_MUSIC, safe, AudioManager.FLAG_SHOW_UI) } catch (_: SecurityException) { }
      }
      volume()
    }

    // ทำงานนอก JS และนอก main thread
    AsyncFunction("raster") { uri: String, dots: Int, cut: Boolean -> raster(uri, dots, cut) }
  }

  private fun raster(uri: String, dots: Int, cut: Boolean): ByteArray {
    val path = Uri.parse(uri).path ?: throw CodedException("ERR_RASTER", "ไม่พบภาพใบพิมพ์", null)
    val source = BitmapFactory.decodeFile(path) ?: throw CodedException("ERR_RASTER", "เปิดภาพใบพิมพ์ไม่ได้", null)
    // ขนาดไม่ตรง = ให้ JS จัดการเอง (ย่อภาพด้วยวิธีเดิม)
    if (source.width != dots || dots < 1 || dots > 832 || source.height > 10_000) { source.recycle(); throw CodedException("ERR_RASTER", "ขนาดภาพใบพิมพ์ไม่ตรง", null) }
    try { return escPos(source, cut) } finally { source.recycle() }
  }

  private fun escPos(image: Bitmap, cut: Boolean): ByteArray {
    val width = image.width; val height = image.height
    val stride = (width + 7) / 8
    val rows = ByteArray(stride * height)
    val blank = BooleanArray(height) { true }
    val line = IntArray(width)
    for (y in 0 until height) {
      image.getPixels(line, 0, width, 0, y, width, 1)
      for (x in 0 until width) {
        val p = line[x]
        val alpha = Color.alpha(p) / 255.0
        val gray = .299 * Color.red(p) + .587 * Color.green(p) + .114 * Color.blue(p)
        if (gray * alpha + 255 * (1 - alpha) < INK_BELOW) {
          val at = y * stride + x / 8
          rows[at] = (rows[at].toInt() or (128 shr (x % 8))).toByte()
          blank[y] = false
        }
      }
    }
    if (blank.all { it }) throw CodedException("ERR_BLANK", "ภาพใบพิมพ์ว่างเปล่า", null)

    // ช่องขาวสั้นส่งเป็นจุดขาวจริง ช่องขาวยาวเท่านั้นที่ใช้คำสั่งป้อนกระดาษ
    val pixels = BooleanArray(height)
    var y = 0
    while (y < height) {
      var end = y
      while (end < height && blank[end] == blank[y]) end++
      if (!blank[y] || end - y <= INLINE_WHITE_MAX_DOTS) pixels.fill(true, y, end)
      y = end
    }
    val out = ByteArrayOutputStream(rows.size + 1024)
    fun put(vararg values: Int) { for (value in values) out.write(value) }
    put(27, 64)
    y = 0
    while (y < height) {
      var end = y
      while (end < height && pixels[end] == pixels[y]) end++
      if (!pixels[y]) {
        var left = end - y
        while (left > 0) { put(27, 74, minOf(255, left)); left -= 255 }
      } else {
        var start = y
        while (start < end) {
          val count = minOf(128, end - start)
          put(29, 118, 48, 0, stride and 255, stride shr 8, count and 255, count shr 8)
          out.write(rows, start * stride, count * stride)
          start += 128
        }
      }
      y = end
    }
    if (cut) put(29, 86, 66, CUT_MARGIN_DOTS, 29, 86, 1) else put(27, 74, TEAR_FEED_DOTS)
    return out.toByteArray()
  }

  private companion object {
    const val INK_BELOW = 160.0
    const val INLINE_WHITE_MAX_DOTS = 96
    const val CUT_MARGIN_DOTS = 24
    const val TEAR_FEED_DOTS = 120
  }
}
