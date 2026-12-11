using System.Collections.Concurrent;

namespace StoreOS.Printing;

public sealed record DirectPrintJob(
    string JobId,
    string? PrinterId,
    string Host,
    int Port,
    byte[] Bytes,
    string Kind,
    string? Label,
    /// <summary>"ip" = TCP ตรง / "usb" = คิวเครื่องพิมพ์ของ Windows (RAW)</summary>
    string Target = "ip",
    /// <summary>ชื่อเครื่องพิมพ์ใน Windows ที่ร้านผูกไว้ — null = ตรวจจับเอง (เครื่องพิมพ์ USB เครื่องเดียว)</summary>
    string? UsbName = null,
    /// <summary>false = ห้ามเดาเครื่องให้ (ร้านตั้งให้เลือกเอง)</summary>
    bool UsbAuto = true)
{
    public bool IsUsb => Target == "usb";
}

/// <summary>
/// outcome: printed | failed (ยังไม่ได้ส่งอะไรเลย — กดพิมพ์ซ้ำได้ปลอดภัย) |
/// unknown (ส่งไปแล้วบางส่วนแล้วหลุด — อาจออกกระดาษแล้ว ห้ามพิมพ์ซ้ำอัตโนมัติ)
/// ความหมายเดียวกับ classifyPrintOutcome ของ Print Hub
/// </summary>
public sealed record DirectPrintResult(
    string JobId,
    string Outcome,
    string? Error,
    int Attempts,
    long ElapsedMs,
    int Bytes,
    /// <summary>เครื่องที่พิมพ์จริง เช่น "USB: XP-58" — ให้หน้าเว็บบอกพนักงานได้ว่าออกที่ไหน</summary>
    string? Device = null);

public sealed record PrintHistoryEntry(
    DateTimeOffset At,
    string JobId,
    string Kind,
    string? Label,
    string Target,
    string Outcome,
    string? Error,
    int Attempts,
    long ElapsedMs,
    int Bytes);

public sealed class DirectPrintQueueOptions
{
    /// <summary>หน่วงก่อนลองใหม่ (ลองได้เฉพาะตอนยังไม่ได้ส่งข้อมูลเลย) — 3 ครั้งรวมครั้งแรก = 1 + 2 ครั้ง</summary>
    public IReadOnlyList<TimeSpan> RetryDelays { get; init; } = [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5)];
    public int HistoryLimit { get; init; } = 50;
    /// <summary>เฉพาะเทสต์ที่ใช้เซิร์ฟเวอร์ปลอมบน loopback</summary>
    internal bool AllowLoopbackForTests { get; init; }
}

/// <summary>
/// คิวพิมพ์ในเครื่อง — พิมพ์ทีละงานต่อเครื่องพิมพ์ (เครื่องพิมพ์ใบเสร็จรับพร้อมกันไม่ไหว)
/// เครื่องพิมพ์ต่างเครื่องพิมพ์ขนานกันได้ (ใบเสร็จ + ตั๋วครัว)
/// </summary>
public sealed class DirectPrintQueue(IPrintTransport transport, DirectPrintQueueOptions? options = null, IUsbSpooler? usb = null)
{
    public bool SupportsUsb => usb is not null;

    /// <summary>รายชื่อเครื่องพิมพ์ใน Windows (สำหรับหน้าตั้งค่า) — ไม่มี spooler = ว่าง</summary>
    public IReadOnlyList<UsbPrinterInfo> ListUsbPrinters() => usb?.ListPrinters() ?? [];

    private readonly DirectPrintQueueOptions _options = options ?? new DirectPrintQueueOptions();
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _locks = new(StringComparer.Ordinal);
    private readonly LinkedList<PrintHistoryEntry> _history = new();
    private readonly object _historyGate = new();

    public event Action<PrintHistoryEntry>? Completed;

    public IReadOnlyList<PrintHistoryEntry> History()
    {
        lock (_historyGate) return _history.ToList();
    }

    public async Task<DirectPrintResult> PrintAsync(DirectPrintJob job, CancellationToken cancellationToken = default)
    {
        if (job.IsUsb) return await PrintUsbAsync(job, cancellationToken).ConfigureAwait(false);
        var rejected = Validate(job);
        if (rejected is not null) return Record(job, new DirectPrintResult(job.JobId, "failed", rejected, 0, 0, job.Bytes.Length));

        var gate = _locks.GetOrAdd($"{job.Host}:{job.Port}", _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var started = DateTime.UtcNow;
            TransportResult last = new(false, 0, "ยังไม่ได้ส่ง", TimeSpan.Zero);
            var attempts = 0;
            for (var i = 0; i <= _options.RetryDelays.Count; i++)
            {
                attempts++;
                last = await transport.SendAsync(job.Host, job.Port, job.Bytes, cancellationToken).ConfigureAwait(false);
                if (last.Ok) break;
                // ส่งไปแล้วบางส่วน = อาจออกกระดาษครึ่งใบแล้ว ลองใหม่จะได้ใบซ้ำ → หยุดและบอกว่าไม่แน่ใจ
                if (last.BytesSent > 0) break;
                if (i < _options.RetryDelays.Count)
                {
                    await Task.Delay(_options.RetryDelays[i], cancellationToken).ConfigureAwait(false);
                }
            }
            var elapsed = (long)(DateTime.UtcNow - started).TotalMilliseconds;
            var outcome = last.Ok ? "printed" : last.BytesSent > 0 ? "unknown" : "failed";
            return Record(job, new DirectPrintResult(job.JobId, outcome, last.Ok ? null : last.Error, attempts, elapsed, job.Bytes.Length));
        }
        finally
        {
            gate.Release();
        }
    }

