import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { advanceToItem, backdateToItem, describeLeaveOverlap, leaveDayCount, leaveToItem, sortApprovalItems } from "@/modules/approvals/items";

const VIEWER = "11111111-1111-4111-8111-111111111111";
const EMP = "22222222-2222-4222-8222-222222222222";

const backdate = {
  id: "b1",
  userId: EMP,
  employeeName: "น้องซี",
  attendanceRecordId: null,
  date: "2026-12-20",
  clockInAt: "2026-12-20T02:00:00Z",
  clockOutAt: "2026-12-20T11:00:00Z",
  note: "ลืมกดเข้างาน",
  status: "pending" as const,
  decidedAt: null,
  decisionNote: null,
  createdAt: "2026-12-21T01:12:00Z",
};

const advance = {
  id: "a1",
  userId: EMP,
  status: "pending" as const,
  requestedAmount: 500,
  approvedAmount: null,
  reason: "ค่าเดินทาง",
  payMethod: "cash" as const,
  decidedAt: null,
  decisionNote: null,
  createdAt: "2026-12-21T03:00:00Z",
};

describe("หน้ารออนุมัติ — แปลงคำขอเป็นรายการ", () => {
  it("ลงเวลาย้อนหลังทั้งวัน แสดงเวลาเข้า-ออกตามเวลาร้าน", () => {
    const item = backdateToItem(backdate, VIEWER, "Asia/Bangkok");
    expect(item.highlight).toBe("09:00–18:00");
    expect(item.state).toBe("pending");
    expect(item.isOwn).toBe(false);
    expect(item.fields.map((f) => f.label)).toContain("เข้างาน");
  });

  it("ลืมกดออกงาน ขอเฉพาะเวลาออก ไม่แสดงเวลาเข้า", () => {
    const item = backdateToItem({ ...backdate, attendanceRecordId: "r1" }, VIEWER, "Asia/Bangkok");
    expect(item.highlight).toBe("ออก 18:00");
    expect(item.fields.map((f) => f.label)).not.toContain("เข้างาน");
    expect(item.subtitle).toContain("ลืมกดออกงาน");
  });

  it("คำขอของผู้ดูเองถูกทำเครื่องหมาย isOwn", () => {
    expect(backdateToItem({ ...backdate, userId: VIEWER }, VIEWER, "Asia/Bangkok").isOwn).toBe(true);
    expect(advanceToItem({ ...advance, userId: VIEWER }, "ฉัน", VIEWER, "Asia/Bangkok").isOwn).toBe(true);
  });

  it("เบิกเงิน: จ่ายแล้ว = อนุมัติแล้ว และแสดงยอดที่จ่ายจริง", () => {
    const pending = advanceToItem(advance, "น้องเอ", VIEWER, "Asia/Bangkok");
    expect(pending.highlight).toBe("฿500");
    expect(pending.amount).toBe(500);
    expect(pending.payMethod).toBe("cash");
    const paid = advanceToItem({ ...advance, status: "paid", approvedAmount: 300 }, "น้องเอ", VIEWER, "Asia/Bangkok");
    expect(paid.state).toBe("approved");
    expect(paid.highlight).toBe("฿300");
    expect(paid.fields.find((f) => f.label === "ยอดที่จ่าย")?.value).toBe("฿300");
  });

  it("เบิกเงินที่ไม่ระบุวิธีรับ ถือเป็นเงินสด (ตรงกับตัวอนุมัติเดิม)", () => {
    expect(advanceToItem({ ...advance, payMethod: null }, "น้องเอ", VIEWER, "Asia/Bangkok").payMethod).toBe("cash");
  });

  it("เรียง: รอ = เก่าสุดก่อน, เสร็จแล้ว = ตัดสินล่าสุดก่อน", () => {
    const a = backdateToItem({ ...backdate, id: "x", createdAt: "2026-12-01T00:00:00Z", decidedAt: "2026-12-05T00:00:00Z" }, VIEWER, "Asia/Bangkok");
    const b = backdateToItem({ ...backdate, id: "y", createdAt: "2026-12-02T00:00:00Z", decidedAt: "2026-12-03T00:00:00Z" }, VIEWER, "Asia/Bangkok");
    expect(sortApprovalItems([b, a], "pending").map((i) => i.id)).toEqual(["x", "y"]);
    expect(sortApprovalItems([b, a], "done").map((i) => i.id)).toEqual(["x", "y"]);
  });
});

