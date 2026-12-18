/** ข้อความที่ clockOutAction ใช้บล็อกการออกงาน — แยกไว้ให้แอปรู้ชนิดได้โดยไม่ต้องเทียบข้อความเอง */
export const CASH_SESSION_OPEN_ERROR = "กรุณาปิดรอบเงินสดก่อนออกงาน";
const CHECKLIST_PREFIX = "ยังออกงานไม่ได้ — ทำเช็กลิสต์ให้เสร็จก่อน";

export type ClockOutBlockCode = "cash_session_open" | "checklist_pending";

/** รหัสให้แอปเปิด dialog ที่ตรงเรื่อง (ไปปิดกะเงินสด / ทำเช็กลิสต์) — undefined = error อื่น */
export function clockOutBlockCode(error: string): ClockOutBlockCode | undefined {
  if (error === CASH_SESSION_OPEN_ERROR) return "cash_session_open";
  if (error.startsWith(CHECKLIST_PREFIX)) return "checklist_pending";
  return undefined;
}
