using System.Runtime.InteropServices;
using System.Runtime.Versioning;

namespace StoreOS.Printing;

/// <summary>ช่องทางเขียนไบต์ดิบเข้าคิวเครื่องพิมพ์ของ Windows — แยก interface ไว้ให้เทสต์ใช้ของปลอม</summary>
public interface IUsbSpooler
{
    IReadOnlyList<UsbPrinterInfo> ListPrinters();
    /// <summary>BytesSent = 0 ⇒ ยังไม่มีอะไรเข้าคิว ลองใหม่ได้ปลอดภัย</summary>
    TransportResult WriteRaw(string printerName, ReadOnlyMemory<byte> data, string documentName);
}

/// <summary>
/// พิมพ์ RAW ผ่าน winspool.drv (OpenPrinter → StartDocPrinter "RAW" → WritePrinter → EndDocPrinter)
/// เหตุที่ต้องผ่าน spooler: บน Windows ไดรเวอร์ usbprint.sys ยึดอุปกรณ์ไว้ เบราว์เซอร์ใช้ WebUSB ไม่ได้
///
/// spooler รับงานเข้าคิวได้แม้เครื่องพิมพ์ถอดสายอยู่ (แล้วค่อยพิมพ์ออกเมื่อเสียบใหม่ = ใบโผล่ทีหลัง)
/// จึงเช็กสถานะออฟไลน์ก่อน และหลังส่งรอดูงานออกจากคิวสั้น ๆ — งานค้างพร้อมสถานะผิดปกติ = unknown
/// (ห้ามพิมพ์ซ้ำอัตโนมัติ เพราะอาจออกกระดาษเมื่อเครื่องพร้อม)
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsSpooler : IUsbSpooler
{
    /// <summary>
    /// รอดูงานออกจากคิวหลังส่ง (ทำงานบน Task.Run ของคิวพิมพ์ — ทีละงานต่อเครื่องพิมพ์ จึงกิน thread ไม่เกินจำนวนเครื่อง)
    /// ครบเวลาแล้วงานยังอยู่: กำลัง spool/พิมพ์ = ถือว่าพิมพ์อยู่ (ใบยาว/เครื่องช้า), ไม่ได้ทำงาน = ค้าง (unknown)
    /// </summary>
    public TimeSpan JobWatch { get; init; } = TimeSpan.FromSeconds(5);

    public IReadOnlyList<UsbPrinterInfo> ListPrinters()
    {
        const int Level = 2;
        const uint Flags = PRINTER_ENUM_LOCAL;
        EnumPrinters(Flags, null, Level, IntPtr.Zero, 0, out var needed, out _);
        if (needed == 0) return [];
        var buffer = Marshal.AllocHGlobal((int)needed);
        try
        {
            if (!EnumPrinters(Flags, null, Level, buffer, needed, out _, out var count)) return [];
            var size = Marshal.SizeOf<PRINTER_INFO_2>();
            var result = new List<UsbPrinterInfo>((int)count);
            for (var i = 0; i < count; i++)
            {
                var info = Marshal.PtrToStructure<PRINTER_INFO_2>(buffer + i * size);
                var name = Marshal.PtrToStringUni(info.pPrinterName) ?? "";
                var port = Marshal.PtrToStringUni(info.pPortName) ?? "";
                // คิวที่ถูกหยุดชั่วคราว (Pause printing) รับงานแต่ไม่พิมพ์ — นับเป็นใช้ไม่ได้เหมือนออฟไลน์
                var offline = (info.Attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE) != 0
                    || (info.Status & (PRINTER_STATUS_OFFLINE | PRINTER_STATUS_PAUSED)) != 0;
                if (name.Length > 0) result.Add(new UsbPrinterInfo(name, port, offline));
            }
            return result;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    public TransportResult WriteRaw(string printerName, ReadOnlyMemory<byte> data, string documentName)
    {
        var started = DateTime.UtcNow;
        TimeSpan Elapsed() => DateTime.UtcNow - started;
        if (!OpenPrinter(printerName, out var handle, IntPtr.Zero))
        {
            return new(false, 0, $"เปิดเครื่องพิมพ์ \"{printerName}\" ไม่ได้ ({Marshal.GetLastWin32Error()})", Elapsed());
        }
        try
        {
            var doc = new DOC_INFO_1 { pDocName = documentName, pOutputFile = null, pDataType = "RAW" };
            var jobId = StartDocPrinter(handle, 1, ref doc);
            if (jobId == 0) return new(false, 0, $"เริ่มงานพิมพ์ไม่ได้ ({Marshal.GetLastWin32Error()})", Elapsed());
            var bytes = data.ToArray();
            var written = 0;
            bool ok;
            var unmanaged = Marshal.AllocHGlobal(bytes.Length);
            try
            {
                Marshal.Copy(bytes, 0, unmanaged, bytes.Length);
                ok = StartPagePrinter(handle);
                if (ok) ok = WritePrinter(handle, unmanaged, bytes.Length, out written);
            }
            finally
            {
                Marshal.FreeHGlobal(unmanaged);
            }
            if (written <= 0)
            {
                // ยังไม่มีข้อมูลเข้าคิว — ยกเลิกงานเปล่าทิ้ง ลองใหม่ได้ (เก็บรหัส error ก่อน AbortPrinter ทับ)
                var writeError = Marshal.GetLastWin32Error();
                AbortPrinter(handle);
                return new(false, 0, $"ส่งข้อมูลเข้าคิวเครื่องพิมพ์ไม่ได้ ({writeError})", Elapsed());
            }
            EndPagePrinter(handle);
            var ended = EndDocPrinter(handle);
            if (!ok || written < bytes.Length) return new(false, written, $"ส่งเข้าคิวได้ {written}/{bytes.Length} ไบต์", Elapsed());
            if (!ended) return new(false, written, "ปิดงานพิมพ์ใน Windows ไม่สำเร็จ", Elapsed());
            var stuck = WatchJob(handle, jobId);
            return stuck is null ? new(true, written, null, Elapsed()) : new(false, written, stuck, Elapsed());
        }
        finally
        {
            ClosePrinter(handle);
        }
    }

    private const string StuckMessage =
        "งานค้างในคิวเครื่องพิมพ์ของ Windows (เครื่องพิมพ์ออฟไลน์/หยุดชั่วคราว/กระดาษหมด/สายหลุด) — ตรวจเครื่องพิมพ์ งานอาจพิมพ์ออกเองเมื่อเครื่องพร้อม อย่าเพิ่งกดพิมพ์ซ้ำ";

    /// <summary>
    /// null = งานออกจากคิวแล้ว หรือครบเวลาแต่ Windows ยังรายงานว่ากำลังพิมพ์อยู่ (ใบยาว/เครื่องช้า)
    /// ครบเวลาแล้วงานยังค้างโดยไม่ได้กำลังพิมพ์ (เช่น status 0 = คิวถูกพักหลัง spool เสร็จ) = ค้าง ไม่ใช่สำเร็จ
    /// </summary>
    private string? WatchJob(IntPtr handle, int jobId)
    {
        var deadline = DateTime.UtcNow + JobWatch;
        uint? status = null;
        while (DateTime.UtcNow < deadline)
        {
            status = JobStatus(handle, jobId);
            if (status is null) return null; // ออกจากคิวแล้ว = ส่งถึงเครื่องพิมพ์
            if ((status.Value & JOB_STATUS_PROBLEM) != 0) return StuckMessage;
            Thread.Sleep(250);
        }
        return status is uint last && (last & JOB_STATUS_ACTIVE) != 0 ? null : StuckMessage;
    }

    private static uint? JobStatus(IntPtr handle, int jobId)
    {
        GetJob(handle, (uint)jobId, 1, IntPtr.Zero, 0, out var needed);
        if (needed == 0) return null;
        var buffer = Marshal.AllocHGlobal((int)needed);
        try
        {
            if (!GetJob(handle, (uint)jobId, 1, buffer, needed, out _)) return null;
            return Marshal.PtrToStructure<JOB_INFO_1>(buffer).Status;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    private const uint PRINTER_ENUM_LOCAL = 0x2;
    private const uint PRINTER_ATTRIBUTE_WORK_OFFLINE = 0x400;
    private const uint PRINTER_STATUS_PAUSED = 0x1;
    private const uint PRINTER_STATUS_OFFLINE = 0x80;
    // PAUSED | ERROR | OFFLINE | PAPEROUT | BLOCKED_DEVQ | USER_INTERVENTION
    private const uint JOB_STATUS_PROBLEM = 0x1 | 0x2 | 0x20 | 0x40 | 0x200 | 0x10000;
    // SPOOLING | PRINTING | PRINTED — Windows ยังทำงานกับงานนี้อยู่
    private const uint JOB_STATUS_ACTIVE = 0x8 | 0x10 | 0x80;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DOC_INFO_1
    {
        public string? pDocName;
        public string? pOutputFile;
        public string? pDataType;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PRINTER_INFO_2
    {
        public IntPtr pServerName, pPrinterName, pShareName, pPortName, pDriverName, pComment, pLocation, pDevMode,
            pSepFile, pPrintProcessor, pDatatype, pParameters, pSecurityDescriptor;
        public uint Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status, cJobs, AveragePPM;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JOB_INFO_1
    {
        public uint JobId;
        public IntPtr pPrinterName, pMachineName, pUserName, pDocument, pDatatype, pStatus;
        public uint Status, Priority, Position, TotalPages, PagesPrinted;
        public SYSTEMTIME Submitted;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SYSTEMTIME
    {
        public ushort wYear, wMonth, wDayOfWeek, wDay, wHour, wMinute, wSecond, wMilliseconds;
    }

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "EnumPrintersW")]
    private static extern bool EnumPrinters(uint flags, string? name, uint level, IntPtr buffer, uint size, out uint needed, out uint returned);

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "OpenPrinterW")]
    private static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool ClosePrinter(IntPtr handle);

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "StartDocPrinterW")]
    private static extern int StartDocPrinter(IntPtr handle, int level, ref DOC_INFO_1 doc);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndDocPrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool AbortPrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool StartPagePrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndPagePrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool WritePrinter(IntPtr handle, IntPtr buffer, int count, out int written);

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "GetJobW")]
    private static extern bool GetJob(IntPtr handle, uint jobId, uint level, IntPtr buffer, uint size, out uint needed);
}
