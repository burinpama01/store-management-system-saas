namespace StoreOS.PosLauncher;

/// <summary>ตัวเล่นเสียงวน (แยกออกมาให้เทสต์ได้โดยไม่ต้องมีลำโพง)</summary>
public interface ILoopingSound : IDisposable
{
    void PlayLooping();
    void Stop();
}

/// <summary>
/// เสียงเตือนออเดอร์ในโปรแกรม StoreOS POS — ไฟล์ยาว ~29 วิ ชุดเดียวกับแอป JDC / แอป POS
/// (เจ้าของกำหนด 2026-12-19: ใช้กับออเดอร์ออนไลน์ + ออเดอร์ QR เท่านั้น ชนิดอื่นใช้เสียงเดิมของหน้าเว็บ)
///
/// หน้าเว็บส่ง alert.long.start ซ้ำเป็นระยะระหว่างที่มีออเดอร์รอรับ (= heartbeat) และส่ง stop เมื่อรับทราบครบทุกจุด
/// ถ้าหน้าเว็บค้าง/ปิดไปโดยไม่ได้ส่ง stop เสียงต้องหยุดเอง ไม่ดังค้างทั้งวัน → <see cref="Tick"/> ตัดเมื่อขาด heartbeat
/// </summary>
public sealed class OnlineOrderAlert : IDisposable
{
    /// <summary>หน้าเว็บส่ง heartbeat ทุก 20 วิ — ขาดเกินเวลานี้ถือว่าหน้าเว็บหายไปแล้ว</summary>
    public static readonly TimeSpan HeartbeatTimeout = TimeSpan.FromSeconds(60);

    private readonly Func<ILoopingSound> _create;
    private readonly Func<DateTime> _now;
    private ILoopingSound? _sound;
    private DateTime _lastHeartbeat;

    public OnlineOrderAlert(Func<ILoopingSound> create, Func<DateTime>? now = null)
    {
        _create = create;
        _now = now ?? (() => DateTime.UtcNow);
    }

    public bool Ringing { get; private set; }

    /// <summary>เริ่มเสียง (ถ้าดังอยู่แล้วแค่ต่อเวลา heartbeat — ไม่เริ่มไฟล์ใหม่กลางเสียง)</summary>
    public void Start()
    {
        _lastHeartbeat = _now();
        if (Ringing) return;
        _sound ??= _create();
        _sound.PlayLooping();
        Ringing = true;
    }

    public void Stop()
    {
        if (!Ringing) return;
        Ringing = false;
        _sound?.Stop();
    }

    /// <summary>เรียกจาก timer ของโปรแกรม — หยุดเองเมื่อหน้าเว็บเงียบเกิน <see cref="HeartbeatTimeout"/></summary>
    public void Tick()
    {
        if (Ringing && _now() - _lastHeartbeat > HeartbeatTimeout) Stop();
    }

    public void Dispose()
    {
        Stop();
        _sound?.Dispose();
        _sound = null;
    }
}