    private async Task<DirectPrintResult> PrintUsbAsync(DirectPrintJob job, CancellationToken cancellationToken)
    {
        if (usb is null) return Record(job, Fail(job, "เครื่องนี้พิมพ์ USB ไม่ได้"), "USB");
        if (job.Bytes.Length == 0) return Record(job, Fail(job, "งานพิมพ์ว่าง"), "USB");
        if (job.Bytes.Length > PrinterHostPolicy.MaxJobBytes) return Record(job, Fail(job, "งานพิมพ์ใหญ่เกิน 256KB"), "USB");

        var started = DateTime.UtcNow;
        var choice = UsbPrinterSelector.Select(await Task.Run(usb.ListPrinters, cancellationToken).ConfigureAwait(false), job.UsbName, job.UsbAuto);
        if (choice.Printer is null)
        {
            return Record(job, Fail(job, UsbPrinterSelector.Describe(choice.Reason, job.UsbName)), "USB");
        }
        var printer = choice.Printer;
        var device = $"USB: {printer.Name}";
        // spooler รับงานเข้าคิวได้แม้เครื่องถอดสาย แล้วพิมพ์ออกทีหลัง — ออฟไลน์ = ไม่ส่ง (ลองใหม่ได้ปลอดภัย)
        if (printer.Offline)
        {
            return Record(job, Fail(job, $"เครื่องพิมพ์ \"{printer.Name}\" ออฟไลน์หรือหยุดชั่วคราวใน Windows — ตรวจสาย USB/เปิดเครื่อง/กด Resume ในคิวเครื่องพิมพ์ แล้วลองใหม่"), device);
        }

        var gate = _locks.GetOrAdd($"usb:{printer.Name}", _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            TransportResult last = new(false, 0, "ยังไม่ได้ส่ง", TimeSpan.Zero);
            var attempts = 0;
            var document = $"StoreOS {job.Kind} {job.Label ?? job.JobId}";
            for (var i = 0; i <= _options.RetryDelays.Count; i++)
            {
                attempts++;
                last = await Task.Run(() => usb.WriteRaw(printer.Name, job.Bytes, document), cancellationToken).ConfigureAwait(false);
                if (last.Ok || last.BytesSent > 0) break; // เข้าคิวไปแล้วบางส่วน = ห้ามส่งซ้ำ
                if (i < _options.RetryDelays.Count) await Task.Delay(_options.RetryDelays[i], cancellationToken).ConfigureAwait(false);
            }
            var elapsed = (long)(DateTime.UtcNow - started).TotalMilliseconds;
            var outcome = last.Ok ? "printed" : last.BytesSent > 0 ? "unknown" : "failed";
            return Record(job, new DirectPrintResult(job.JobId, outcome, last.Ok ? null : last.Error, attempts, elapsed, job.Bytes.Length, device), device);
        }
        finally
        {
            gate.Release();
        }
    }

    private static DirectPrintResult Fail(DirectPrintJob job, string error) =>
        new(job.JobId, "failed", error, 0, 0, job.Bytes.Length);

    private string? Validate(DirectPrintJob job)
    {
        // เทสต์ใช้เซิร์ฟเวอร์ปลอมบน loopback พอร์ตสุ่ม — โปรแกรมจริงไม่เปิดทางนี้
        var testLoopback = _options.AllowLoopbackForTests && PrinterHostPolicy.IsLoopback(job.Host);
        if (!testLoopback && !PrinterHostPolicy.IsAllowedHost(job.Host)) return "IP เครื่องพิมพ์ต้องเป็นวง LAN ในร้าน (เช่น 192.168.x.x)";
        if (!testLoopback && !PrinterHostPolicy.IsAllowedPort(job.Port)) return "พอร์ตเครื่องพิมพ์ต้องอยู่ระหว่าง 9100–9109";
        if (job.Bytes.Length == 0) return "งานพิมพ์ว่าง";
        if (job.Bytes.Length > PrinterHostPolicy.MaxJobBytes) return "งานพิมพ์ใหญ่เกิน 256KB";
        return null;
    }

    private DirectPrintResult Record(DirectPrintJob job, DirectPrintResult result, string? target = null)
    {
        var entry = new PrintHistoryEntry(
            DateTimeOffset.Now, job.JobId, job.Kind, job.Label, target ?? $"{job.Host}:{job.Port}",
            result.Outcome, result.Error, result.Attempts, result.ElapsedMs, result.Bytes);
        lock (_historyGate)
        {
            _history.AddFirst(entry);
            while (_history.Count > _options.HistoryLimit) _history.RemoveLast();
        }
        Completed?.Invoke(entry);
        return result;
    }
}
