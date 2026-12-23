/** หน้าลงเวลาแบบบอกเหตุผลว่าทำไมถูกพามา */
export const ATTENDANCE_REQUIRED_HREF = "/attendance?required=1";

/** ขอลา/อนุมัติ ต้องเปิดได้แม้ยังไม่ลงเวลา (คนป่วยอยู่บ้านไม่มีทางลงเวลาก่อน) */
export function isOpenBeforeClockIn(path: string): boolean {
  return path === "/attendance" || path === "/my-leave" || path === "/approvals";
}

/**
 * เปิดหน้าเต็ม (พิมพ์ลิงก์/รีเฟรชเบราว์เซอร์) เท่านั้นที่ขอ text/html
 * — router.refresh(), เปลี่ยนหน้าในแอป และ server action ขอข้อมูล ไม่ใช่เอกสาร
 */
export function isDocumentRequest(accept: string | null): boolean {
  return (accept ?? "").includes("text/html");
}