describe("หน้ารออนุมัติ — สัญญากับตัวอนุมัติเดิม", () => {
  const root = process.cwd();
  const actions = readFileSync(join(root, "src/app/(dashboard)/approvals/actions.ts"), "utf8");
  const layout = readFileSync(join(root, "src/app/(dashboard)/layout.tsx"), "utf8");

  it("ใช้ตัวอนุมัติเดิม ไม่เขียนสถานะเอง", () => {
    expect(actions).toContain("decideBackdateRequestAction(");
    expect(actions).toContain("approveSalaryAdvanceAction(");
    expect(actions).toContain("rejectSalaryAdvanceAction(");
    expect(actions).not.toMatch(/from\("(attendance_backdate_requests|salary_advances)"\)[\s\S]{0,80}\.update\(/);
  });

  it("อนุมัติคำขอของตัวเองไม่ได้ ทั้งเบิกเงินและลงเวลา", () => {
    expect(actions).toContain("adv.userId === user.id");
    expect(actions).toContain("req.userId === user.id");
  });

  it("หน้าพนักงานก็อนุมัติเบิกเงินของตัวเองไม่ได้", () => {
    const staff = readFileSync(join(root, "src/app/(dashboard)/staff/advance-actions.ts"), "utf8");
    const approve = staff.slice(staff.indexOf("export async function approveSalaryAdvanceAction"), staff.indexOf("export async function rejectSalaryAdvanceAction"));
    expect(approve).toContain("adv.userId === user.id");
  });

  it("ลงเวลาย้อนหลัง: ตรวจว่าเป็นคำขอของสาขาที่เลือกก่อนส่งให้ RPC", () => {
    const guard = actions.indexOf("getBackdateRequestInStore(ctx.storeId, id)");
    const call = actions.indexOf("decideBackdateRequestAction(id");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(call);
  });

  it("เมนูรออนุมัติเห็นเฉพาะคนที่มีสิทธิ์จัดการเวลาทำงาน", () => {
    expect(layout).toMatch(/can\("attendance\.manage"\)\s*\n\s*\? \[\{ href: "\/approvals"/);
  });
});

describe("คำขอลา (A2)", () => {
  const root = process.cwd();
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const leave = {
    id: "l1",
    userId: EMP,
    employeeName: "น้องบี",
    leaveType: "sick" as const,
    dateFrom: "2026-12-30",
    dateTo: "2027-01-02",
    reason: "เป็นไข้",
    hasImage: true,
    status: "pending" as const,
    decidedAt: null,
    decisionNote: null,
    createdAt: "2026-12-22T01:00:00Z",
  };

  it("นับวันรวมวันแรกและวันสุดท้าย ข้ามปีได้", () => {
    expect(leaveDayCount("2026-12-30", "2027-01-02")).toBe(4);
    expect(leaveDayCount("2026-12-30", "2026-12-30")).toBe(1);
    expect(leaveToItem(leave, VIEWER, "Asia/Bangkok")).toMatchObject({ title: "ลาป่วย", highlight: "4 วัน", hasImage: true, isOwn: false });
  });

  it("เตือนเมื่อมีคนอื่นลาทับช่วง ไม่นับตัวเองและวันนอกช่วง", () => {
    const row = (userId: string, employeeName: string, date: string) => ({ userId, employeeName, date });
    expect(describeLeaveOverlap(leave, [row(EMP, "น้องบี", "2026-12-31"), row("u3", "น้องซี", "2027-01-03")])).toBeNull();
    expect(describeLeaveOverlap(leave, [row("u4", "น้องดี", "2026-12-31"), row("u4", "น้องดี", "2027-01-01")])).toBe("ช่วงนี้มีคนลาอยู่แล้ว 1 คน: น้องดี");
  });

  it("เตือนเมื่อคนอื่นขอลาช่วงเดียวกันและยังรออนุมัติ", () => {
    const other = { ...leave, id: "l2", userId: "u5", employeeName: "น้องอี", dateFrom: "2027-01-02", dateTo: "2027-01-05" };
    expect(describeLeaveOverlap(leave, [], [leave, other])).toBe("ขอลาช่วงเดียวกันและยังรออนุมัติ 1 คน: น้องอี");
    expect(describeLeaveOverlap(leave, [], [leave, { ...other, dateFrom: "2027-01-03" }])).toBeNull();
  });

  it("เปิดรูปแนบผ่านหน้ารออนุมัติต้องมีสิทธิ์จัดการเวลาทำงาน", () => {
    const src = read("src/app/(dashboard)/approvals/actions.ts");
    const body = src.slice(src.indexOf("export async function getLeaveImageAction"));
    expect(body.indexOf("await managerContext()")).toBeGreaterThan(-1);
    expect(body.indexOf("await managerContext()")).toBeLessThan(body.indexOf("getLeaveImageUrl("));
  });

  it("เปิดหน้าขอลาได้แม้ยังไม่ลงเวลาวันนี้", () => {
    expect(read("src/app/(dashboard)/layout.tsx")).toContain("!isOpenBeforeClockIn(path)");
    expect(read("src/modules/attendance/clock-in-gate.ts")).toContain('path === "/my-leave"');
  });

  it("แจ้งเตือนผู้อนุมัติไม่เปิดเผยเหตุผลการลา", () => {
    const src = read("src/app/(dashboard)/my-leave/actions.ts");
    const notify = src.slice(src.indexOf("notifyOwnerSafely({"), src.indexOf("refresh(ctx.storeId);"));
    expect(notify).not.toContain("reason");
  });

  it("migration: เขียนผ่าน RPC เท่านั้น, bucket ส่วนตัว, ห้ามอนุมัติของตัวเอง, ตรวจงวดปิดทั้งตอนขอและอนุมัติ", () => {
    const sql = read("supabase/migrations/20261228120000_leave_requests.sql");
    expect(sql).toContain("revoke insert, update, delete, truncate on table public.leave_requests from authenticated");
    expect(sql).toContain("values ('leave-evidence', 'leave-evidence', false)");
    expect(sql).toContain("v_req.user_id = v_uid");
    expect(sql.match(/if public\.leave_range_in_closed_payroll\(/g)).toHaveLength(2);
  });
});
