import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CASH_SESSION_OPEN_ERROR, clockOutBlockCode } from "@/modules/attendance/clock-out-block";
import { formatClockOutBlockMessage } from "@/modules/operations/rules";

describe("clockOutBlockCode (dialog ในแอปตอนออกงานไม่ได้)", () => {
  it("แยกชนิดการบล็อกจากข้อความที่ clockOutAction ส่งจริง", () => {
    expect(clockOutBlockCode(CASH_SESSION_OPEN_ERROR)).toBe("cash_session_open");
    expect(clockOutBlockCode(formatClockOutBlockMessage([{ name: "ปิดร้าน" }]))).toBe("checklist_pending");
    expect(clockOutBlockCode("ไม่พบรายการที่รอลงชื่อออก")).toBeUndefined();
  });
  it("ข้อความปิดรอบเงินสดใน clockOutAction ยังตรงกับค่าคงที่", () => {
    expect(readFileSync("src/app/(dashboard)/attendance/actions.ts", "utf8")).toContain(`return { error: "${CASH_SESSION_OPEN_ERROR}" }`);
  });
});
