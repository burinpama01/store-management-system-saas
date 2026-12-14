// ครัวสำรอง (แผน Print Hub Reduction and Direct Print v1 — เฟส R3b) — ใช้ได้ทั้ง browser และ server
//
// เครื่องพิมพ์ของสถานีเชื่อมต่อไม่ได้ (ผล "failed" = ยังไม่ได้ส่งข้อมูลออกไป) → พิมพ์ที่เครื่องพิมพ์หลักแทน
// ผล "unknown" (ส่งไปบางส่วน อาจออกกระดาษแล้ว) ห้ามส่งเครื่องสำรอง — จะได้ตั๋วซ้ำสองที่
// ป้ายนำหน้าเป็น ASCII เพราะไบต์ตั๋วเป็นภาพ raster ที่สร้างไว้แล้ว ข้อความไทยแบบ text mode พิมพ์ไม่ออกทุกเครื่อง

import { bytesToBase64 } from "./print-job-base64";
import { CMD } from "./escpos";

export const KITCHEN_BACKUP_BANNER = "*** KITCHEN BACKUP ***\n";

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(base64, "base64"));
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** เติมป้าย "KITCHEN BACKUP" ไว้หัวตั๋ว โดยไม่แตะไบต์ตั๋วเดิม — คนหน้าร้านรู้ว่าต้องส่งต่อเข้าครัว */
export function prependKitchenBackupBanner(payloadBase64: string): string {
  const label = Array.from(KITCHEN_BACKUP_BANNER, (char) => char.charCodeAt(0));
  const banner = [
    ...CMD.INIT,
    ...CMD.ALIGN_CENTER,
    ...CMD.BOLD_ON,
    ...CMD.DOUBLE_BOTH,
    ...label,
    ...CMD.NORMAL_SIZE,
    ...CMD.BOLD_OFF,
    ...CMD.ALIGN_LEFT,
    ...CMD.LF,
  ];
  const original = base64ToBytes(payloadBase64);
  const merged = new Uint8Array(banner.length + original.length);
  merged.set(banner, 0);
  merged.set(original, banner.length);
  return bytesToBase64(merged);
}

/** ผลแบบไหนที่ส่งเครื่องสำรองได้ — failed เท่านั้น (unknown อาจออกไปแล้ว) */
export function shouldUseKitchenFailover(outcome: "printed" | "failed" | "unknown", hasFallback: boolean): boolean {
  return hasFallback && outcome === "failed";
}
