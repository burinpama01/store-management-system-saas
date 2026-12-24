import type { ResolvedPermissions } from "@/modules/tenants/types";
import { DEFAULT_BILLING_STATE, canUseFeature, type BillingState } from "@/modules/billing/types";
import type { SettingsTab } from "./SettingsNav";
import { isOpsManagerRole } from "@/modules/operations/access";

export function buildSettingsTabs(
  resolved: ResolvedPermissions,
  billingState: BillingState = DEFAULT_BILLING_STATE,
): SettingsTab[] {
  const tabs: SettingsTab[] = [];

  if (resolved.can("settings.manage_store")) {
    tabs.push({ href: "/settings/store", label: "ร้านค้า" });
    tabs.push({ href: "/settings/branches", label: "สาขา" });
  }
  if (resolved.can("users.manage") || resolved.can("permissions.manage")) {
    tabs.push({ href: "/settings/team", label: "ทีมงาน" });
  }
  if (resolved.can("settings.manage_store")) {
    tabs.push(
      { href: "/settings/tables", label: "โต๊ะ & QR" },
      { href: "/settings/delivery-apps", label: "แอปเดลิเวอรี (GP)" },
      { href: "/settings/kitchen", label: "Kitchen" },
      { href: "/settings/voice", label: "สั่งงานด้วยเสียง" },
      { href: "/settings/buffet", label: "บุฟเฟต์" },
      { href: "/settings/customer-display", label: "จอลูกค้า", featureKey: "customerDisplay" },
      { href: "/settings/ad-self-serve", label: "รับลงโฆษณา", featureKey: "adSelfServe" },
      { href: "/settings/payments", label: "ชำระเงินลูกค้า", featureKey: "byoPaymentGateway" },
      { href: "/settings/integrations", label: "API", featureKey: "apiIntegration" },
      { href: "/settings/connect", label: "เดลิเวอรี (JDC)", featureKey: "apiIntegration" },
    );
  }
  // งานหน้าร้าน (เช็กลิสต์): เปิด/ปิดและตั้งค่าได้แม้ระบบยังปิดอยู่ — owner/admin เท่านั้น ตรงกับสิทธิ์ RPC
  if (isOpsManagerRole(resolved.role)) {
    tabs.push({ href: "/settings/operations", label: "งานหน้าร้าน" });
    // ข้อมูลภาษี (ตัวตนผู้ขายตามกฎหมาย) — owner/admin ตรงกับ RLS store_tax_profiles
    tabs.push({ href: "/settings/tax", label: "ข้อมูลภาษี" });
    // รหัสยืนยันสมาชิก (ฐานของแพ็กล่วงหน้า/ระดับสมาชิก) — Enterprise เท่านั้น; หน้าเช็ก plan เองอีกชั้น
    if (billingState.plan === "enterprise") {
      tabs.push({ href: "/settings/member-privileges", label: "สิทธิ์สมาชิก", featureKey: "loyaltyPoints" });
      tabs.push({ href: "/settings/member-tiers", label: "ระดับสมาชิก", featureKey: "loyaltyPoints" });
    }
  }
  // เครื่องเล่นเพลง: คนที่จัดการคิวเพลงได้ (orders.manage_qr — รวมแคชเชียร์) เปิดหน้านี้ได้
  // แก้ค่าได้เฉพาะ settings.manage_store (หน้าเช็คเอง) ส่วนคนอื่นเห็นปุ่มเปิดเครื่องเล่นอย่างเดียว
  if (resolved.can("settings.manage_store") || resolved.can("orders.manage_qr")) {
    tabs.push({ href: "/settings/music-player", label: "เครื่องเล่นเพลง", featureKey: "musicRequest" });
  }
  if (resolved.can("settings.manage_store") || resolved.can("settings.manage_printer")) {
    tabs.push({ href: "/settings/receipt", label: "เครื่องพิมพ์" });
    tabs.push({ href: "/settings/print-hub", label: "Print Hub" });
    tabs.push({ href: "/settings/devices", label: "อุปกรณ์นี้" });
  }
  if (resolved.can("billing.manage")) {
    tabs.push({ href: "/settings/billing", label: "แพ็กเกจ" });
  }
  if (resolved.can("notifications.manage")) {
    tabs.push({ href: "/settings/notifications", label: "Notifications" });
  }

  return tabs.filter((tab) => !tab.featureKey || canUseFeature(billingState, tab.featureKey));
}
