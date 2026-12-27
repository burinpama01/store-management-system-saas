// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

type Row = Record<string, unknown>;
const m = vi.hoisted(() => ({
  role: "owner",
  rows: {} as Record<string, Row[]>,
  calls: [] as Array<{ table: string; op: string; args: unknown[] }>,
  log: vi.fn(async (event: Record<string, unknown>) => void event),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/costing", redirect: vi.fn() }));
vi.mock("@/modules/costing/access", async () => {
  const { canViewRent } = await import("@/modules/costing/access-policy");
  return {
    getCostingAccess: async () => ({
      user: { id: "u1" },
      ctx: { organizationId: "o1", storeId: "s1", role: m.role },
      decision: ["owner", "admin", "manager"].includes(m.role) ? { allowed: true, canEdit: true } : { allowed: false, reason: "role", message: "ดูได้เฉพาะผู้จัดการขึ้นไป" },
      canViewRent: canViewRent(m.role),
    }),
  };
});
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/catalog/repository", () => ({ listProducts: async () => ({ data: [], error: null }) }));
vi.mock("@/modules/costing/repository", () => ({
  loadCostingWorkspace: async () => ({
    data: { ingredients: [], recipeLines: [], productSettings: [], templates: [], settings: { openDaysPerMonth: 26, targetProfitMonthly: 0, otherVariablePct: 0, targetFoodCostPct: 30, priceRounding: "none" } },
    error: null,
  }),
}));
vi.mock("@/modules/reports/insights-repository", () => ({
  // ขาย 300 ชิ้น กำไรส่วนเกินชิ้นละ 40
  getSalesInsights: async () => ({ data: { products: [{ productId: "p1", name: "ลาเต้", qty: 300, revenue: 18000, cost: 6000, costedQty: 300 }] }, error: null }),
}));
vi.mock("@/modules/costing/typical-options", () => ({ soldUnitCost: () => 20, typicalPlate: () => ({ price: 0, ingredientCost: null }) }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => {
      let or = "";
      // แทนการกรองของฐานข้อมูล: .or() ของหมวด = เลือกหมวดค่าเช่า, ของรายจ่าย = ตัดหมวดค่าเช่าออก (withoutRentFilter)
      const rows = () => (m.rows[table] ?? []).filter((r) => !or
        || (table === "accounting_categories" ? r.cost_type === "rent" || String(r.name).includes("ค่าเช่า") : !or.includes(String(r.category_id))));
      const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok) };
      for (const op of ["select", "order", "limit", "eq", "neq", "not", "or", "gte", "lte", "range", "update", "insert", "delete"]) {
        query[op] = (...args: unknown[]) => { m.calls.push({ table, op, args }); if (op === "or") or = String(args[0]); return query; };
      }
      query.maybeSingle = async () => ({ data: null, error: null });
      return query;
    },
  }),
}));

import CostingOverviewPage from "@/app/(dashboard)/costing/page";
import BreakEvenPage from "@/app/(dashboard)/costing/break-even/page";
import { deleteCostBudgetAction, saveCostBudgetAction, setCategoryCostTypeAction } from "@/app/(dashboard)/costing/break-even/actions";
import { canViewRent } from "@/modules/costing/access-policy";
import { isRentCost } from "@/modules/costing/break-even";
import { listCostBudgets, loadBreakEvenBasis } from "@/modules/costing/break-even-repository";

const ID = "11111111-1111-4111-8111-111111111111";
const bud = (id: string, cost_type: string, name: string, amount: string, kind = "monthly") => ({ id, kind, cost_type, name, amount, useful_life_months: kind === "startup" ? 10 : null, is_active: true });
const input = { id: null, kind: "monthly" as const, costType: "utility" as const, name: "ค่าไฟ", amount: 1, usefulLifeMonths: null, isActive: true };
const wrote = () => m.calls.some((c) => ["update", "insert", "delete"].includes(c.op));

beforeEach(() => {
  m.role = "owner"; m.calls = []; m.log.mockClear();
  m.rows = {
    store_cost_budgets: [bud("b1", "rent", "ที่ร้าน", "7123"), bud("b2", "other", "ค่าเช่าโกดัง", "911"), bud("b3", "rent", "มัดจำ", "5550", "startup"), bud("b4", "utility", "ค่าไฟ", "2500")],
    accounting_categories: [{ id: "c1", name: "ค่าเช่าที่", cost_type: null }, { id: "c2", name: "สถานที่", cost_type: "rent" }, { id: "c3", name: "สาธารณูปโภค", cost_type: "utility" }],
    transactions: [{ id: "t1", amount: "7321", category_id: "c1" }, { id: "t2", amount: "432", category_id: "c2" }, { id: "t3", amount: "2222", category_id: "c3" }],
  };
});

