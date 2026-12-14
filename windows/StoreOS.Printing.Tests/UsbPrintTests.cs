using StoreOS.Printing;
using Xunit;

namespace StoreOS.Printing.Tests;

public class UsbPrinterSelectorTests
{
    private static UsbPrinterInfo P(string name, string port = "USB001", bool offline = false) => new(name, port, offline);

    [Fact]
    public void PicksBoundNameEvenIfNotReceiptLike() =>
        Assert.Equal("Office A", UsbPrinterSelector.Select([P("Office A"), P("XP-58")], "Office A").Printer?.Name);

    [Fact]
    public void AutoPicksSingleUsbThermalAndSkipsVirtualOrA4()
    {
        var list = new[] { P("Microsoft Print to PDF", "PORTPROMPT:"), P("HP LaserJet", "USB002"), P("XP-58"), P("Fax", "SHRFAX:") };
        var choice = UsbPrinterSelector.Select(list, null);
        Assert.Equal("XP-58", choice.Printer?.Name);
        Assert.Equal("auto_single", choice.Reason);
    }

    [Fact]
    public void DocumentPrinterBrandsAreNeverAutoPicked() =>
        Assert.Null(UsbPrinterSelector.Select([P("Canon E4500 series", "USB004"), P("Brother DCP-T420W", "USB005")], null).Printer);

    [Fact]
    public void EpsonThermalStillAutoPicked() =>
        Assert.Equal("EPSON TM-T82III Receipt", UsbPrinterSelector.Select([P("EPSON TM-T82III Receipt")], null).Printer?.Name);

    [Fact]
    public void MissingBoundNameFallsBackToAutoLikeHub() =>
        Assert.Equal("XP-80", UsbPrinterSelector.Select([P("XP-80")], "XP-58 (old)").Printer?.Name);

    [Fact]
    public void ManualPolicyNeverAutoPicks()
    {
        Assert.Equal("manual_required", UsbPrinterSelector.Select([P("XP-58")], null, allowAuto: false).Reason);
        Assert.Null(UsbPrinterSelector.Select([P("XP-80")], "XP-58", allowAuto: false).Printer);
    }

    [Fact]
    public void TwoReceiptPrintersIsAmbiguousNeverGuess() =>
        Assert.Equal("ambiguous", UsbPrinterSelector.Select([P("XP-58"), P("TM-T82")], null).Reason);

    [Fact]
    public void NoUsbPrinterIsUnavailableNoWindowsDefaultFallback() =>
        Assert.Null(UsbPrinterSelector.Select([P("Network", "IP_192.168.1.5")], null).Printer);

    [Theory]
    [InlineData("XP-58 (copy 1)", true)]
    [InlineData("เครื่องพิมพ์ครัว", true)]
    [InlineData("bad\"name", false)]
    [InlineData("a;b", false)]
    public void NormalizesNames(string name, bool ok) => Assert.Equal(ok, UsbPrinterSelector.NormalizeName(name) is not null);
}

public class UsbProtocolTests
{
    [Fact]
    public void ParsesUsbJobWithoutHost()
    {
        var req = PosBridgeProtocol.Parse("""{"channel":"storeos.pos","type":"print.job","jobId":"j1","target":"usb","usbName":"XP-58","bytesBase64":"G0A=","kind":"receipt"}""");
        Assert.NotNull(req);
        Assert.True(req!.Job!.IsUsb);
        Assert.Equal("XP-58", req.Job.UsbName);
    }

    [Fact]
    public void UsbJobWithoutNameMeansAutoDetect() =>
        Assert.Null(PosBridgeProtocol.Parse("""{"channel":"storeos.pos","type":"print.job","jobId":"j1","target":"usb","bytesBase64":"G0A=","kind":"receipt"}""")!.Job!.UsbName);

    [Fact]
    public void UsbAutoFalseIsParsed() =>
        Assert.False(PosBridgeProtocol.Parse("""{"channel":"storeos.pos","type":"print.job","jobId":"j1","target":"usb","usbName":"XP-58","usbAuto":false,"bytesBase64":"G0A=","kind":"receipt"}""")!.Job!.UsbAuto);

    [Fact]
    public void RejectsUnsafeUsbName() =>
        Assert.Null(PosBridgeProtocol.Parse("""{"channel":"storeos.pos","type":"print.job","jobId":"j1","target":"usb","usbName":"x\";rm","bytesBase64":"G0A=","kind":"receipt"}"""));

