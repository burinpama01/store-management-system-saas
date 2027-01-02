// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

const m = vi.hoisted(() => ({
  role: "owner",
  sidePlan: true,
  sideCalls: 0,
  denied: [] as string[],
  tables: [] as string[],
  calls: [] as [string, string, unknown][],
  rows: {} as Record<string, { data: unknown[] | null; error: { message: string } | null }>,
  log: vi.fn(async (event: { level: string; source: string }) => void event),
}));

vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); }, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/modules/auth/guards", () => ({
  getResolvedCurrentPermissions: async () => ({
    user: { id: "u1" },
    ctx: { organizationId: "o1", storeId: "s1", role: m.role, storeTimezone: "Asia/Bangkok", reportDayStartHour: 0 },
    resolved: { can: (k: string) => !m.denied.includes(k) },
  }),
}));
vi.mock("@/modules/billing/billing-service", () => ({ getOrganizationBillingState: async () => ({}) }));
vi.mock("@/modules/billing/types", () => ({ canUseFeature: (_state: unknown, feature: string) => feature !== "sideSalesReport" || m.sidePlan, DEFAULT_BILLING_STATE: {}, explainFeatureLock: () => null }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/reports/insights-repository", () => ({ getSalesInsights: async () => ({ data: null, error: "ยอดขายล่ม" }) }));
vi.mock("@/modules/reports/side-sales-repository", () => ({ getSideSales: async () => { m.sideCalls += 1; return { data: null, error: "แยกฝั่งล่ม" }; } }));
vi.mock("@/modules/costing/break-even-repository", async (original) => ({
  ...(await original<typeof import("@/modules/costing/break-even-repository")>()), loadBreakEvenBasis: async () => null,
}));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => {
      m.tables.push(table);
      let page: [number, number] | null = null;
      const query: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) => {
          const r = m.rows[table] ?? { data: [], error: null };
          return Promise.resolve({ ...r, data: page && r.data ? r.data.slice(page[0], page[1] + 1) : r.data }).then(ok);
        },
      };
      for (const name of ["select", "order", "limit", "returns"]) query[name] = () => query;
      for (const name of ["eq", "gte", "lte"]) query[name] = (col: string, value: unknown) => { m.calls.push([table, `${name}:${col}`, value]); return query; };
      query.range = (a: number, b: number) => { page = [a, b]; return query; };
      return query;
    },
  }),
}));

import SalesInsightsPage from "@/app/(dashboard)/reports/insights/page";
import { getExpenseReport } from "@/modules/reports/expense-report-repository";

const row = (id: string, amount: string, note: string | null) => ({ id, date: "2026-11-10", amount, note, payment_method: null, category_id: "c1", category_name: "วัตถุดิบ" });
const open = async () => render(await SalesInsightsPage({ searchParams: Promise.resolve({ range: "custom", from: "2026-11-01", to: "2026-11-30" }) }));
const scope = { organizationId: "o1", storeId: "s1", userId: "u1" };

beforeEach(() => {
  m.sidePlan = true; m.sideCalls = 0; m.role = "owner"; m.denied = []; m.tables = []; m.calls = []; m.log.mockClear();
  m.rows = {
    transactions: { data: [row("t1", "150.50", "หมู กระเทียม"), row("t2", "40", null)], error: null },
    accounting_categories: { data: [{ id: "c1", name: "วัตถุดิบ", cost_type: null }], error: null },
    store_cost_budgets: { data: [{ id: "b1", kind: "monthly", cost_type: "rent", name: "ค่าเช่าที่", amount: "7000", useful_life_months: null, is_active: true }], error: null },
  };
});

