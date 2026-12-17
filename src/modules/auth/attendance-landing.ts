/**
 * พนักงานหน้างาน (ต่ำกว่า admin = manager / cashier / staff) ที่มีสิทธิ์ลงเวลา: หน้าแรกคือหน้าลงเวลา
 * ใช้ร่วมกันระหว่างเว็บ (landingPathForCurrentUser) และแอป POS (parity-config.attendanceHome)
 * ไม่ล็อก — ไปหน้าอื่นเองได้หลังเข้างาน
 */
const FRONTLINE_ROLES = new Set(["manager", "cashier", "staff"]);

export function startsAtAttendance(role: string, canClock: boolean): boolean {
  return canClock && FRONTLINE_ROLES.has(role);
}
