// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

type Row = Record<string, unknown>;
const m = vi.hoisted(() => ({
  role: "owner",
  catError: false,
  duplicate: false,
  calls: [] as Array<{ table: string; op: string; args: unknown[] }>,
  log: vi.fn(async (event: Record<string, unknown>) => void event),
  requestBackdate:vi.fn(async()=>({error:null,status:"pending"})),
}));
const ID = (n: number) => `${n}1111111-1111-4111-8111-111111111111`;
const cat = (n: number, name: string, type: string, cost_type: string | null): Row => ({ id: ID(n), store_id: "s1", organization_id: "o1", name, type, cost_type, is_default: false, sort_order: n });
const CATS = [cat(1, "สถานที่", "expense", "rent"), cat(2, "ค่าเช่าโกดัง", "expense", null), cat(3, "จิปาถะ", "expense", null), cat(4, "รับค่าเช่าตู้", "income", null)];
const tx = (n: number, c: Row, amount: number, note: string | null = null): Row => ({ id: ID(n), store_id: "s1", organization_id: "o1", type: c.type, category_id: c.id, category_name: c.name, amount, payment_method: "cash", note, date: "2026-12-20", order_id: null, created_by_user_id: "u1" });
const TXS = [tx(5, CATS[0], 7123), tx(6, CATS[1], 913), tx(7, CATS[2], 834, "จ่ายค่าเช่า ธ.ค."), tx(8, CATS[2], 56), tx(9, CATS[3], 321, "ค่าเช่าตู้")];

/** จำลองเงื่อนไข .or() ของ withoutRentFilter กับข้อมูล (ไวยากรณ์จริงตรวจกับ PostgREST ในเครื่องแล้ว) */
function rowsFor(table: string, calls: typeof m.calls): Row[] {
  const or = calls.find((c) => c.op === "or")?.args[0] as string | undefined;
  if (table === "transaction_images") return [];
  let rows = table === "transactions" ? TXS : CATS;
  if (or && table === "accounting_categories") rows = rows.filter((r) => r.type === "expense" && (r.cost_type === "rent" || String(r.name).includes("ค่าเช่า")));
  if (or && table === "transactions") {
    const ids = /category_id\.not\.in\.\(([^)]*)\)/.exec(or)?.[1].split(",") ?? [];
    rows = rows.filter((r) => r.type !== "expense" || (!String(r.category_name).includes("ค่าเช่า") && !String(r.note ?? "").includes("ค่าเช่า") && !ids.includes(String(r.category_id))));
  }
  const id = calls.find((c) => c.op === "eq" && c.args[0] === "id")?.args[1];
  return id ? rows.filter((r) => r.id === id) : rows;
}

vi.mock("@/modules/accounting/backdate-requests", () => ({ listFinanceBackdates: async()=>({data:[],error:null}),requestFinanceBackdate:m.requestBackdate,decideFinanceBackdate:async()=>({error:null}) }));
vi.mock("@/modules/attendance/date", async(original)=>({...await original<typeof import("@/modules/attendance/date")>(),getStoreLocalDate:()=>"2026-12-20"}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/accounting", redirect: vi.fn() }));
vi.mock("@/modules/auth/guards", () => ({
  requirePermission: vi.fn(),
  getResolvedCurrentPermissions: async () => ({ user: { id: "u1" }, ctx: { organizationId: "o1", storeId: "s1", role: m.role }, resolved: { can: () => true } }),
}));
vi.mock("@/modules/auth/session", () => ({
  getCurrentUser: async () => ({ id: "u1" }),
  getUserStores: async () => ({ organizations: [], stores: [], memberships: [] }),
  resolveCurrentStore: async () => ({ organizationId: "o1", storeId: "s1", role: m.role }),
}));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/cashflow/repository", () => ({ listCashSessions: async () => ({ data: [] }), getCurrentCashDrawer: async () => 0 }));
vi.mock("@/modules/stores/repository", () => ({ getStore: async () => ({ data: {timezone:"Asia/Bangkok"}, error:null }) }));
vi.mock("@/modules/purchasing/access", () => ({ getPurchaseSubmitAccess: async () => ({ decision: { allowed: false } }), ingredientExpenseBlock: async () => null }));
vi.mock("@/modules/purchasing/repository", () => ({ isPurchaseBillTransaction: async () => false }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => {
      const own: typeof m.calls = [];
      const result = () => {
        const rows = own.some((c) => c.op === "insert") ? [{ ...TXS[3], id: ID(9) }] : rowsFor(table, own);
        const fail = m.catError && table === "accounting_categories" && own.some((c) => c.op === "or");
        if (m.duplicate && table === "transactions" && own.some((c) => c.op === "insert")) return { data: null, count: 0, error: { code: "23505", message: "duplicate key" } };
        return { data: fail ? null : rows, count: rows.length, error: fail ? { code: "XX", message: "boom" } : null };
      };
      const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok) };
      for (const op of ["select", "order", "limit", "eq", "or", "in", "gte", "lte", "range", "insert", "delete"]) {
        query[op] = (...args: unknown[]) => { own.push({ table, op, args }); m.calls.push({ table, op, args }); return query; };
      }
      query.single = async () => { const r = result(); return { data: r.data?.[0] ?? null, error: r.error }; };
      return query;
    },
  }),
}));

