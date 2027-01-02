/** หน้าลงเวลาแบบบอกเหตุผลว่าทำไมถูกพามา */
export const ATTENDANCE_REQUIRED_HREF = "/attendance?required=1";

/** กะที่เข้างานภายในกี่ชั่วโมงถึงนับว่า "ยังทำงานอยู่" — กะดึกข้ามเที่ยงคืนยังนับ กะที่ลืมกดออกนานแล้วไม่นับ */
export const RECENT_SHIFT_HOURS = 16;

export function recentShiftSince(now: Date): string {
  return new Date(now.getTime() - RECENT_SHIFT_HOURS * 60 * 60 * 1000).toISOString();
}

/** ขอลา/อนุมัติ ต้องเปิดได้แม้ยังไม่ลงเวลา (คนป่วยอยู่บ้านไม่มีทางลงเวลาก่อน)
 *  สมุดหุ้นส่วนด้วย: หุ้นส่วนที่ออกเงินอย่างเดียวไม่ได้มาทำงาน ต้องดูได้โดยไม่ต้องลงเวลา */
export function isOpenBeforeClockIn(path: string): boolean {
  return path === "/attendance" || path === "/my-leave" || path === "/approvals" || path === "/partners";
}

/**
 * เปิดหน้าเต็ม (พิมพ์ลิงก์/รีเฟรชเบราว์เซอร์) เท่านั้นที่ขอ text/html
 * — router.refresh(), เปลี่ยนหน้าในแอป และ server action ขอข้อมูล ไม่ใช่เอกสาร
 */
export function isDocumentRequest(accept: string | null): boolean {
  return (accept ?? "").includes("text/html");
}
