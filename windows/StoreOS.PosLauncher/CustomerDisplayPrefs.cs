using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace StoreOS.PosLauncher;

/// <summary>จอลูกค้าแสดงบิลจากไหน (E3W)</summary>
public enum CustomerDisplaySource
{
    /// <summary>บิลจากหน้าขายในโปรแกรมนี้เท่านั้น (/pos/display) — ค่าเริ่มต้น เหมือนเดิมก่อน 1.4.0</summary>
    Local,
    /// <summary>รับบิลจาก iPad/แท็บเล็ตที่จับคู่ด้วยรหัส (/display) — คอมพิวเตอร์เป็นจอลูกค้าอย่างเดียว</summary>
    Ipad,
    /// <summary>รวมทั้งเครื่องนี้และ iPad โชว์บิลที่อัปเดตล่าสุด (/display?source=latest)</summary>
    Latest,
}

/// <summary>
/// ค่าตั้งจอลูกค้าที่ผู้ใช้เลือกจากเมนูในโปรแกรม: %LOCALAPPDATA%\StoreOS\PosLauncher\display.json
/// แยกจาก settings.json (ไฟล์นั้นแอดมินเขียนเอง โปรแกรมไม่เขียนทับ)
/// ไม่ผูก WPF — โปรเจคเทสต์ลิงก์ไฟล์นี้ไปคอมไพล์ได้
/// </summary>
public sealed class CustomerDisplayPrefs
{
    public const string FileName = "display.json";

    [JsonConverter(typeof(JsonStringEnumConverter))]
    public CustomerDisplaySource Source { get; set; } = CustomerDisplaySource.Local;

    /// <summary>0 = อัตโนมัติ (จอที่ไม่ใช่จอหลัก ถ้ามี) · 1..n = จอลำดับที่ n เรียงซ้าย→ขวา</summary>
    public int Monitor { get; set; }

    /// <summary>หน้าเว็บของจอลูกค้าตามแหล่งที่เลือก</summary>
    public static string DisplayPath(CustomerDisplaySource source) => source switch
    {
        CustomerDisplaySource.Ipad => "/display",
        CustomerDisplaySource.Latest => "/display?source=latest",
        _ => "/pos/display",
    };

    /// <summary>หน้าที่หน้าต่างจอลูกค้าอยู่ได้ — เด้งไปหน้าอื่น (ล็อกอิน/หลังร้าน) = ปิดตัวเอง ไม่ให้ลูกค้าเห็น</summary>
    public static bool IsDisplayPath(string absolutePath) =>
        absolutePath.Equals("/pos/display", StringComparison.OrdinalIgnoreCase)
        || absolutePath.TrimEnd('/').Equals("/display", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// เลือกจอที่จะแสดง (ลำดับในรายการจอ):
    /// เลือกเองและจอยังอยู่ = จอนั้น · อัตโนมัติ/จอที่เลือกถูกถอด = จอแรกที่ไม่ใช่จอหลัก
    /// · มีจอเดียว: allowPrimary (คอมพิวเตอร์เป็นจอลูกค้าอย่างเดียว) = จอหลัก, ไม่งั้น null (หน้าต่างธรรมดา)
    /// </summary>
    public static int? PickMonitorIndex(IReadOnlyList<bool> isPrimary, int choice, bool allowPrimary)
    {
        if (choice >= 1 && choice <= isPrimary.Count) return choice - 1;
        for (var i = 0; i < isPrimary.Count; i++)
        {
            if (!isPrimary[i]) return i;
        }
        if (!allowPrimary) return null;
        for (var i = 0; i < isPrimary.Count; i++)
        {
            if (isPrimary[i]) return i;
        }
        return isPrimary.Count > 0 ? 0 : null;
    }

    /// <summary>คอมพิวเตอร์เครื่องนี้เป็นจอลูกค้าอย่างเดียว (ไม่ได้ขาย) — ใช้จอหลักเต็มจอได้</summary>
    public static bool IsDisplayOnly(CustomerDisplaySource source) => source == CustomerDisplaySource.Ipad;

    /// <summary>
    /// โหมดรับบิลจาก iPad บนคอมพิวเตอร์ที่เป็นจอลูกค้าอย่างเดียว ไม่ต้องรอล็อกอิน — เปิดเองตอนโปรแกรมเริ่มถ้ามีจอให้แสดง
    /// (โหมดเครื่องนี้ยังเปิดตอนล็อกอินเข้าหน้าขายเหมือนเดิม)
    /// </summary>
    public static bool OpensWithoutLogin(CustomerDisplaySource source) => source != CustomerDisplaySource.Local;

    private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true, WriteIndented = true };

    public static CustomerDisplayPrefs Load(string directory, Action<string>? onError = null)
    {
        try
        {
            var path = Path.Combine(directory, FileName);
            if (!File.Exists(path)) return new CustomerDisplayPrefs();
            var prefs = JsonSerializer.Deserialize<CustomerDisplayPrefs>(File.ReadAllText(path).TrimStart('﻿'), Json) ?? new CustomerDisplayPrefs();
            if (!Enum.IsDefined(prefs.Source)) prefs.Source = CustomerDisplaySource.Local;
            if (prefs.Monitor < 0 || prefs.Monitor > 16) prefs.Monitor = 0;
            return prefs;
        }
        catch (Exception ex)
        {
            // ไฟล์เสีย = ใช้ค่าเริ่มต้น (ร้านขายต่อได้)
            onError?.Invoke(ex.Message);
            return new CustomerDisplayPrefs();
        }
    }

    public void Save(string directory)
    {
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, FileName);
        var temp = path + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(this, Json));
        File.Move(temp, path, overwrite: true);
    }
}
