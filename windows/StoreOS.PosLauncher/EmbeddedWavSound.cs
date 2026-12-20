namespace StoreOS.PosLauncher;

/// <summary>เล่นไฟล์ WAV ที่ฝังในโปรแกรม (Assets/alert_online_order.wav) ผ่าน System.Media.SoundPlayer</summary>
public sealed class EmbeddedWavSound : ILoopingSound
{
    public const string ResourceName = "StoreOS.PosLauncher.alert_online_order.wav";
    private readonly System.IO.Stream _stream;
    private readonly System.Media.SoundPlayer _player;

    public EmbeddedWavSound()
    {
        _stream = typeof(EmbeddedWavSound).Assembly.GetManifestResourceStream(ResourceName)
            ?? throw new InvalidOperationException($"ไม่พบไฟล์เสียงในโปรแกรม: {ResourceName}");
        _player = new System.Media.SoundPlayer(_stream);
        _player.Load();
    }

    public void PlayLooping() => _player.PlayLooping();
    public void Stop() => _player.Stop();
    public void Dispose()
    {
        _player.Stop();
        _player.Dispose();
        _stream.Dispose(); // SoundPlayer ไม่ปิด stream เอง — ปิดหลังตัวเล่น
    }
}
