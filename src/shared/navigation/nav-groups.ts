import type { Role } from "@/modules/tenants/types";
import type { NavIconName } from "./nav-icons";

/** เมนูหลังร้านแบบ A (Design/StoreOS Navigation Mockup v1): เมนูเดียว แบ่งกลุ่ม ใช้ไอคอนพร้อมชื่อเสมอ */
export interface NavItem {
  href: string;
  label: string;
  /** จำนวนที่รอดำเนินการ — แสดงจุดแดงพร้อมตัวเลข (0/ไม่มี = ไม่แสดง) */
  badge?: number;
}

export type NavGroupId = "sell" | "products" | "customers" | "money" | "team" | "me";

interface GroupDef {
  id: NavGroupId;
  label: string;
  icon: NavIconName;
  hrefs: readonly string[];
}

const GROUPS: readonly GroupDef[] = [
  { id: "sell", label: "ขาย", icon: "bag", hrefs: ["/pos", "/qr-orders", "/delivery", "/website/orders", "/buffet", "/music-requests", "/ops"] },
  { id: "products", label: "สินค้า", icon: "cup", hrefs: ["/catalog", "/stock", "/costing", "/consignment", "/purchase-bills"] },
  { id: "customers", label: "ลูกค้า", icon: "user", hrefs: ["/customers", "/website"] },
  { id: "money", label: "เงิน", icon: "chart", hrefs: ["/accounting", "/reports"] },
  { id: "team", label: "ทีมงาน", icon: "team", hrefs: ["/approvals", "/staff"] },
  { id: "me", label: "ของฉัน", icon: "clock", hrefs: ["/attendance", "/my-leave", "/my-payslips", "/my-advance", "/my-profile"] },
];

const ICONS: Record<string, NavIconName> = {
  "/dashboard": "home",
  "/pos": "pos",
  "/qr-orders": "qr",
  "/delivery": "truck",
  "/website/orders": "bag",
  "/buffet": "cup",
  "/music-requests": "music",
  "/ops": "check",
  "/catalog": "cup",
  "/stock": "box",
  "/costing": "calc",
  "/consignment": "box",
  "/purchase-bills": "slip",
  "/customers": "user",
  "/website": "web",
  "/accounting": "money",
  "/reports": "chart",
  "/approvals": "ok",
  "/staff": "team",
  "/attendance": "clock",
  "/my-leave": "calendar",
  "/my-payslips": "slip",
  "/my-advance": "money",
  "/my-profile": "user",
  "/notifications": "bell",
  "/settings": "gear",
  "/system": "gear",
};

export const navIcon = (href: string): NavIconName => ICONS[href] ?? "more";

export interface NavGroup {
  id: NavGroupId;
  label: string;
  icon: NavIconName;
  items: NavItem[];
}

export interface NavSections {
  /** อยู่บนสุดนอกกลุ่ม (ภาพรวม) */
  top: NavItem[];
  groups: NavGroup[];
  /** อยู่ล่างสุดนอกกลุ่ม (แจ้งเตือน/ตั้งค่า) และเมนูที่ยังไม่ได้จัดกลุ่ม — ต้องไม่มีเมนูไหนหาย */
  bottom: NavItem[];
}

export function groupNavItems(items: readonly NavItem[]): NavSections {
  const byHref = new Map(items.map((item) => [item.href, item]));
  const grouped = new Set(GROUPS.flatMap((group) => group.hrefs));
  return {
    top: items.filter((item) => item.href === "/dashboard"),
    groups: GROUPS.map(({ id, label, icon, hrefs }) => ({
      id,
      label,
      icon,
      items: hrefs.flatMap((href) => byHref.get(href) ?? []),
    })).filter((group) => group.items.length > 0),
    bottom: items.filter((item) => item.href !== "/dashboard" && !grouped.has(item.href)),
  };
}

const MOBILE_MAIN: Record<Role, readonly string[]> = {
  super_admin: [],
  owner: ["/dashboard", "/pos", "/reports", "/approvals"],
  admin: ["/dashboard", "/pos", "/reports", "/approvals"],
  manager: ["/pos", "/qr-orders", "/reports", "/approvals"],
  cashier: ["/pos", "/qr-orders", "/accounting", "/attendance"],
  staff: ["/attendance", "/my-leave", "/pos", "/ops"],
};
/** ใช้เติมให้ครบ 4 เมื่อร้าน/แพ็กเกจ/สิทธิ์ไม่มีเมนูหลักบางตัว */
const MOBILE_FALLBACK = ["/pos", "/attendance", "/my-leave", "/delivery", "/catalog", "/my-profile"];

/** มือถือ: 4 เมนูหลักตามบทบาท ที่เหลือไปอยู่ใน "เพิ่มเติม" */
export function mobileMainItems(items: readonly NavItem[], role: string): NavItem[] {
  const byHref = new Map(items.map((item) => [item.href, item]));
  const wanted = [...(MOBILE_MAIN[role as Role] ?? []), ...MOBILE_FALLBACK, ...items.map((item) => item.href)];
  return [...new Set(wanted)].flatMap((href) => byHref.get(href) ?? []).slice(0, 4);
}

/** หน้าที่เปิดอยู่ = เมนูที่ตรงที่สุด (/website/orders ต้องไม่ทำให้ /website ติดไปด้วย) */
export function activeNavHref(items: readonly NavItem[], pathname: string): string | null {
  return items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .reduce<string | null>((best, item) => (best === null || item.href.length > best.length ? item.href : best), null);
}

export const navBadgeTotal = (items: readonly NavItem[]): number => items.reduce((sum, item) => sum + (item.badge ?? 0), 0);
