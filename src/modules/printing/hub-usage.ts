// ร้านนี้ "ใช้ Print Hub" ไหม (แผน Print Hub Reduction v1 — เฟส R1)
//
// ทุกหน้าขายเคยโพล /api/print/queue-health ทุก 25 วิ ทั้งที่ร้านส่วนใหญ่ไม่มี Hub เลย
// (วัด 2026-12-10: งานเข้าคิว Hub 7 วัน = 0) — โพลเฉพาะร้านที่ตั้งโหมด Print Hub
// ไม่ดู heartbeat: Hub ออฟไลน์นาน ๆ ยิ่งต้องตรวจ — งานที่เคลมค้างต้องถูกเปลี่ยนเป็น unknown ให้คนตัดสิน

import { getStorePrintMode, type StorePrintMode } from "./direct-print-repository";

export function isHubInUse(input: { printMode: StorePrintMode }): boolean {
  return input.printMode === "hub";
}

/** ใช้แคชโหมดพิมพ์ 30 วิของ getStorePrintMode — อ่านไม่ได้ = direct = ไม่ใช้ Hub (enqueue ก็ไม่รับงานเช่นกัน) */
export async function getStoreHubInUse(storeId: string): Promise<boolean> {
  return isHubInUse({ printMode: await getStorePrintMode(storeId) });
}
