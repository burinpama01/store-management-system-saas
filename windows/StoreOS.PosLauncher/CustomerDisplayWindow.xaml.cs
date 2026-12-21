using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;

namespace StoreOS.PosLauncher;

/// <summary>
/// จอลูกค้า (/pos/display) — ใช้ WebView2 environment ตัวเดียวกับหน้าหลัก จึงล็อกอินอยู่แล้ว
/// และหน้า POS ส่งตะกร้ามาทาง BroadcastChannel ได้ (origin + profile เดียวกัน)
///
/// มีจอที่สอง = ไร้กรอบ เต็มจอที่สองพอดี / ไม่มี = หน้าต่างธรรมดาบนจอเดียวกัน (เปิดเองจากปุ่ม)
/// ถ้าหน้าเด้งไปที่อื่น (ร้านยังไม่เปิดฟีเจอร์จอลูกค้า / หลุดล็อกอิน) ปิดตัวเอง ไม่โชว์หน้าหลังร้านให้ลูกค้าเห็น
/// </summary>
public partial class CustomerDisplayWindow : Window
{
    private readonly CoreWebView2Environment _environment;
    private readonly string _url;
    private readonly string _channel;
    private MonitorRect? _monitor;
    private readonly DispatcherTimer _retry = new() { Interval = TimeSpan.FromSeconds(10) };

    [DllImport("kernel32.dll")]
    private static extern uint SetThreadExecutionState(uint flags);
    private const uint EsContinuous = 0x80000000;
    private const uint EsSystemRequired = 0x00000001;
    private const uint EsDisplayRequired = 0x00000002;

    public event Action<string>? ClosedBecause;

    public CustomerDisplayWindow(CoreWebView2Environment environment, string url, string channel, MonitorRect? monitor)
    {
        InitializeComponent();
        _environment = environment;
        _url = url;
        _channel = channel;
        _monitor = monitor;
        if (monitor is not null)
        {
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
        }
        SourceInitialized += (_, _) => PlaceOnMonitor();
        Loaded += OnLoadedAsync;
        // จอลูกค้าเปิดอยู่ = ห้ามจอดับ/เครื่องหลับ (คอมพิวเตอร์ที่เป็นจอลูกค้าอย่างเดียวไม่มีใครขยับเมาส์)
        // ตั้งบน UI thread ของหน้าต่างนี้ ปิดหน้าต่างแล้วคืนค่าเดิม
        Loaded += (_, _) => SetThreadExecutionState(EsContinuous | EsSystemRequired | EsDisplayRequired);
        Closed += (_, _) =>
        {
            _retry.Stop();
            SetThreadExecutionState(EsContinuous);
        };
        _retry.Tick += (_, _) =>
        {
            _retry.Stop();
            try { DisplayWeb.CoreWebView2?.Reload(); } catch { /* หน้าต่างกำลังปิด */ }
        };
        // จอเต็มจอหลัก (คอมพิวเตอร์เป็นจอลูกค้าอย่างเดียว) — กด Esc ออกไปหน้าโปรแกรมได้
        PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape && _monitor is { IsPrimary: true })
            {
                LocalLog.Write("info", "customer_display_closed", "esc");
                ClosedBecause?.Invoke("esc");
                Close();
            }
        };
    }

    /// <summary>จอเปลี่ยน (เสียบ/ถอด/เปลี่ยนความละเอียด) — วางใหม่บนจอที่สองล่าสุด</summary>
    public MonitorRect? Monitor => _monitor;

    public void MoveTo(MonitorRect monitor)
    {
        _monitor = monitor;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        PlaceOnMonitor();
    }

    private void PlaceOnMonitor()
    {
        if (_monitor is null) return;
        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd != IntPtr.Zero) MonitorInfo.Cover(hwnd, _monitor);
    }

    private async void OnLoadedAsync(object sender, RoutedEventArgs e)
    {
        try
        {
            await DisplayWeb.EnsureCoreWebView2Async(_environment);
            var core = DisplayWeb.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.NewWindowRequested += (_, args) => args.Handled = true; // จอลูกค้าห้ามเปิดหน้าต่างอื่น
            core.NavigationStarting += (_, args) =>
            {
                if (PosNavigationPolicy.Decide(args.Uri, _channel) == NavigationDecision.Block) args.Cancel = true;
            };
            core.SourceChanged += (_, _) => GuardDisplayPath(core.Source);
            // เปิดเครื่องตอนเช้าแล้วเน็ตยังไม่มา / หน้าเว็บค้าง → ลองโหลดใหม่เองทุก 10 วิ (ไม่ต้องมีคนมากด)
            core.NavigationCompleted += (_, args) =>
            {
                if (args.IsSuccess) return;
                LocalLog.Write("warn", "customer_display_load_failed", args.WebErrorStatus.ToString());
                _retry.Start();
            };
            core.ProcessFailed += (_, args) =>
            {
                LocalLog.Write("error", "customer_display_process_failed", args.ProcessFailedKind.ToString());
                _retry.Start();
            };
            // เต็มจอ = ซ่อนเมาส์ (ลูกค้าไม่เห็นลูกศรค้างกลางจอ)
            if (_monitor is not null)
            {
                Cursor = Cursors.None;
                // React hydrate อาจล้าง node ที่เพิ่มเอง — ตรวจซ้ำทุก 2 วิ ถ้าหายก็ใส่ใหม่
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "(function(){function add(){if(document.getElementById(\"storeos-hide-cursor\"))return;" +
                    "var s=document.createElement(\"style\");s.id=\"storeos-hide-cursor\";s.textContent=\"*{cursor:none!important}\";" +
                    "(document.head||document.documentElement).appendChild(s);}add();" +
                    "document.addEventListener(\"DOMContentLoaded\",add);setInterval(add,2000);})();");
            }
            core.Navigate(_url);
        }
        catch (Exception ex)
        {
            LocalLog.Write("error", "customer_display_failed", ex.Message);
            Close();
        }
    }

    private void GuardDisplayPath(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return;
        // ตรวจตรงตัว — ถ้าเว็บเพิ่ม sub-path ใต้ /pos/display หรือ /display ต้องแก้ที่ CustomerDisplayPrefs.IsDisplayPath ด้วย
        if (CustomerDisplayPrefs.IsDisplayPath(uri.AbsolutePath)) return;
        var reason = uri.AbsolutePath.StartsWith("/login", StringComparison.OrdinalIgnoreCase)
            || uri.AbsolutePath.StartsWith("/device-login", StringComparison.OrdinalIgnoreCase)
            ? "not_logged_in"
            : "feature_off";
        LocalLog.Write("info", "customer_display_closed", $"{reason} → {uri.AbsolutePath}");
        ClosedBecause?.Invoke(reason);
        Close();
    }
}
