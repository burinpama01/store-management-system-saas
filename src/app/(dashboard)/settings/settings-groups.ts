import type { SettingsTab } from "./SettingsNav";

export const SETTINGS_GROUPS = [
  { id: "store", label: "ร้านและทีม" },
  { id: "service", label: "หน้าร้านและครัว" },
  { id: "devices", label: "อุปกรณ์และเสียง" },
  { id: "money", label: "เงินและภาษี" },
  { id: "members", label: "สมาชิก" },
  { id: "connect", label: "เชื่อมต่อ" },
] as const;

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]["id"];

/** กลุ่มและคำค้นของแต่ละหน้า (คำที่คนพิมพ์จริง รวมชื่ออังกฤษเดิม) */
const TAB_META: Record<string, { group: SettingsGroupId; keywords: string }> = {
  "/settings/store": { group: "store", keywords: "ชื่อร้าน โลโก้ สี ธีม เวลาเปิดปิด ขอเพลง ลบบัญชี store" },
  "/settings/branches": { group: "store", keywords: "เพิ่มสาขา branch" },
  "/settings/team": { group: "store", keywords: "พนักงาน สิทธิ์ เชิญ role team" },
  "/settings/notifications": { group: "store", keywords: "line telegram อีเมล notifications" },
  "/settings/tables": { group: "service", keywords: "คิวอาร์ ออเดอร์ table qr" },
  "/settings/kitchen": { group: "service", keywords: "สถานี บาร์ ตั๋ว kitchen station" },
  "/settings/buffet": { group: "service", keywords: "จับเวลา buffet" },
  "/settings/operations": { group: "service", keywords: "เช็กลิสต์ checklist" },
  "/settings/receipt": { group: "devices", keywords: "ใบเสร็จ บลูทูธ printer receipt" },
  "/settings/print-hub": { group: "devices", keywords: "พิมพ์ กลาง เครื่องพิมพ์" },
  "/settings/devices": { group: "devices", keywords: "แท็บเล็ต เครื่องนี้ device" },
  "/settings/customer-display": { group: "devices", keywords: "จอที่สอง display" },
  "/settings/ad-self-serve": { group: "devices", keywords: "โฆษณา ads" },
  "/settings/music-player": { group: "devices", keywords: "เพลง คาราโอเกะ youtube music" },
  "/settings/voice": { group: "devices", keywords: "ไมค์ คำสั่ง voice" },
  "/settings/payments": { group: "money", keywords: "พร้อมเพย์ beam truemoney ทรูมันนี่ payment" },
  "/settings/tax": { group: "money", keywords: "ใบกำกับ vat ภาษี" },
  "/settings/billing": { group: "money", keywords: "ต่ออายุ ราคา enterprise package billing" },
  "/settings/member-privileges": { group: "members", keywords: "รหัสยืนยัน แต้ม member" },
  "/settings/member-tiers": { group: "members", keywords: "tier vip" },
  "/settings/integrations": { group: "connect", keywords: "api key เชื่อมต่อ" },
  "/settings/connect": { group: "connect", keywords: "jdc delivery ส่งของ" },
};

export const settingsGroupOf = (href: string): SettingsGroupId => TAB_META[href]?.group ?? "store";

export function searchSettingsTabs(tabs: readonly SettingsTab[], query: string): SettingsTab[] {
  const words = query.trim().toLowerCase().split(/\s+/);
  return tabs.filter((tab) => {
    const text = `${tab.label} ${TAB_META[tab.href]?.keywords ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
