/**
 * เวอร์ชันของโปรแกรม StoreOS POS (Windows, พิมพ์ตรง IP) ที่ลิงก์ดาวน์โหลดบนเว็บแจกอยู่
 *
 * ต้องตรงกับ <Version> ใน windows/StoreOS.PosLauncher/StoreOS.PosLauncher.csproj (มีเทสต์บังคับ)
 * ไฟล์ zip อยู่บน GitHub Releases tag `pos-launcher-v<เวอร์ชัน>` (ไฟล์ 66MB เกินเพดาน Supabase storage)
 * ปล่อยรุ่นใหม่ = build zip → สร้าง release ให้เสร็จก่อน → ขยับค่าชุดนี้ → deploy เว็บ
 */
export const POS_LAUNCHER_VERSION = "1.4.0";

/** SHA-256 (hex) ของ storeos-pos-launcher-<เวอร์ชัน>.zip บน release จริง — ให้ร้าน/ซัพพอร์ตตรวจไฟล์ได้ */
export const POS_LAUNCHER_SHA256 = "b8ea062477bc095051c7da2b14a56544a1b32ce38af8f1b4aeb2ffcc208c207c";

export const POS_LAUNCHER_SIZE_BYTES = 68_217_958;

export const POS_LAUNCHER_RELEASE_BASE =
  "https://github.com/burinpama01/store-management-system-saas/releases/download";

export function posLauncherDownloadUrl(version: string = POS_LAUNCHER_VERSION): string {
  return `${POS_LAUNCHER_RELEASE_BASE}/pos-launcher-v${version}/storeos-pos-launcher-${version}.zip`;
}
