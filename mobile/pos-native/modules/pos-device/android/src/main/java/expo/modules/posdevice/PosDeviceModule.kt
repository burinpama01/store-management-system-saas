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
    val source = try { if (path.endsWith(".raw")) rawImage(File(path)) else pngImage(path) } catch (error: Exception) { throw CodedException("ERR_RASTER", "เปิดภาพใบพิมพ์ไม่ได้", error) }
    if (dots < 1 || dots > 832 || source.width < dots || source.height > 40_000) throw CodedException("ERR_RASTER", "ขนาดภาพใบพิมพ์ไม่ตรง", null)
    val fitted = fit(source, dots)
    if (fitted.height < 1 || fitted.height > 10_000) throw CodedException("ERR_RASTER", "ใบพิมพ์ยาวเกินไป", null)
    return escPos(fitted, cut)
  }

  /** ภาพขาวเทาบนพื้นขาว อ่านทีละแถว (0 = ดำ 255 = ขาว) */
  private class Gray(val width: Int, val height: Int, val row: (Int, DoubleArray) -> Unit)

  private fun pngImage(path: String): Gray {
    val image = BitmapFactory.decodeFile(path) ?: error("decode")
    val width = image.width; val height = image.height
    val pixels = IntArray(width * height)
    try { image.getPixels(pixels, 0, width, 0, 0, width, height) } finally { image.recycle() }
    return Gray(width, height) { y, out ->
      for (x in 0 until width) {
        val p = pixels[y * width + x]
        out[x] = if (p == Color.WHITE) 255.0 else {
          val alpha = Color.alpha(p) / 255.0
          (.299 * Color.red(p) + .587 * Color.green(p) + .114 * Color.blue(p)) * alpha + 255 * (1 - alpha)
        }
      }
    }
  }

  /** ไฟล์ raw ของ react-native-view-shot: "กว้าง:สูง|" ตามด้วย RGBA (คูณ alpha มาแล้ว) — ไม่ต้องบีบ/คลาย PNG */
  private fun rawImage(file: File): Gray {
    check(file.length() <= RAW_MAX_BYTES)
    val bytes = file.readBytes()
    val bar = bytes.indexOf('|'.code.toByte()); check(bar in 3..20)
    val (width, height) = String(bytes, 0, bar, Charsets.US_ASCII).split(":").map { it.toInt() }
    val from = bar + 1
    check(width > 0 && height > 0 && bytes.size.toLong() - from == width.toLong() * height * 4)
    return Gray(width, height) { y, out ->
      var at = from + y * width * 4
      for (x in 0 until width) {
        val r = bytes[at].toInt() and 255; val g = bytes[at + 1].toInt() and 255; val b = bytes[at + 2].toInt() and 255; val a = bytes[at + 3].toInt() and 255
        out[x] = .299 * r + .587 * g + .114 * b + (255 - a)
        at += 4
      }
    }
  }

  /** จอความหนาแน่นไม่ใช่ 1 ได้ภาพกว้างกว่ากระดาษ: เฉลี่ยพื้นที่ลงมา ผลเดียวกับ fitToPrinterWidth ใน raster.ts */
  private fun fit(source: Gray, dots: Int): Gray {
    if (source.width == dots) return source
    val ratio = source.width.toDouble() / dots
    val outHeight = maxOf(1, Math.round(source.height / ratio).toInt())
    val yRatio = source.height.toDouble() / outHeight
    val left = IntArray(dots) { Math.floor(it * ratio).toInt() }
    val right = IntArray(dots) { maxOf(left[it] + 1, minOf(source.width, Math.floor((it + 1) * ratio).toInt())) }
    val line = DoubleArray(source.width)
    return Gray(dots, outHeight) { oy, out ->
      val y0 = Math.floor(oy * yRatio).toInt(); val y1 = maxOf(y0 + 1, minOf(source.height, Math.floor((oy + 1) * yRatio).toInt()))
      java.util.Arrays.fill(out, 0, dots, 0.0)
      for (y in y0 until y1) { source.row(y, line); for (x in 0 until dots) for (sx in left[x] until right[x]) out[x] += line[sx] }
      for (x in 0 until dots) out[x] = Math.round(out[x] / ((y1 - y0) * (right[x] - left[x]))).toDouble()
    }
  }

  private fun escPos(image: Gray, cut: Boolean): ByteArray {
    val width = image.width; val height = image.height
    val stride = (width + 7) / 8
    val rows = ByteArray(stride * height)
    val blank = BooleanArray(height) { true }
    val line = DoubleArray(width)
    for (y in 0 until height) {
      image.row(y, line)
      for (x in 0 until width) {
        if (line[x] < INK_BELOW) {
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
    const val RAW_MAX_BYTES = 64_000_000L
    const val INK_BELOW = 160.0
    const val INLINE_WHITE_MAX_DOTS = 96
    const val CUT_MARGIN_DOTS = 24
    const val TEAR_FEED_DOTS = 120
  }
}
