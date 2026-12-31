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
