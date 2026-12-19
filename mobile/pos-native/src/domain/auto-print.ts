import type { KeyValueStorage } from './lan-printer';

/** ค่าในเครื่อง: พิมพ์ใบเสร็จอัตโนมัติหลังรับชำระ (ค่าเริ่มต้นปิด) */
export const AUTO_PRINT_KEY = 'storeos.receipt.autoPrint.v1';

export async function loadAutoPrint(storage: Pick<KeyValueStorage, 'getItem'>): Promise<boolean> {
  try { return (await storage.getItem(AUTO_PRINT_KEY)) === '1'; } catch { return false; }
}
export async function saveAutoPrint(storage: Pick<KeyValueStorage, 'setItem'>, on: boolean) {
  await storage.setItem(AUTO_PRINT_KEY, on ? '1' : '0');
}

/**
 * บิลที่เพิ่งรับชำระบนเครื่องนี้ — ใบเสร็จจะพิมพ์อัตโนมัติได้ครั้งเดียวต่อบิล
 * (เปิดใบเสร็จเดิมซ้ำจากหน้าบิลวันนี้ หรือ component mount ใหม่ ก็ไม่พิมพ์ซ้ำ)
 */
// อยู่ในหน่วยความจำจนแอปปิด: รหัสบิลละไม่กี่สิบไบต์ บิลที่ไม่ได้เปิดใบเสร็จค้างไว้ได้โดยไม่กระทบ
const fresh = new Set<string>();
export function markAutoPrint(orderId: string, demo: boolean) {
  if (!demo && orderId) fresh.add(orderId);
}
/** คืน true ครั้งเดียวสำหรับบิลที่ถูก mark ไว้ แล้วลบทิ้ง */
export function takeAutoPrint(orderId: string): boolean {
  return fresh.delete(orderId);
}

export type AutoPrintTarget = 'lan' | 'bt';
/** ถ้าบันทึกไว้ทั้งสองแบบ พิมพ์ทาง WiFi (เครื่องหน้าร้านหลัก, ไม่ต้องจับคู่ Bluetooth) */
export function autoPrintTarget(lan: unknown, bt: unknown): AutoPrintTarget | null {
  return lan ? 'lan' : bt ? 'bt' : null;
}

/** ผลพิมพ์ที่ถือว่า "ไม่ออก" → แสดงแถบแจ้งพร้อมปุ่มพิมพ์ใหม่ */
export function autoPrintFailed(state: 'confirmed' | 'submitted' | 'unknown' | 'error'): boolean {
  return state === 'unknown' || state === 'error';
}

export interface AutoPrintGate {
  demo: boolean; enabled: boolean | null; printersLoaded: boolean; paid: boolean;
  busy: boolean; paperReady: boolean;
}
/** พร้อมสั่งพิมพ์อัตโนมัติหรือยัง (ยังไม่ดึงสิทธิ์จาก takeAutoPrint) */
export function autoPrintReady(g: AutoPrintGate): boolean {
  return !g.demo && g.enabled === true && g.printersLoaded && g.paid && !g.busy && g.paperReady;
}
