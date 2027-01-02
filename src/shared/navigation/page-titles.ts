import type { Metadata } from "next";

/** ชื่อหน้าหลังร้านที่เดียวของระบบ — ใช้ทั้งชื่อแท็บเบราว์เซอร์และหัวแถบบน (key = เส้นทางในโฟลเดอร์ app) */
export const PAGE_TITLES = {
  "/dashboard": "ภาพรวม",
  "/catalog": "เมนูสินค้า",
  "/stock": "สต็อก",
  "/pos": "ขายหน้าร้าน (POS)",
  "/pos/grocery": "ขายส่ง (POS)",
  "/pos/display": "จอลูกค้า",
  "/pos/grocery/display": "จอลูกค้า ขายส่ง",
  "/customers": "ลูกค้า",
  "/customers/missions": "ภารกิจสะสม",
  "/customers/passes": "แพ็กซื้อล่วงหน้า",
  "/customers/stats": "สถิติแต้มลูกค้า",
  "/website": "เว็บไซต์ร้าน",
  "/website/orders": "สั่งออนไลน์",
  "/qr-orders": "ออเดอร์ QR",
  "/delivery": "เดลิเวอรี",
  "/music-requests": "ขอเพลง",
  "/accounting": "บัญชี",
  "/partners": "หุ้นส่วน",
  "/reports": "รายงาน",
  "/reports/insights": "รายงานเชิงลึก",
  "/reports/prepaid-passes": "รายงานแพ็กซื้อล่วงหน้า",
  "/costing": "ต้นทุน",
  "/costing/break-even": "จุดคุ้มทุน",
  "/costing/ingredients": "วัตถุดิบ",
  "/costing/inventory": "คลังวัตถุดิบ",
  "/costing/menu": "ต้นทุนเมนู",
  "/costing/purchases": "บิลซื้อ",
  "/costing/purchases/evidence": "รูปบิลซื้อ",
  "/costing/restock": "ต้องสั่ง",
  "/costing/suppliers": "ผู้ขาย",
  "/costing/usage": "การใช้วัตถุดิบ",
  "/consignment": "ฝากขาย",
  "/consignment/products": "สินค้าฝากขาย",
  "/consignment/receive": "รับสินค้าฝากขาย",
  "/consignment/report": "รายงานฝากขาย",
  "/purchase-bills": "ส่งบิลซื้อ",
  "/notifications": "แจ้งเตือน",
  "/attendance": "การเข้างาน",
  "/my-leave": "ขอลา",
  "/ops": "งานหน้าร้าน",
  "/ops/history": "ประวัติเช็กลิสต์",
  "/ops/run/[runId]": "ทำเช็กลิสต์",
  "/ops/templates": "ตั้งค่าเช็กลิสต์",
  "/ops/templates/library": "แม่แบบเช็กลิสต์",
  "/ops/templates/[templateId]": "แก้ไขเช็กลิสต์",
  "/my-payslips": "สลิปของฉัน",
  "/my-advance": "เบิกเงิน",
  "/my-profile": "ข้อมูลของฉัน",
  "/approvals": "รออนุมัติ",
  "/staff": "พนักงาน",
  "/buffet": "บุฟเฟต์",
  "/onboarding": "เริ่มต้นใช้งาน",
  "/settings": "ตั้งค่า",
  "/settings/ad-self-serve": "รับลงโฆษณา",
  "/settings/billing": "แพ็กเกจและการชำระเงิน",
  "/settings/branches": "สาขา",
  "/settings/buffet": "ตั้งค่าบุฟเฟต์",
  "/settings/connect": "เดลิเวอรี (JDC)",
  "/settings/customer-display": "ตั้งค่าจอลูกค้า",
  "/settings/delivery-apps": "แอปเดลิเวอรี (ค่า GP)",
  "/settings/devices": "อุปกรณ์นี้",
  "/settings/diagnostics": "ตรวจระบบ",
  "/settings/integrations": "การเชื่อมต่อ",
  "/settings/kitchen": "ครัวและบาร์",
  "/settings/member-privileges": "สิทธิ์สมาชิก",
  "/settings/member-tiers": "ระดับสมาชิก",
  "/settings/music-player": "เครื่องเล่นเพลง",
  "/settings/notifications": "ตั้งค่าแจ้งเตือน",
  "/settings/operations": "ตั้งค่างานหน้าร้าน",
  "/settings/payments": "ชำระเงินลูกค้า",
  "/settings/print-hub": "Print Hub",
  "/settings/receipt": "ใบเสร็จและเครื่องพิมพ์",
  "/settings/store": "ข้อมูลร้าน",
  "/settings/tables": "โต๊ะและ QR",
  "/settings/tax": "ข้อมูลภาษี",
  "/settings/team": "ทีมงาน",
  "/settings/voice": "สั่งงานด้วยเสียง",
  "/system": "ภาพรวมแพลตฟอร์ม",
  "/system/audit": "บันทึกความปลอดภัย",
  "/system/enterprise": "คำขอใช้งาน Enterprise",
  "/system/logs": "บันทึกระบบ",
  "/system/music-licenses": "ใบอนุญาตขอเพลง",
  "/system/pricing": "ราคาแพ็กเกจ",
  "/system/settings": "ตั้งค่าแพลตฟอร์ม",
  "/system/tenants": "ร้านในระบบ",
  "/system/tenants/[id]": "รายละเอียดร้าน",
  "/system/website-festivals": "วันเทศกาล",
  "/system/website-templates": "เทมเพลตเว็บไซต์ร้าน",
  "/login": "เข้าสู่ระบบ",
  "/register": "สมัครใช้งาน",
  "/reset-password": "รีเซ็ตรหัสผ่าน",
  "/update-password": "ตั้งรหัสผ่าน",
} as const;

export type PageRoute = keyof typeof PAGE_TITLES;

/** metadata ของหน้า เช่น `export const metadata = pageMetadata("/accounting")` */
export function pageMetadata(route: PageRoute): Metadata {
  return { title: `${PAGE_TITLES[route]} · StoreOS` };
}

const ROUTES = (Object.keys(PAGE_TITLES) as PageRoute[]).map((route) => ({ parts: route.split("/"), title: PAGE_TITLES[route] }));

/** ชื่อหน้าจากที่อยู่จริง (ชื่อตรงตัวชนะ [id]) — null = ไม่รู้จักหน้า */
export function pageTitleFor(pathname: string): string | null {
  const parts = pathname.replace(/\/+$/, "").split("/");
  const same = ROUTES.filter((route) => route.parts.length === parts.length);
  const exact = same.find((route) => route.parts.every((part, i) => part === parts[i]));
  const dynamic = same.find((route) => route.parts.every((part, i) => part.startsWith("[") || part === parts[i]));
  return (exact ?? dynamic)?.title ?? null;
}
