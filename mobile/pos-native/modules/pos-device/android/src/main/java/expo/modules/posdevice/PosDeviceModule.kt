package expo.modules.posdevice

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

/**
 * งานที่เครื่อง POS CPU ช้า (เช่น SUNMI T2) ทำใน JS ไม่ไหว + เสียงของเครื่อง
 * - raster: ภาพใบพิมพ์ → ESC/POS ผลต้องตรงกับ src/domain/raster.ts ทุกไบต์ (แก้ที่ไหนต้องแก้ทั้งสองที่)
 * - thumb: รูปเมนูย่อเก็บเป็นไฟล์ใน cache ของแอป (ชื่อไฟล์จาก URL)
 * - volume: ระดับเสียงสื่อ (เพลง) ของเครื่อง
 */
class PosDeviceModule : Module() {
  private val audio: AudioManager?
    get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  // แยกคิวจากงานพิมพ์: เน็ตช้าตอนโหลดรูปต้องไม่ทำให้ใบเสร็จรอ
  private val images = Executors.newFixedThreadPool(2)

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

    AsyncFunction("thumb") { url: String, promise: Promise ->
      images.execute {
        try { promise.resolve(Uri.fromFile(thumb(url)).toString()) }
        catch (error: Throwable) { promise.reject(CodedException("ERR_THUMB", "เก็บรูปเมนูไม่ได้", error)) }
      }
    }

    OnDestroy { images.shutdown() }
  }

  private fun thumb(url: String): File {
    require(url.startsWith("https://"))
    val folder = File(appContext.cacheDirectory, "menu-thumbs").apply { mkdirs() }
    val name = MessageDigest.getInstance("SHA-256").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }
    val file = File(folder, "$name.img")
    if (file.length() > 0) { file.setLastModified(System.currentTimeMillis()); return file }
    val small = shrink(download(url))
    try {
      // เขียนไฟล์ชั่วคราวก่อน: แอปถูกปิดกลางทางต้องไม่เหลือรูปครึ่งใบ
      val draft = File(folder, "${UUID.randomUUID()}.tmp")
      try {
        draft.outputStream().use { small.compress(if (small.hasAlpha()) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, 85, it) }
        check(draft.renameTo(file))
      } finally { draft.delete() }
    } finally { small.recycle() }
    val saved = folder.listFiles().orEmpty()
    if (saved.size > THUMB_MAX_FILES) saved.sortedBy { it.lastModified() }.take(saved.size - THUMB_MAX_FILES + 50).forEach { it.delete() }
    return file
  }

  private fun download(url: String): ByteArray {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 10_000; connection.readTimeout = 15_000
    try {
      check(connection.responseCode == 200)
      val out = ByteArrayOutputStream(); val buffer = ByteArray(16_384)
      connection.inputStream.use { input ->
        while (true) {
          val count = input.read(buffer); if (count < 0) break
          out.write(buffer, 0, count); check(out.size() <= THUMB_MAX_BYTES)
        }
      }
      return out.toByteArray()
    } finally { connection.disconnect() }
  }

  private fun shrink(bytes: ByteArray): Bitmap {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    check(options.outWidth > 0 && options.outHeight > 0)
    var sample = 1
    while (minOf(options.outWidth, options.outHeight) / (sample * 2) >= THUMB_SIDE) sample *= 2
    val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: error("decode")
    val scale = THUMB_SIDE.toFloat() / minOf(image.width, image.height)
    if (scale >= 1f) return image
    val small = Bitmap.createScaledBitmap(image, maxOf(1, (image.width * scale).toInt()), maxOf(1, (image.height * scale).toInt()), true)
    if (small !== image) image.recycle()
    return small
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
    const val THUMB_SIDE = 400
    const val THUMB_MAX_FILES = 600
    const val THUMB_MAX_BYTES = 15_000_000
    const val INK_BELOW = 160.0
    const val INLINE_WHITE_MAX_DOTS = 96
    const val CUT_MARGIN_DOTS = 24
    const val TEAR_FEED_DOTS = 120
  }
}
