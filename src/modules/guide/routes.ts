/**
 * แยกจากเนื้อหาบท เพราะไฟล์นี้ถูกโหลดใน proxy และทุกหน้าหลังร้าน — ห้าม import chapters.ts ที่นี่
 * หน้าในระบบ → บทที่ปุ่ม "วิธีใช้" พาไป (ค่าว่าง = สารบัญ)
 */
export const GUIDE_ROUTES: Readonly<Record<string, string>> = {
  "/dashboard": "",
  "/catalog": "menu",
  "/pos": "sell",
  "/settings/receipt": "printer",
  "/settings/devices": "printer",
  "/settings/print-hub": "printer",
  "/settings/team": "team",
  "/attendance": "attendance",
  "/my-leave": "attendance",
  "/approvals": "attendance",
  "/qr-orders": "tables",
  "/settings/tables": "tables",
  "/settings/kitchen": "tables",
  "/ops": "checklist",
  "/ops/history": "checklist",
  "/ops/templates": "checklist",
  "/ops/templates/library": "checklist",
  "/settings/operations": "checklist",
  "/accounting": "accounting",
  "/reports": "reports",
  "/reports/insights": "reports",
  "/settings/notifications": "reports",
  "/staff": "payroll",
  "/my-payslips": "payroll",
  "/my-advance": "payroll",
  "/my-profile": "payroll",
  "/settings/delivery-apps": "delivery-apps",
  "/costing": "costing",
  "/costing/ingredients": "costing",
  "/costing/menu": "costing",
  "/costing/break-even": "costing",
  "/stock": "stock",
  "/purchase-bills": "stock",
  "/costing/inventory": "stock",
  "/costing/purchases": "stock",
  "/costing/restock": "stock",
  "/costing/suppliers": "stock",
  "/costing/usage": "stock",
  "/customers": "members",
  "/customers/missions": "members",
  "/customers/passes": "members",
  "/customers/stats": "members",
  "/reports/prepaid-passes": "members",
  "/settings/member-privileges": "members",
  "/settings/member-tiers": "members",
  "/website": "online",
  "/website/orders": "online",
  "/settings/payments": "online",
  "/settings/customer-display": "display",
  "/settings/ad-self-serve": "display",
  "/music-requests": "display",
  "/settings/music-player": "display",
  "/pos/grocery": "special",
  "/buffet": "special",
  "/settings/buffet": "special",
  "/consignment": "special",
  "/consignment/products": "special",
  "/consignment/receive": "special",
  "/consignment/report": "special",
  "/settings/branches": "special",
  "/partners": "special",
  "/settings/voice": "special",
};

/** หน้าที่ยังไม่มีบท = null (ไม่แสดงปุ่มที่กดแล้วไม่ได้คำตอบ) */
export function guideHrefFor(pathname: string | null): string | null {
  const path = (pathname ?? "").replace(/\/+$/, "");
  if (!Object.hasOwn(GUIDE_ROUTES, path)) return null;
  const slug = GUIDE_ROUTES[path];
  return slug ? `/guide/${slug}` : "/guide";
}

/** หน้าคู่มือเป็นหน้านิ่ง ไม่มีข้อมูลร้าน — proxy ปล่อยผ่านโดยไม่เรียก Supabase */
export function isGuidePath(pathname: string): boolean {
  return pathname === "/guide" || pathname.startsWith("/guide/");
}