describe("หน้ารายงานเชิงลึก — ส่วนรายจ่าย", () => {
  it.each(["manager", "cashier", "staff"])("%s ไม่เห็น และเซิร์ฟเวอร์ไม่อ่านรายจ่าย/งบเลย", async (role) => {
    m.role = role;
    const { container } = await open();
    expect(container.textContent).not.toContain("รายจ่าย");
    expect(container.textContent).not.toContain("ค่าเช่า");
    expect(m.tables).toEqual([]);
  });

  it("เจ้าของเห็นยอดรวม กดหมวดแล้วเห็นทีละรายการ และรู้ว่าค่าเช่ามาจากงบ", async () => {
    await open();
    expect(screen.getByText("฿7,190.50")).toBeTruthy();
    expect(screen.getByText("จากงบ เดือนละ ฿7,000")).toBeTruthy();
    expect(screen.queryByText("หมู กระเทียม")).toBeNull();
    const group = screen.getByRole("button", { name: /วัตถุดิบ/ });
    expect(group.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(group);
    expect(group.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("หมู กระเทียม")).toBeTruthy();
    expect(screen.getByText("ไม่มีโน้ต")).toBeTruthy();
  });

  it("ยอดขายโหลดไม่ได้ รายจ่ายยังแสดง · รายจ่ายโหลดไม่ได้ บอกตรง ๆ ไม่แสดงยอด", async () => {
    await open();
    expect(screen.getByText("ยอดขายล่ม")).toBeTruthy();
    document.body.innerHTML = "";
    m.rows.store_cost_budgets = { data: null, error: { message: "timeout" } };
    await open();
    expect(screen.getByRole("alert").textContent).toContain("โหลดรายจ่ายไม่สำเร็จ");
    expect(screen.queryByText("รายจ่ายรวม")).toBeNull();
  });
});

describe("หน้ารายงานเชิงลึก — ด่านแพ็กเกจของรายงานแยกบาร์กับครัว", () => {
  it("Premium ขึ้นไปอ่านข้อมูล · ต่ำกว่านั้นเซิร์ฟเวอร์ไม่อ่านเลย แต่ส่วนอื่นของหน้ายังเปิดได้", async () => {
    await open();
    expect(m.sideCalls).toBe(1);
    document.body.innerHTML = "";
    m.sidePlan = false; m.sideCalls = 0;
    await open();
    expect(m.sideCalls).toBe(0);
    expect(screen.getByText("฿7,190.50")).toBeTruthy();
  });
});

describe("getExpenseReport — คำขอไป Supabase", () => {
  it("กรองร้าน ประเภทรายจ่าย และช่วงวันที่เสมอ", async () => {
    await getExpenseReport(scope, "2026-11-01", "2026-11-30");
    expect(m.calls.filter(([t]) => t === "transactions").map(([, op, v]) => [op, v])).toEqual([
      ["eq:store_id", "s1"], ["eq:type", "expense"], ["gte:date", "2026-11-01"], ["lte:date", "2026-11-30"],
    ]);
    for (const table of ["accounting_categories", "store_cost_budgets"]) expect(m.calls).toContainEqual([table, "eq:store_id", "s1"]);
  });

  it("เกิน 1,000 รายการอ่านครบทุกหน้า", async () => {
    m.rows.transactions = { data: Array.from({ length: 2300 }, (_, i) => row(`t${i}`, "1", null)), error: null };
    const { data } = await getExpenseReport(scope, "2026-11-01", "2026-11-30");
    expect(data?.recordedTotal).toBe(2300);
    expect(m.tables.filter((t) => t === "transactions")).toHaveLength(3);
  });

  it.each(["transactions", "accounting_categories", "store_cost_budgets"])("อ่าน %s ไม่ได้ = ไม่คืนยอดที่ขาด และลง log", async (table) => {
    m.rows[table] = { data: null, error: { message: "timeout" } };
    const result = await getExpenseReport(scope, "2026-11-01", "2026-11-30");
    expect(result.data).toBeNull();
    expect(result.error).toBeTruthy();
    expect(m.log.mock.calls.at(-1)?.[0]).toMatchObject({ level: "error", source: "reports.expenses" });
  });

  it("log ไม่มียอดเงินหรือโน้ต", async () => {
    await getExpenseReport(scope, "2026-11-01", "2026-11-30");
    const text = JSON.stringify(m.log.mock.calls);
    expect(text).not.toContain("150.5");
    expect(text).not.toContain("กระเทียม");
  });
});
