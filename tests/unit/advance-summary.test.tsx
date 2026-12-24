// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

const m = vi.hoisted(() => ({ payroll: vi.fn(), advances: vi.fn(), payouts: vi.fn(), cycles: vi.fn(), profiles: vi.fn(), settings: {} as Record<string, unknown>, action: vi.fn() }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceClient: async () => ({
    from: (table: string) => {
      const result = () => (table === "stores" ? { data: { timezone: "Asia/Bangkok", closing_time: null }, error: null } : { data: m.profiles(), error: null });
      const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok) };
      query.select = () => query;
      const filters: Record<string, string> = {};
      query.eq = (col: string, value: string) => { filters[col] = value; return query; };
      query.maybeSingle = async () => (table === "stores" ? result() : { data: (m.profiles() as { user_id: string }[]).find((p) => p.user_id === filters.user_id) ?? null, error: null });
      return query;
    },
  }),
}));
vi.mock("@/modules/hr/advanced/store-payroll", () => ({
  computeStorePayroll: m.payroll,
  getAdvancedPayrollAccess: async () => ({ entitled: true, stored: m.settings, settings: m.settings }),
}));
vi.mock("@/modules/hr/advanced/repository", async (original) => ({
  ...(await original<typeof import("@/modules/hr/advanced/repository")>()),
  listSalaryAdvances: m.advances, listWeeklyPayouts: m.payouts, getCashOnHand: async () => ({ amount: 5000, sessionOpen: true }),
}));
vi.mock("@/modules/hr/advanced/pay-cycle-repository", async (original) => ({
  ...(await original<typeof import("@/modules/hr/advanced/pay-cycle-repository")>()), listEmployeePayCycles: m.cycles,
}));
vi.mock("@/modules/hr/advanced/weekly", async (original) => ({
  ...(await original<typeof import("@/modules/hr/advanced/weekly")>()),
  workedDayPay: (line: { base: number }) => ({ basePay: line.base, workedDays: 5 }),
}));
vi.mock("@/app/(dashboard)/staff/advance-actions", () => ({ getAdvanceSummariesAction: m.action }));

import { DEFAULT_ADVANCED_PAYROLL_SETTINGS } from "@/modules/hr/advanced/settings";
import { getAdvanceAvailability, listAdvanceSummaries } from "@/modules/hr/advanced/salary-advance-service";
import { AdvanceSummaryPanel } from "@/app/(dashboard)/staff/AdvanceSummaryPanel";

const now = new Date("2026-12-24T09:10:00Z");
const scope = { organizationId: "o1", storeId: "s1", now };
const advance = (userId: string, status: string, amount: number, cycleStart: string, deducted = 0) => ({
  id: `${userId}-${status}-${amount}`, userId, status, requestedAmount: amount, approvedAmount: status === "paid" ? amount : null, cycleStart, deducted,
});
let rowsByUser: Record<string, ReturnType<typeof advance>[]>;
const base: Record<string, number> = { a: 3000, b: 2000, w: 900 };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m.settings, DEFAULT_ADVANCED_PAYROLL_SETTINGS, {
    payCycleStartDay: 9, advanceMaxPercent: 100, advanceMaxAmount: null, advanceMaxRequests: null,
    switches: { ...DEFAULT_ADVANCED_PAYROLL_SETTINGS.switches, salaryAdvance: true, weeklyPay: true, payCycle: true },
  });
  m.profiles.mockReturnValue([
    { user_id: "a", pay_frequency: "monthly", employment_end_date: null },
    { user_id: "b", pay_frequency: "weekly_advance", employment_end_date: null },
    { user_id: "w", pay_frequency: "weekly", employment_end_date: null },
    { user_id: "gone", pay_frequency: "monthly", employment_end_date: "2026-12-01" },
    { user_id: "other", pay_frequency: "monthly", employment_end_date: null },
  ]);
  m.cycles.mockResolvedValue(new Map());
  m.payouts.mockResolvedValue([{ userId: "b", weekStart: "2026-12-14", weekEnd: "2026-12-20", amount: 500 }]);
  m.payroll.mockResolvedValue({
    lines: ["a", "b", "w"].map((userId) => ({ userId, employeeName: `คน ${userId}`, base: base[userId], otPay: userId === "a" ? 76.92 : 0 })),
    profiles: [{ userId: "a", payFrequency: "monthly" }, { userId: "b", payFrequency: "weekly_advance" }, { userId: "w", payFrequency: "weekly" }],
    hrSettings: {},
  });
  rowsByUser = {
    a: [advance("a", "pending", 600, "2026-12-09"), advance("a", "cancelled", 500, "2026-12-09"), advance("a", "paid", 900, "2026-12-09"), advance("a", "paid", 1000, "2026-12-09")],
    b: [advance("b", "paid", 300, "2026-11-09", 100)],
    w: [],
  };
  m.advances.mockImplementation(async (_store: string, opts: { userId: string }) => rowsByUser[opts.userId] ?? []);
});