import AccountingPage from "@/app/(dashboard)/accounting/page";
import { createTransactionAction, deleteTransactionAction } from "@/app/(dashboard)/accounting/actions";
import { isRentExpense } from "@/modules/accounting/rent";
import { getTransactionSummary, listTransactions } from "@/modules/accounting/repository";
import { createServerAccountingToolDeps } from "@/modules/ai-assistant/tools/accounting-tools-server";
import { loadActualFixedCosts } from "@/modules/costing/break-even-repository";

const page = () => AccountingPage({ searchParams: Promise.resolve({}) });
const form = (categoryId: string, note = "") => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ type: "expense", categoryId, amount: "4567", date: "2026-12-20", note })) fd.set(k, v);
  return fd;
};
const wrote = (op: string) => m.calls.filter((c) => c.op === op);

beforeEach(() => { m.role = "owner"; m.catError = false; m.duplicate = false; m.calls = []; m.log.mockClear(); m.requestBackdate.mockClear(); });

describe("รายจ่ายค่าเช่าในหน้าบัญชี", () => {
  it("นับเป็นค่าเช่าจากประเภท ชื่อหมวด และหมายเหตุ เฉพาะรายจ่าย", () => {
    const base = { type: "expense", categoryName: "จิปาถะ" };
    expect(isRentExpense({ ...base, costType: "rent" })).toBe(true);
    expect(isRentExpense({ ...base, categoryName: "ค่าเช่าที่" })).toBe(true);
    expect(isRentExpense({ ...base, note: "จ่ายค่าเช่า" })).toBe(true);
    expect(isRentExpense(base)).toBe(false);
    expect(isRentExpense({ type: "income", categoryName: "ค่าเช่าตู้" })).toBe(false);
  });

  it.each(["super_admin", "owner", "admin"])("%s เห็นครบและไม่มีตัวกรอง", async (role) => {
    m.role = role;
    const text = render(await page()).container.textContent ?? "";
    for (const s of ["7,123", "913", "834", "8,926"]) expect(text).toContain(s);
    expect(text).not.toContain("ไม่รวมค่าเช่า");
    expect(wrote("or")).toEqual([]);
  });

  it.each(["manager", "cashier", "staff"])("%s: ข้อมูลที่ส่งไปเบราว์เซอร์และยอดรวมไม่มีค่าเช่า", async (role) => {
    m.role = role;
    const element = await page();
    const payload = JSON.stringify(element);
    for (const s of ["7123", "913", "834", "8926", "ค่าเช่าโกดัง", "จ่ายค่าเช่า", "สถานที่"]) expect(payload).not.toContain(s);
    const text = render(element).container.textContent ?? "";
    expect(text).toContain("รายจ่าย (ไม่รวมค่าเช่า)");
    expect(text).toContain("กำไร/ขาดทุน (ไม่รวมค่าเช่า)");
    expect(text).toContain("321");
  });

  it("อ่านหมวดค่าเช่าไม่ได้ = ไม่คืนรายการเลย ไม่ปล่อยค่าเช่าหลุด", async () => {
    m.catError = true;
    expect((await listTransactions("s1", { canViewRent: false })).data).toBeNull();
    expect((await getTransactionSummary("s1", "2026-12-01", "2026-12-31", false)).totalExpense).toBe(0);
    expect((await loadActualFixedCosts("s1", { from: "2026-12-01", to: "2026-12-31" }, [], false)).error).not.toBeNull();
    expect(wrote("range").length).toBe(1); // แค่ listTransactions ที่ตั้งช่วงไว้ก่อน แต่ไม่ได้ส่งคำสั่ง
  });

  it.each([[ID(1), ""], [ID(2), ""], [ID(3), "ค่าเช่า ม.ค."]])("แคชเชียร์บันทึกค่าเช่าไม่ได้ (%s %s) และ log ไม่เก็บยอด", async (categoryId, note) => {
    m.role = "cashier";
    expect((await createTransactionAction({ error: null }, form(categoryId, note))).error).toContain("เฉพาะเจ้าของร้านและแอดมิน");
    expect(wrote("insert")).toEqual([]);
    expect(m.log.mock.calls[0][0]).toMatchObject({ level: "warn", source: "accounting", actorUserId: "u1" });
    expect(JSON.stringify(m.log.mock.calls)).not.toContain("4567");
  });

  it("แคชเชียร์บันทึกรายจ่ายอื่น และเจ้าของบันทึกค่าเช่าได้ตามเดิม", async () => {
    m.role = "cashier";
    expect((await createTransactionAction({ error: null }, form(ID(3), "น้ำแข็ง"))).error).toBeNull();
    m.role = "owner";
    expect((await createTransactionAction({ error: null }, form(ID(1)))).error).toBeNull();
    expect(wrote("insert").filter((c) => c.table === "transactions")).toHaveLength(2);
  });

  it("แอปส่งคำขอเดิมซ้ำ: ไม่ตัดเงินสดซ้ำ และข้อมูลไม่ตรงของเดิมต้องแจ้ง", async () => {
    m.duplicate = true;
    const again = (amount: string) => { const fd = form(ID(3)); fd.set("requestId", ID(8)); fd.set("amount", amount); fd.set("note", ""); fd.set("date", "2026-12-20"); return createTransactionAction({ error: null }, fd); };
    expect((await again("56")).error).toBeNull();
    expect((await again("57")).error).toContain("บันทึกไปแล้ว");
    expect(wrote("insert").every((c) => c.table === "transactions")).toBe(true);
  });

  it("ลบ: ผู้จัดการส่ง id ค่าเช่ามาได้ 'ไม่พบรายการ' · เจ้าของลบได้และสมุดเงินสดไม่เขียนว่าค่าเช่า", async () => {
    m.role = "manager";
    for (const n of [5, 6, 7]) expect((await deleteTransactionAction(ID(n))).error).toBe("ไม่พบรายการ");
    expect(wrote("delete")).toEqual([]);
    m.role = "owner";
    expect((await deleteTransactionAction(ID(6))).error).toBeNull();
    expect(JSON.stringify(wrote("insert"))).toContain("ยกเลิกรายจ่าย");
    expect(JSON.stringify(wrote("insert"))).not.toContain("ค่าเช่า");
  });

  it("ผู้ช่วย AI: ผู้จัดการไม่ได้หมวด/ประวัติค่าเช่า และสั่งบันทึกไม่ได้", async () => {
    const deps = createServerAccountingToolDeps();
    expect((await deps.listCategories("s1", "manager")).map((c) => c.id)).toEqual([ID(3), ID(4)]);
    expect((await deps.listRecentTransactions("s1", 200, "manager")).map((t) => t.amount)).toEqual([56, 321]);
    expect(await deps.listRecentTransactions("s1", 200, "owner")).toHaveLength(5);
    const input = { storeId: "s1", organizationId: "o1", type: "expense" as const, categoryId: ID(3), categoryName: "จิปาถะ", amount: 1, note: "ค่าเช่า", date: "2026-12-20", createdByUserId: "u1" };
    await expect(deps.createTransaction({ ...input, role: "manager" })).rejects.toThrow("เฉพาะเจ้าของร้านและแอดมิน");
    await expect(deps.createTransaction({ ...input, role: "owner" })).resolves.toMatchObject({ id: ID(9) });
  });

  it("migration ใช้กติกาเดียวกัน ซ้อนของเดิม ไม่แก้ข้อมูล", () => {
    const sql = readFileSync("supabase/migrations/20270105120000_rent_expense_admin_only.sql", "utf8");
    expect(sql).toContain("on public.transactions as restrictive for all");
    expect(sql).toContain("category_name not like '%ค่าเช่า%'");
    expect(sql).toContain("coalesce(note, '') not like '%ค่าเช่า%'");
    expect(sql).toContain("c.cost_type = 'rent'");
    expect(sql).not.toMatch(/^\s*(update|delete from|insert|alter)\b/im);
  });
});

