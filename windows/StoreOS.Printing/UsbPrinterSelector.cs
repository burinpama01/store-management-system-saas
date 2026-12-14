using System.Text.RegularExpressions;

namespace StoreOS.Printing;

/// <summary>เครื่องพิมพ์ที่ติดตั้งใน Windows (คิวของ spooler)</summary>
public sealed record UsbPrinterInfo(string Name, string Port, bool Offline);

public sealed record UsbPrinterChoice(UsbPrinterInfo? Printer, string Reason);

/// <summary>
/// เลือกเครื่องพิมพ์ USB ปลายทาง — กฎเดียวกับ selectUsbPrinter ของ Print Hub (scripts/print-hub.mjs)
/// ขั้น identity (PnP) ของ Hub ยังไม่มีในโปรแกรมนี้ จึงเหลือ:
///   1 ชื่อที่ร้านผูกไว้ยังอยู่                  → legacy_name
///   2 ไม่ได้ผูก และพบเครื่องที่เข้าเกณฑ์ตัวเดียว → auto_single
///   3 หลายตัวกำกวม                            → ambiguous (ห้ามพิมพ์)
///   4 ไม่พบเลย                                → unavailable
/// ไม่มีการถอยไปใช้เครื่องพิมพ์เริ่มต้นของ Windows — ใบเสร็จที่หลุดไปเครื่อง A4/PDF คือความเสียหายที่ร้านไม่รู้ตัว
/// </summary>
public static partial class UsbPrinterSelector
{
    [GeneratedRegex("^(USB|DOT4|WSD)", RegexOptions.IgnoreCase)]
    private static partial Regex UsbPort();

    [GeneratedRegex("(POS|THERMAL|RECEIPT|58|80|XP-|XP_|TM-|RONGTA|RP\\d|PT-|GP-|ZJ-|SPRT|BIXOLON)", RegexOptions.IgnoreCase)]
    private static partial Regex ReceiptName();

    [GeneratedRegex("(FAX|OneNote|PDF|XPS|Scan|Fold|Send To|Any Printer)", RegexOptions.IgnoreCase)]
    private static partial Regex NonReceiptName();

    [GeneratedRegex("^(nul:|PORTPROMPT:|FILE:|SHRFAX|Microsoft\\.Office)", RegexOptions.IgnoreCase)]
    private static partial Regex VirtualPort();

    [GeneratedRegex("(LASER|DESKJET|OFFICEJET|INKJET|PIXMA|IMAGECLASS|ECOTANK|WORKFORCE|STYLUS|MFC-|DCP-|HL-|SMARTTANK|ENVY|INK TANK|L\\d{3,4}|G\\d{3,4} SERIES|CANON|BROTHER|HEWLETT|^HP |LEXMARK|RICOH|KYOCERA|XEROX|FUJI ?XEROX|KONICA|SHARP|PANTUM)", RegexOptions.IgnoreCase)]
    // ยี่ห้อเครื่องเอกสาร A4 (เพิ่มจาก Hub: เจอ "Canon E4500 series" หลุดเกณฑ์เดิมบนเครื่องทดสอบ) — EPSON ไม่ตัด เพราะมีซีรีส์ TM-
    private static partial Regex NonThermalName();

    [GeneratedRegex("^[\\p{L}\\p{M}\\p{N} _.\\-()#+/&,:]+$")]
    private static partial Regex SafeName();

    /// <summary>ชื่อจากเว็บเป็นข้อความอิสระ — รับเฉพาะตัวอักษรที่ปลอดภัย ไม่เกิน 128 ตัว (เหมือน normalizeWindowsPrinterName)</summary>
    public static string? NormalizeName(string? value)
    {
        var raw = value?.Trim();
        if (string.IsNullOrEmpty(raw) || raw.Length > 128) return null;
        return SafeName().IsMatch(raw) ? raw : null;
    }

    /// <summary>เข้าเกณฑ์เดาอัตโนมัติ: พอร์ต USB, ไม่ใช่เครื่องเสมือน, ไม่ใช่เครื่องเอกสาร A4</summary>
    public static bool IsAutoCandidate(UsbPrinterInfo printer) =>
        !string.IsNullOrEmpty(printer.Name)
        && UsbPort().IsMatch(printer.Port)
        && !NonReceiptName().IsMatch(printer.Name)
        && !VirtualPort().IsMatch(printer.Port)
        && !NonThermalName().IsMatch(printer.Name);

    /// <param name="allowAuto">false = ร้านตั้งให้เลือกเอง (manual/confirm_multi ของ Hub) — ไม่เดาเครื่องให้</param>
    public static UsbPrinterChoice Select(IReadOnlyList<UsbPrinterInfo> printers, string? boundName, bool allowAuto = true)
    {
        var list = printers.Where(p => !string.IsNullOrEmpty(p.Name)).ToList();
        if (list.Count == 0) return new(null, "unavailable");

        if (!string.IsNullOrEmpty(boundName))
        {
            var byName = list.FirstOrDefault(p => p.Name == boundName);
            if (byName is not null) return new(byName, "legacy_name");
            // ชื่อที่ผูกไว้หายไป (ย้ายพอร์ต/ลงไดรเวอร์ใหม่) → ไปต่อที่การเดาอัตโนมัติ แบบเดียวกับ Hub
        }
        if (!allowAuto) return new(null, string.IsNullOrEmpty(boundName) ? "manual_required" : "unavailable");

        var eligible = list.Where(IsAutoCandidate).ToList();
        if (eligible.Count == 0) return new(null, "unavailable");
        var online = eligible.Where(p => !p.Offline).ToList();
        var pool = online.Count > 0 ? online : eligible;
        if (pool.Count == 1) return new(pool[0], "auto_single");
        var receiptLike = pool.Where(p => ReceiptName().IsMatch(p.Name)).ToList();
        return receiptLike.Count == 1 ? new(receiptLike[0], "auto_single") : new(null, "ambiguous");
    }

    public static string Describe(string reason, string? boundName) => reason switch
    {
        "ambiguous" or "manual_required" => "พบเครื่องพิมพ์ USB หลายเครื่องหรือร้านตั้งให้เลือกเอง — เลือกชื่อเครื่องพิมพ์ในหน้าตั้งค่าเครื่องพิมพ์ก่อน",
        _ when !string.IsNullOrEmpty(boundName) => $"ไม่พบเครื่องพิมพ์ \"{boundName}\" ในเครื่องนี้ (ตรวจสาย USB / ติดตั้งไดรเวอร์แล้วหรือยัง)",
        _ => "ไม่พบเครื่องพิมพ์ USB ในเครื่องนี้ — เสียบสาย USB แล้วรอ Windows ติดตั้งไดรเวอร์ จากนั้นลองพิมพ์ใหม่",
    };
}
