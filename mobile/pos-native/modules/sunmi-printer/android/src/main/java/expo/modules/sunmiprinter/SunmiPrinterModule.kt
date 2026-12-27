package expo.modules.sunmiprinter

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.sunmi.peripheral.printer.InnerPrinterCallback
import com.sunmi.peripheral.printer.InnerPrinterManager
import com.sunmi.peripheral.printer.InnerResultCallback
import com.sunmi.peripheral.printer.SunmiPrinterService
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * เครื่องพิมพ์ในตัวของ SUNMI (T1/T2/V2 ฯลฯ) ผ่านบริการพิมพ์ของเครื่อง
 * ไม่ใช่ Bluetooth LE จึงไม่ขึ้นในรายการค้นหา Bluetooth ของแอป
 */
class SunmiPrinterModule : Module() {
  private var service: SunmiPrinterService? = null
  private var bound = false
  private val waiting = mutableListOf<(SunmiPrinterService?) -> Unit>()
  private val main = Handler(Looper.getMainLooper())

  private val connection = object : InnerPrinterCallback() {
    override fun onConnected(connected: SunmiPrinterService?) { main.post { service = connected; settle(connected) } }
    override fun onDisconnected() { main.post { service = null } }
  }

  private fun settle(result: SunmiPrinterService?) {
    val callbacks = waiting.toList(); waiting.clear()
    callbacks.forEach { it(result) }
  }

  /** ต้องเรียกบน main thread · คืน null ถ้าเครื่องนี้ไม่มีบริการพิมพ์ของ SUNMI */
  private fun withService(work: (SunmiPrinterService?) -> Unit) {
    service?.let { work(it); return }
    val context: Context = appContext.reactContext?.applicationContext ?: return work(null)
    var done = false
    val once = { result: SunmiPrinterService? -> if (!done) { done = true; work(result) } }
    val connecting = waiting.isNotEmpty()
    waiting.add(once)
    // มีคำสั่งก่อนหน้ากำลังเชื่อมต่ออยู่: รอผลเดียวกัน ห้ามตัดการเชื่อมต่อนั้นทิ้ง
    if (!connecting) {
      if (bound) unbind(context)
      bound = try { InnerPrinterManager.getInstance().bindService(context, connection) } catch (_: Exception) { false }
      if (!bound) { settle(null); return }
    }
    main.postDelayed({ if (waiting.remove(once)) once(null) }, BIND_TIMEOUT_MS)
  }

  private fun unbind(context: Context) {
    try { InnerPrinterManager.getInstance().unBindService(context, connection) } catch (_: Exception) { }
    bound = false; service = null
  }

  override fun definition() = ModuleDefinition {
    Name("SunmiPrinter")

    AsyncFunction("info") { promise: Promise ->
      withService { printer ->
        if (printer == null) { promise.resolve(null); return@withService }
        // บางรุ่นไม่รองรับคำสั่งถามสถานะ/ขนาดกระดาษ: คืน null แทน ไม่ถือว่าเครื่องเสีย
        val state = try { printer.updatePrinterState() } catch (_: Exception) { null }
        val paper = try { printer.printerPaper } catch (_: Exception) { null }
        promise.resolve(mapOf("state" to state, "paper" to paper))
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("print") { bytes: ByteArray, promise: Promise ->
      withService { printer ->
        if (printer == null) { promise.reject("ERR_SUNMI", "เชื่อมต่อเครื่องพิมพ์ในตัวไม่ได้", null); return@withService }
        send(printer, bytes, 0, promise)
      }
    }.runOnQueue(Queues.MAIN)

    OnDestroy { appContext.reactContext?.applicationContext?.let { if (bound) unbind(it) } }
  }

  /** ส่งทีละก้อน (Binder รับได้ราว 1 MB ต่อครั้ง) ก้อนถัดไปรอผลก้อนก่อน ไม่ส่งซ้ำเอง */
  private fun send(printer: SunmiPrinterService, bytes: ByteArray, from: Int, promise: Promise) {
    if (from >= bytes.size) { promise.resolve(null); return }
    val to = minOf(from + CHUNK_BYTES, bytes.size)
    var done = false
    val finish = { error: String? -> main.post {
      if (!done) { done = true; if (error == null) send(printer, bytes, to, promise) else promise.reject("ERR_SUNMI", error, null) }
    } }
    main.postDelayed({ finish("เครื่องพิมพ์ในตัวไม่ตอบกลับ") }, SEND_TIMEOUT_MS)
    try {
      printer.sendRAWData(bytes.copyOfRange(from, to), object : InnerResultCallback() {
        override fun onRunResult(isSuccess: Boolean) { finish(if (isSuccess) null else "เครื่องพิมพ์ในตัวไม่รับงานพิมพ์") }
        override fun onReturnString(result: String?) { }
        override fun onRaiseException(code: Int, msg: String?) { finish("เครื่องพิมพ์ในตัวแจ้งข้อผิดพลาด $code ${msg ?: ""}".trim()) }
        override fun onPrintResult(code: Int, msg: String?) { }
      })
    } catch (error: Exception) { finish(error.message ?: "ส่งงานไปเครื่องพิมพ์ในตัวไม่สำเร็จ") }
  }

  companion object {
    private const val CHUNK_BYTES = 256 * 1024
    private const val BIND_TIMEOUT_MS = 5_000L
    private const val SEND_TIMEOUT_MS = 30_000L
  }
}