    [Fact]
    public void HelloAdvertisesUsbOnlyWhenSupported()
    {
        Assert.Contains("print.usb", PosBridgeProtocol.Hello("1.3.0", usb: true));
        Assert.DoesNotContain("print.usb", PosBridgeProtocol.Hello("1.3.0"));
    }
}

public class UsbQueueTests
{
    private static DirectPrintJob Job(string? name = null) =>
        new("j1", "p1", "", 9100, [0x1b, 0x40], "receipt", "#1", "usb", name);

    private static DirectPrintQueue Queue(FakeSpooler spooler) =>
        new(new NoTcp(), new DirectPrintQueueOptions { RetryDelays = [TimeSpan.Zero, TimeSpan.Zero] }, spooler);

    [Fact]
    public async Task PrintsToAutoDetectedPrinter()
    {
        var spooler = new FakeSpooler([new("XP-58", "USB001", false)]);
        var result = await Queue(spooler).PrintAsync(Job());
        Assert.Equal("printed", result.Outcome);
        Assert.Equal("USB: XP-58", result.Device);
        Assert.Equal(["XP-58"], spooler.Writes);
    }

    [Fact]
    public async Task NothingQueuedRetriesThenFails()
    {
        var spooler = new FakeSpooler([new("XP-58", "USB001", false)]) { Result = new(false, 0, "เปิดไม่ได้", TimeSpan.Zero) };
        var result = await Queue(spooler).PrintAsync(Job());
        Assert.Equal("failed", result.Outcome);
        Assert.Equal(3, spooler.Writes.Count);
    }

    [Fact]
    public async Task PartialOrStuckInQueueIsUnknownNoRetry()
    {
        var spooler = new FakeSpooler([new("XP-58", "USB001", false)]) { Result = new(false, 2, "งานค้างในคิว", TimeSpan.Zero) };
        var result = await Queue(spooler).PrintAsync(Job());
        Assert.Equal("unknown", result.Outcome);
        Assert.Single(spooler.Writes);
    }

    [Fact]
    public async Task OfflinePrinterIsNotQueued()
    {
        var spooler = new FakeSpooler([new("XP-58", "USB001", true)]);
        var result = await Queue(spooler).PrintAsync(Job("XP-58"));
        Assert.Equal("failed", result.Outcome);
        Assert.Contains("ออฟไลน์", result.Error);
        Assert.Empty(spooler.Writes);
    }

    [Fact]
    public async Task AmbiguousDoesNotPrint()
    {
        var spooler = new FakeSpooler([new("XP-58", "USB001", false), new("TM-T82", "USB002", false)]);
        var result = await Queue(spooler).PrintAsync(Job());
        Assert.Equal("failed", result.Outcome);
        Assert.Empty(spooler.Writes);
    }

    private sealed class FakeSpooler(IReadOnlyList<UsbPrinterInfo> printers) : IUsbSpooler
    {
        public TransportResult Result { get; init; } = new(true, 2, null, TimeSpan.Zero);
        public List<string> Writes { get; } = [];
        public IReadOnlyList<UsbPrinterInfo> ListPrinters() => printers;
        public TransportResult WriteRaw(string printerName, ReadOnlyMemory<byte> data, string documentName)
        {
            lock (Writes) Writes.Add(printerName);
            return Result;
        }
    }

    private sealed class NoTcp : IPrintTransport
    {
        public Task<TransportResult> SendAsync(string host, int port, ReadOnlyMemory<byte> data, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("USB job must not use TCP");
    }
}

public class WindowsSpoolerSmokeTests
{
    /// <summary>อ่านรายชื่อเครื่องพิมพ์จริงของเครื่อง (ไม่พิมพ์) — ยืนยันว่า struct PRINTER_INFO_2 marshal ถูก</summary>
    [Fact]
    public void ListsInstalledPrintersWithoutCrashing()
    {
        if (!OperatingSystem.IsWindows()) return;
        var printers = new WindowsSpooler().ListPrinters();
        Assert.All(printers, p => Assert.False(string.IsNullOrWhiteSpace(p.Name)));
        Console.WriteLine(string.Join(" | ", printers.Select(p => $"{p.Name} [{p.Port}] offline={p.Offline}")));
    }
}
