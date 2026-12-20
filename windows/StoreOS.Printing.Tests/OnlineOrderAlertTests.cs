using StoreOS.PosLauncher;
using StoreOS.Printing;
using Xunit;

namespace StoreOS.Printing.Tests;

/// <summary>เสียงยาวของ JDC (ออเดอร์ออนไลน์ + QR) ในโปรแกรม StoreOS POS — สั่งจากหน้าเว็บผ่านช่อง storeos.pos</summary>
public class OnlineOrderAlertTests
{
    private sealed class FakeSound : ILoopingSound
    {
        public int Plays, Stops, Disposes;
        public void PlayLooping() => Plays++;
        public void Stop() => Stops++;
        public void Dispose() => Disposes++;
    }

    private static (OnlineOrderAlert alert, FakeSound sound, Action<TimeSpan> advance) Make()
    {
        var sound = new FakeSound();
        var now = new DateTime(2026, 12, 19, 12, 0, 0, DateTimeKind.Utc);
        var alert = new OnlineOrderAlert(() => sound, () => now);
        return (alert, sound, by => now += by);
    }

    [Fact]
    public void StartPlaysOnceAndRepeatedStartsOnlyKeepItAlive()
    {
        var (alert, sound, advance) = Make();
        alert.Start();
        advance(TimeSpan.FromSeconds(20));
        alert.Start();
        alert.Start();
        Assert.True(alert.Ringing);
        Assert.Equal(1, sound.Plays); // ไม่เริ่มไฟล์ใหม่กลางเสียง
    }

    [Fact]
    public void StopSilencesAndCanRingAgainForTheNextOrder()
    {
        var (alert, sound, _) = Make();
        alert.Start();
        alert.Stop();
        alert.Stop();
        Assert.False(alert.Ringing);
        Assert.Equal(1, sound.Stops);
        alert.Start();
        Assert.Equal(2, sound.Plays);
    }

    [Fact]
    public void StopsByItselfWhenThePageGoesQuiet()
    {
        var (alert, sound, advance) = Make();
        alert.Start();
        advance(TimeSpan.FromSeconds(50));
        alert.Tick();
        Assert.True(alert.Ringing);
        advance(TimeSpan.FromSeconds(11));
        alert.Tick();
        Assert.False(alert.Ringing);
        Assert.Equal(1, sound.Stops);
    }

    [Fact]
    public void RingsAgainForTheNextOrderAfterATimeout()
    {
        var (alert, sound, advance) = Make();
        alert.Start();
        advance(TimeSpan.FromSeconds(61));
        alert.Tick();
        Assert.False(alert.Ringing);
        alert.Start();
        Assert.True(alert.Ringing);
        Assert.Equal(2, sound.Plays);
    }

    [Fact]
    public void DisposeStopsAndReleasesTheSound()
    {
        var (alert, sound, _) = Make();
        alert.Start();
        alert.Dispose();
        Assert.Equal(1, sound.Stops);
        Assert.Equal(1, sound.Disposes);
    }

    [Fact]
    public void ProtocolAcceptsStartAndStopAndAdvertisesTheCapability()
    {
        Assert.Equal(PosBridgeProtocol.LongAlertStart, PosBridgeProtocol.Parse("{\"channel\":\"storeos.pos\",\"type\":\"alert.long.start\"}")!.Type);
        Assert.Equal(PosBridgeProtocol.LongAlertStop, PosBridgeProtocol.Parse("{\"channel\":\"storeos.pos\",\"type\":\"alert.long.stop\"}")!.Type);
        Assert.Null(PosBridgeProtocol.Parse("{\"channel\":\"storeos.device\",\"type\":\"alert.long.start\"}"));
        Assert.Contains("\"alert.long\"", PosBridgeProtocol.Hello("1.4.0", usb: true, longAlert: true));
        Assert.DoesNotContain("alert.long", PosBridgeProtocol.Hello("1.4.0", usb: true));
        Assert.Contains("print.usb", PosBridgeProtocol.Hello("1.4.0", usb: true, longAlert: true));
    }

    [Fact]
    public void TheProgramShipsTheLongOnlineOrderSound()
    {
        var dir = AppContext.BaseDirectory;
        while (dir is not null && !File.Exists(Path.Combine(dir, "StoreOS.PosLauncher", "StoreOS.PosLauncher.csproj"))) dir = Path.GetDirectoryName(dir);
        Assert.NotNull(dir);
        var wav = Path.Combine(dir!, "StoreOS.PosLauncher", "Assets", "alert_online_order.wav");
        var bytes = File.ReadAllBytes(wav);
        Assert.Equal("RIFF", System.Text.Encoding.ASCII.GetString(bytes, 0, 4));
        Assert.Equal("WAVE", System.Text.Encoding.ASCII.GetString(bytes, 8, 4));
        var byteRate = BitConverter.ToInt32(bytes, 28);
        var seconds = (bytes.Length - 44) / (double)byteRate;
        Assert.InRange(seconds, 20, 30);
        var csproj = File.ReadAllText(Path.Combine(dir!, "StoreOS.PosLauncher", "StoreOS.PosLauncher.csproj"));
        Assert.Contains("LogicalName=\"StoreOS.PosLauncher.alert_online_order.wav\"", csproj);
    }
}
