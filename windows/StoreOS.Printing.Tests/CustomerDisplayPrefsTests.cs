using StoreOS.PosLauncher;
using Xunit;

namespace StoreOS.Printing.Tests;

/// <summary>E3W: โปรแกรม StoreOS POS รับบิลจาก iPad / เลือกแหล่ง / เลือกจอ</summary>
public class CustomerDisplayPrefsTests
{
    [Theory]
    [InlineData(CustomerDisplaySource.Local, "/pos/display")]
    [InlineData(CustomerDisplaySource.Ipad, "/display")]
    [InlineData(CustomerDisplaySource.Latest, "/display?source=latest")]
    public void DisplayPath_ตามแหล่ง(CustomerDisplaySource source, string path) =>
        Assert.Equal(path, CustomerDisplayPrefs.DisplayPath(source));

    [Fact]
    public void IsDisplayPath_ยอมแค่หน้าจอลูกค้า()
    {
        Assert.True(CustomerDisplayPrefs.IsDisplayPath("/pos/display"));
        Assert.True(CustomerDisplayPrefs.IsDisplayPath("/DISPLAY"));
        Assert.True(CustomerDisplayPrefs.IsDisplayPath("/display/"));
        Assert.False(CustomerDisplayPrefs.IsDisplayPath("/login"));
        Assert.False(CustomerDisplayPrefs.IsDisplayPath("/display/x"));
        Assert.False(CustomerDisplayPrefs.IsDisplayPath("/dashboard"));
    }

    [Fact]
    public void OpensWithoutLogin_เฉพาะโหมดรับจากเครือข่าย()
    {
        Assert.False(CustomerDisplayPrefs.OpensWithoutLogin(CustomerDisplaySource.Local));
        Assert.True(CustomerDisplayPrefs.OpensWithoutLogin(CustomerDisplaySource.Ipad));
        Assert.True(CustomerDisplayPrefs.OpensWithoutLogin(CustomerDisplaySource.Latest));
        // ขายเองด้วย (Latest) ต้องมีจอที่สอง — ไม่เอาจอหลักไปทับหน้าขาย
        Assert.True(CustomerDisplayPrefs.IsDisplayOnly(CustomerDisplaySource.Ipad));
        Assert.False(CustomerDisplayPrefs.IsDisplayOnly(CustomerDisplaySource.Latest));
    }

    [Fact]
    public void PickMonitorIndex_อัตโนมัติเลือกจอที่ไม่ใช่จอหลัก()
    {
        bool[] twoScreens = [true, false];
        Assert.Equal(1, CustomerDisplayPrefs.PickMonitorIndex(twoScreens, 0, allowPrimary: false));
        Assert.Equal(1, CustomerDisplayPrefs.PickMonitorIndex(twoScreens, 0, allowPrimary: true));
    }

    [Fact]
    public void PickMonitorIndex_จอเดียว_ใช้จอหลักได้เฉพาะเครื่องที่เป็นจอลูกค้าอย่างเดียว()
    {
        bool[] one = [true];
        Assert.Null(CustomerDisplayPrefs.PickMonitorIndex(one, 0, allowPrimary: false));
        Assert.Equal(0, CustomerDisplayPrefs.PickMonitorIndex(one, 0, allowPrimary: true));
        Assert.Null(CustomerDisplayPrefs.PickMonitorIndex([], 0, allowPrimary: true));
    }

    [Fact]
    public void PickMonitorIndex_เลือกเอง_และจอถูกถอดแล้วกลับเป็นอัตโนมัติ()
    {
        bool[] three = [false, true, false];
        Assert.Equal(1, CustomerDisplayPrefs.PickMonitorIndex(three, 2, allowPrimary: false)); // เลือกจอหลักเองได้
        Assert.Equal(2, CustomerDisplayPrefs.PickMonitorIndex(three, 3, allowPrimary: false));
        Assert.Equal(0, CustomerDisplayPrefs.PickMonitorIndex(three, 5, allowPrimary: false)); // จอ 5 ไม่มีแล้ว
    }

    [Fact]
    public void LoadSave_จำค่า_ไฟล์เสียใช้ค่าเริ่มต้น()
    {
        var dir = Path.Combine(Path.GetTempPath(), "storeos-display-prefs-" + Guid.NewGuid().ToString("N"));
        try
        {
            Assert.Equal(CustomerDisplaySource.Local, CustomerDisplayPrefs.Load(dir).Source);
            new CustomerDisplayPrefs { Source = CustomerDisplaySource.Latest, Monitor = 2 }.Save(dir);
            var loaded = CustomerDisplayPrefs.Load(dir);
            Assert.Equal(CustomerDisplaySource.Latest, loaded.Source);
            Assert.Equal(2, loaded.Monitor);
            Assert.Contains("\"Latest\"", File.ReadAllText(Path.Combine(dir, CustomerDisplayPrefs.FileName)));

            File.WriteAllText(Path.Combine(dir, CustomerDisplayPrefs.FileName), "﻿{\"source\":\"ipad\",\"monitor\":99}");
            loaded = CustomerDisplayPrefs.Load(dir);
            Assert.Equal(CustomerDisplaySource.Ipad, loaded.Source);
            Assert.Equal(0, loaded.Monitor);

            File.WriteAllText(Path.Combine(dir, CustomerDisplayPrefs.FileName), "{bad json");
            string? error = null;
            Assert.Equal(CustomerDisplaySource.Local, CustomerDisplayPrefs.Load(dir, e => error = e).Source);
            Assert.NotNull(error);
            File.WriteAllText(Path.Combine(dir, CustomerDisplayPrefs.FileName), "{\"source\":7}");
            Assert.Equal(CustomerDisplaySource.Local, CustomerDisplayPrefs.Load(dir).Source);
        }
        finally
        {
            if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
        }
    }
}
