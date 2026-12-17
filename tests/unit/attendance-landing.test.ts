import { describe, expect, it } from "vitest";
import { startsAtAttendance } from "@/modules/auth/attendance-landing";

describe("startsAtAttendance (หน้าแรก = ลงเวลา)", () => {
  it("พนักงานต่ำกว่า admin ที่ลงเวลาได้ เริ่มที่หน้าลงเวลา", () => {
    for (const role of ["manager", "cashier", "staff"]) expect(startsAtAttendance(role, true)).toBe(true);
  });
  it("admin / owner / super_admin ไม่ถูกพาไป", () => {
    for (const role of ["admin", "owner", "super_admin"]) expect(startsAtAttendance(role, true)).toBe(false);
  });
  it("ไม่มีสิทธิ์ลงเวลา = ไม่พาไป", () => {
    expect(startsAtAttendance("staff", false)).toBe(false);
  });
});