describe("กติกาบันทึกรายรับรายจ่ายย้อนหลัง",()=>{
  it("APK เดิมไม่ส่งเหตุผล ต้องไม่เขียนบัญชี",async()=>{
    const fd=form(ID(3));fd.set("date","2026-12-19");
    const r=await createTransactionAction({error:null},fd);
    expect(r.error).toContain("ย้อนหลังตั้งแต่ 1 วัน");expect(wrote("insert")).toHaveLength(0);expect(m.requestBackdate).not.toHaveBeenCalled();
  });
  it("ยื่นคำขอพร้อมเหตุผล ไม่สร้างบัญชีจริง",async()=>{
    const fd=form(ID(3));fd.set("date","2026-12-19");fd.set("backdateReason","ลืมลงบัญชี");fd.set("requestId",ID(1));
    const r=await createTransactionAction({error:null},fd);
    expect(r).toEqual({error:null,approvalStatus:"pending"});expect(wrote("insert")).toHaveLength(0);
    expect(m.requestBackdate).toHaveBeenCalledWith(expect.objectContaining({storeId:"s1",userId:"u1"}),expect.objectContaining({date:"2026-12-19",reason:"ลืมลงบัญชี"}));
  });
  it("วันที่อนาคตไม่เขียนหรือส่งคำขอ",async()=>{
    const fd=form(ID(3));fd.set("date","2026-12-21");const r=await createTransactionAction({error:null},fd);
    expect(r.error).toContain("อนาคต");expect(wrote("insert")).toHaveLength(0);expect(m.requestBackdate).not.toHaveBeenCalled();
  });
});