describe("สรุปการเบิกรายคน", () => {
  it("แยกค่าแรง เบิกไปแล้ว รออนุมัติ เบิกได้อีก และยอดค้างจากรอบก่อน", async () => {
    const { rows } = await listAdvanceSummaries(scope);
    expect(rows.map((r) => r.userId)).toEqual(["a", "b", "w"]);
    expect(rows[0]).toMatchObject({ earned: 3076.92, paidInCycle: 1900, pending: 600, carriedOver: 0, available: 576.92 });
    expect(rows[1]).toMatchObject({ earned: 2000, paidInCycle: 0, carriedOver: 200, weeklyPaidInCycle: 500, available: 1300 });
    expect(rows[2]).toMatchObject({ earned: 900, available: 900, cycleStart: "2026-12-21", cycleEnd: "2026-12-27" });
  });

  it("ตรงกับยอดที่ใช้ตรวจตอนพนักงานขอเบิกทุกคน", async () => {
    Object.assign(m.settings, { advanceMaxPercent: 80, advanceMaxAmount: 2600 });
    const { rows, maxPercent } = await listAdvanceSummaries(scope);
    expect(maxPercent).toBe(80);
    for (const row of rows) {
      const single = await getAdvanceAvailability({ ...scope, userId: row.userId });
      expect([row.earned, row.available, row.blockedReason, row.weeklyPaidInCycle, row.cycleStart, row.cycleEnd])
        .toEqual([single.earned, single.cap.available, single.cap.blockedReason, single.weeklyPaidInCycle, single.cycle.start, single.cycle.end]);
    }
  });

  it("คำนวณเงินเดือนครั้งเดียวต่อรอบ ไม่ใช่ต่อคน และไม่ดึงคนที่ลาออกแล้ว", async () => {
    await listAdvanceSummaries(scope);
    expect(m.payroll).toHaveBeenCalledTimes(2);
    expect(m.payouts).toHaveBeenCalledTimes(1);
    expect(m.advances.mock.calls.map((c) => c[1].userId).sort()).toEqual(["a", "b", "w"]);
  });

  it("คำขอที่กำลังอนุมัติไม่ถูกนับซ้ำ (เส้นทางเดิม)", async () => {
    const single = await getAdvanceAvailability({ ...scope, userId: "a", excludeAdvanceId: "a-pending-600" });
    expect(single.cap.available).toBe(1176.92);
  });
});

describe("ตารางบนหน้าพนักงาน", () => {
  const row = { userId: "a", name: "น้องมิว", cycleStart: "2026-12-09", cycleEnd: "2027-01-08", earned: 3076.92, paidInCycle: 1900, pending: 600, carriedOver: 0, weeklyPaidInCycle: 0, available: 576.92, blockedReason: null };

  it("แสดงครบ 4 ช่อง และคำนวณใหม่เมื่อคำขอเปลี่ยน", async () => {
    m.action.mockResolvedValue({ maxPercent: 100, rows: [row], error: null });
    const view = render(<AdvanceSummaryPanel version="1" />);
    const table = within(await screen.findByRole("region", { name: "ตารางสรุปการเบิกรายคน" }));
    expect(table.getAllByRole("cell").slice(1).map((c) => c.textContent)).toEqual(["฿3,076.92", "฿1,900.00", "฿600.00", "฿576.92"]);
    view.rerender(<AdvanceSummaryPanel version="2" />);
    expect(screen.getByRole("status").textContent).toContain("กำลังคำนวณ");
    await waitFor(() => expect(m.action).toHaveBeenCalledTimes(2));
  });

  it("โหลดไม่ได้ = แจ้งและลองใหม่ได้ ไม่โชว์ยอด 0", async () => {
    m.action.mockResolvedValueOnce({ maxPercent: 100, rows: [], error: "คำนวณสรุปการเบิกไม่สำเร็จ" }).mockResolvedValue({ maxPercent: 100, rows: [row], error: null });
    render(<AdvanceSummaryPanel version="1" />);
    expect((await screen.findByRole("alert")).textContent).toContain("ไม่สำเร็จ");
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByText("น้องมิว")).toBeTruthy();
  });
});