describe("งบค่าเช่าในหน้าจุดคุ้มทุน", () => {
  it.each([["super_admin", true], ["owner", true], ["admin", true], ["manager", false], ["cashier", false], ["staff", false], ["", false]])("%s เห็นค่าเช่า = %s", (role, expected) => {
    expect(canViewRent(role as string)).toBe(expected);
  });

  it("นับเป็นค่าเช่าทั้งตามประเภทและตามชื่อ", () => {
    expect(isRentCost({ costType: "rent", name: "ที่ร้าน" })).toBe(true);
    expect(isRentCost({ costType: null, name: "ค่าเช่าโกดัง" })).toBe(true);
    expect(isRentCost({ costType: "utility", name: "ค่าไฟ" })).toBe(false);
  });

  it.each(["owner", "admin"])("%s เห็นรายการ ยอดรวม และยอดจริงของค่าเช่าครบ", async (role) => {
    m.role = role;
    const text = render(await BreakEvenPage()).container.textContent ?? "";
    // 7123 + 911 + 2500 + ค่าเสื่อม 555
    for (const s of ["ที่ร้าน", "ค่าเช่าโกดัง", "฿7,123", "฿11,089", "฿432", "มัดจำ"]) expect(text).toContain(s);
    expect(text).not.toContain("ไม่รวมค่าเช่า");
  });

  it("ผู้จัดการ: ข้อมูลที่ส่งไปเบราว์เซอร์ไม่มีค่าเช่า และทุกยอดคิดจากงบที่เหลือ", async () => {
    m.role = "manager";
    const page = await BreakEvenPage();
    const payload = JSON.stringify(page);
    for (const s of ["7123", "911", "5550", "7321", "432", "ค่าเช่าโกดัง", "มัดจำ", "\"rent\""]) expect(payload).not.toContain(s);
    const { container } = render(page);
    const text = container.textContent ?? "";
    expect(text).toContain("ตัวเลขในหน้านี้ยังไม่รวมค่าเช่า");
    expect(text).toContain("ต้นทุนคงที่/เดือน (ไม่รวมค่าเช่า)฿2,500");
    // 2500 ÷ 40 = 63 ชิ้น/เดือน (ถ้ามีค่าเช่าปนจะเป็น 278)
    expect(text).toContain("= 63 ชิ้น/เดือน");
    expect(text).toContain("฿2,222");
    expect([...container.querySelectorAll("option")].map((o) => o.value)).not.toContain("rent");
  });

  it("พนักงานเปิดหน้าไม่ได้ และเซิร์ฟเวอร์ไม่อ่านงบ", async () => {
    m.role = "staff";
    render(await BreakEvenPage());
    expect(m.calls).toEqual([]);
  });

  it("การ์ดในหน้าต้นทุนใช้ยอดเดียวกัน จึงเอามาลบกันหาค่าเช่าไม่ได้", async () => {
    expect(render(await CostingOverviewPage()).container.textContent).toContain("ต้นทุนคงที่ 11,089");
    cleanup();
    m.role = "manager";
    expect(render(await CostingOverviewPage()).container.textContent).toContain("ต้นทุนคงที่ (ไม่รวมค่าเช่า) 2,500");
  });

  it("คำแนะนำจุดคุ้มทุนในรายงานเชิงลึก: ผู้จัดการไม่ได้ฐานคำนวณเลย", async () => {
    expect((await loadBreakEvenBasis("s1", true))?.fixedMonthly).toBe(11089);
    m.calls = [];
    expect(await loadBreakEvenBasis("s1", false)).toBeNull();
    expect(m.calls).toEqual([]);
    expect((await listCostBudgets("s1", false)).data.map((b) => b.id)).toEqual(["b4"]);
  });

  it("ผู้จัดการเพิ่ม/เปลี่ยนเป็นค่าเช่าไม่ได้ และมี log โดยไม่เก็บยอด", async () => {
    m.role = "manager";
    for (const r of [
      await saveCostBudgetAction({ ...input, costType: "rent" }),
      await saveCostBudgetAction({ ...input, name: "ค่าเช่าที่" }),
      await setCategoryCostTypeAction({ categoryId: ID, costType: "rent" }),
    ]) expect(r.error).toContain("เฉพาะเจ้าของร้านและแอดมิน");
    expect(wrote()).toBe(false);
    expect(m.log).toHaveBeenCalledTimes(3);
    expect(m.log.mock.calls[0][0]).toMatchObject({ level: "warn", source: "costing.break_even", actorUserId: "u1" });
  });

  it("ผู้จัดการส่ง id ของค่าเช่ามาแก้/ลบ/เปลี่ยนประเภทหมวด: คำสั่งถูกกรองไม่ให้โดนแถวค่าเช่า", async () => {
    m.role = "manager";
    await saveCostBudgetAction({ ...input, id: ID });
    await deleteCostBudgetAction(ID);
    await setCategoryCostTypeAction({ categoryId: ID, costType: "other" });
    expect(m.calls.filter((c) => c.op === "neq").map((c) => c.args)).toEqual([["cost_type", "rent"], ["cost_type", "rent"]]);
    expect(m.calls.filter((c) => c.op === "not").map((c) => c.args)).toEqual(Array(3).fill(["name", "like", "%ค่าเช่า%"]));
    expect(m.calls.find((c) => c.op === "or")?.args).toEqual(["cost_type.is.null,cost_type.neq.rent"]);
  });

  it("เจ้าของแก้ค่าเช่าได้ตามเดิม ไม่มีตัวกรอง", async () => {
    expect((await saveCostBudgetAction({ ...input, id: ID, costType: "rent", name: "ค่าเช่าที่" })).error).toBeNull();
    expect(wrote()).toBe(true);
    expect(m.calls.some((c) => ["neq", "not", "or"].includes(c.op))).toBe(false);
  });

  it("migration ปิดสิทธิ์ระดับฐานข้อมูลด้วยกติกาเดียวกัน ทั้งอ่านและเขียน", () => {
    const sql = readFileSync("supabase/migrations/20270104120000_rent_budget_admin_only.sql", "utf8");
    expect(sql.match(/'admin'\)/g)).toHaveLength(2);
    expect(sql.match(/'manager'\) and cost_type <> 'rent' and name not like '%ค่าเช่า%'/g)).toHaveLength(2);
  });
});
