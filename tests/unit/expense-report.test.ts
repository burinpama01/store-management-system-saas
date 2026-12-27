import { describe, expect, it } from "vitest";
import type { CostBudget, CostType } from "@/modules/costing/break-even";
import { buildExpenseReport, canViewExpenseReport, monthFraction, type ExpenseTransaction } from "@/modules/reports/expense-report";
import { resolvePermissions } from "@/modules/auth/permission-resolver";

let n = 0;
const tx = (amount: number, note: string | null, over: Partial<ExpenseTransaction> = {}): ExpenseTransaction => ({
  id: `t${++n}`, date: "2026-11-10", amount, note, paymentMethod: "cash", categoryId: "other", categoryName: "อื่นๆ", ...over,
});
const budget = (id: string, costType: CostType, name: string, amount: number, over: Partial<CostBudget> = {}): CostBudget => ({
  id, kind: "monthly", costType, name, amount, usefulLifeMonths: null, isActive: true, ...over,
});
const rent = budget("rent", "rent", "ค่าเช่าที่", 7000);
const electric = budget("elec", "utility", "ค่าไฟ", 2500);
const water = budget("water", "utility", "ค่าน้ำ", 250);
const build = (transactions: ExpenseTransaction[], budgets: CostBudget[], types: Record<string, CostType | null> = {}, from = "2026-11-01", to = "2026-11-30") =>
  buildExpenseReport({ from, to, transactions, budgets, categoryTypes: new Map(Object.entries(types)) });
const line = (r: ReturnType<typeof build>, id: string) => r.budgets.find((b) => b.id === id)!;

describe("สิทธิ์ดูรายจ่าย", () => {
  const can = (role: Parameters<typeof resolvePermissions>[0], off: string[] = []) => {
    const r = resolvePermissions(role, off.map((k) => ({ permissionKey: k as never, granted: false })), "o", "s");
    return canViewExpenseReport(role, r.can);
  };
  it("เจ้าของ/แอดมินเห็น ผู้จัดการ แคชเชียร์ พนักงานไม่เห็น", () => {
    expect([can("super_admin"), can("owner"), can("admin")]).toEqual([true, true, true]);
    expect([can("manager"), can("cashier"), can("staff")]).toEqual([false, false, false]);
  });
  it("เปิดสิทธิ์รายงาน+บัญชีให้ผู้จัดการ/พนักงานเอง ก็ยังไม่เห็น", () => {
    expect(canViewExpenseReport("manager", () => true)).toBe(false);
    expect(canViewExpenseReport("staff", () => true)).toBe(false);
  });
  it("แอดมินที่ถูกตัดสิทธิ์บัญชีหรือรายงาน ไม่เห็น", () => {
    expect(can("admin", ["cashflow.view"])).toBe(false);
    expect(can("admin", ["reports.view"])).toBe(false);
  });
});

describe("เฉลี่ยงบตามวัน", () => {
  it("เต็มเดือน = 1 และข้ามเดือนคิดตามความยาวเดือนจริง", () => {
    expect(monthFraction("2026-11-01", "2026-11-30")).toEqual({ days: 30, months: 1 });
    const r = monthFraction("2026-11-27", "2026-12-26");
    expect(r.days).toBe(30);
    expect(r.months).toBeCloseTo(4 / 30 + 26 / 31, 10);
    expect(monthFraction("2028-02-01", "2028-02-29")).toEqual({ days: 29, months: 1 });
    expect(monthFraction("2026-11-05", "2026-11-05").days).toBe(1);
  });
});

describe("buildExpenseReport — รวมสองแหล่งไม่นับซ้ำ", () => {
  it("ยอดบันทึกนับเต็ม งบนับเต็มเมื่อยังไม่มีบันทึกเรื่องเดียวกัน", () => {
    const r = build([tx(100, "ค่าข้าว")], [rent]);
    expect(r).toMatchObject({ total: 7100, recordedTotal: 100, budgetTotal: 7000 });
    expect(r.groups[0].items[0].coversBudget).toBeNull();
  });

  it("จ่ายค่าเช่าจริงแล้ว งบค่าเช่าไม่ถูกบวกซ้ำ (ชื่อไม่ต้องตรงเป๊ะ)", () => {
    const r = build([tx(7000, "ค่าเช่า พ.ย.")], [rent]);
    expect(r).toMatchObject({ total: 7000, budgetTotal: 0 });
    expect(r.groups[0].items[0].coversBudget).toBe("ค่าเช่าที่");
  });

  it("จ่ายบางส่วน นับงบเพิ่มเฉพาะส่วนที่เหลือ · จ่ายเกินงบ นับตามจริง", () => {
    const r = build([tx(220, "ค่าน้ำ"), tx(2800, "ค่าไฟเดือน พ.ย.")], [electric, water]);
    expect(line(r, "water")).toMatchObject({ prorated: 250, recorded: 220, counted: 30 });
    expect(line(r, "elec")).toMatchObject({ prorated: 2500, recorded: 2800, counted: 0 });
    expect(r.total).toBe(220 + 2800 + 30);
  });

  it("คำคล้ายกันไม่ถูกหักจากงบ: น้ำแข็ง น้ำมัน น้ำส้ม เช่าเครื่อง", () => {
    const r = build([tx(40, "ค่าน้ำแข็ง"), tx(60, "ค่าน้ำมัน"), tx(80, "นมสด น้ำส้ม"), tx(500, "ค่าเช่าเครื่องบด")], [rent, water]);
    expect(r.budgetTotal).toBe(7250);
    expect(r.groups[0].items.every((i) => i.coversBudget === null)).toBe(true);
  });

  it.each(["ค่าน้ำดำ", "ค่าน้ำโซดา", "ค่าน้ำ แข็ง", "ค่าเน็ตฟลิกซ์", "ค่าไฟแช็ก", "ค่าเช่ารถ", "ค่าแรงช่างซ่อมแอร์"])("%s ไม่ใช่ค่าใช้จ่ายประจำ — งบยังนับเต็ม", (note) => {
    const r = build([tx(80, note)], [rent, electric, water, budget("net", "system", "ค่าเน็ต", 400), budget("w", "labor", "ค่าแรงพนักงาน", 16000)]);
    expect(r.budgetTotal).toBe(26150);
  });

  it.each([["ค่าเช่าร้าน", 7000], ["ค่าไฟฟ้า 11/69", 2500], ["ค่าน้ำประปา", 250], ["ค่าอินเทอร์เน็ตเดือน พ.ย.", 400]])("%s หักจากงบเรื่องนั้น", (note, amount) => {
    expect(build([tx(amount, note)], [rent, electric, water, budget("net", "system", "ค่าเน็ต", 400)]).total).toBe(10150);
  });

  it.each(["ค่าน้ำค่าไฟ", "ค่าน้ำ+ไฟ", "ค่าไฟ ค่าน้ำ", "ค่าไฟและน้ำ"])("บิลรวม %s หักจากทั้งสองงบ ไม่นับซ้ำ", (note) => {
    const r = build([tx(2600, note)], [electric, water]);
    expect(r.total).toBe(2750);
    expect(r.groups[0].items[0].coversBudget).toBe("ประเภทค่าน้ำ ค่าไฟ");
  });

  it("หมวดที่เปลี่ยนชื่อระหว่างช่วง ใช้ชื่อจากรายการล่าสุด", () => {
    const r = build([tx(1, null, { date: "2026-11-01", categoryName: "ชื่อเก่า" }), tx(1, null, { date: "2026-11-20", categoryName: "ชื่อใหม่" })], []);
    expect(r.groups.map((g) => g.name)).toEqual(["ชื่อใหม่"]);
  });

  it("หมวดที่ผูกประเภทไว้ หักจากงบประเภทเดียวกันรวมไม่เกินยอดที่จ่าย", () => {
    const r = build([tx(2600, "จ่ายการไฟฟ้า+ประปา", { categoryId: "u", categoryName: "สาธารณูปโภค" })], [electric, water], { u: "utility" });
    expect(line(r, "elec").counted + line(r, "water").counted).toBe(150);
    expect(r.total).toBe(2750);
  });

  it("เบิกเงินพนักงานเป็นส่วนหนึ่งของงบค่าแรง", () => {
    const r = build([tx(3000, "เบิกเงิน", { categoryId: "adv", categoryName: "เบิกเงินพนักงาน" })], [budget("w", "labor", "ค่าแรงพนักงาน", 16000)]);
    expect(r).toMatchObject({ total: 16000, recordedTotal: 3000, budgetTotal: 13000 });
  });

  it("ประเภท 'อื่น ๆ' หักกันเฉพาะชื่อตรง", () => {
    const fee = budget("fee", "other", "ค่าธรรมเนียม", 300);
    expect(build([tx(900, "ค่าขนม")], [fee], { other: "other" }).budgetTotal).toBe(300);
    expect(build([tx(300, "ค่าธรรมเนียม")], [fee], { other: "other" }).budgetTotal).toBe(0);
  });

  it("หมวดวัตถุดิบไม่หักจากงบใด และงบวัตถุดิบ/ปิดใช้/เงินลงทุนไม่ถูกบวก", () => {
    const r = build(
      [tx(154, "ค่าน้ำ", { categoryId: "raw", categoryName: "วัตถุดิบ" })],
      [water, budget("ing", "ingredient", "งบวัตถุดิบ", 9000), budget("off", "system", "ค่าเน็ต", 400, { isActive: false }), budget("st", "maintenance", "เครื่องชง", 50000, { kind: "startup", usefulLifeMonths: 24 })],
      { raw: "ingredient" },
    );
    expect(r.budgets.map((b) => b.id)).toEqual(["water"]);
    expect(r.total).toBe(404);
    expect(r.skippedBudgets).toEqual(["งบวัตถุดิบ"]);
  });

  it("แยกหมวดตามยอด รายการใหม่สุดขึ้นก่อน ผลรวมทุกแถวเท่ายอดรวม ไม่เพี้ยนทศนิยม", () => {
    const raw = { categoryId: "raw", categoryName: "วัตถุดิบ" };
    const r = build([tx(0.1, "ก", { ...raw, date: "2026-11-02" }), tx(0.2, "ข", { ...raw, date: "2026-11-09" }), tx(0.05, "ค")], [rent], {}, "2026-11-27", "2026-12-26");
    expect(r.groups.map((g) => [g.name, g.total])).toEqual([["วัตถุดิบ", 0.3], ["อื่นๆ", 0.05]]);
    expect(r.groups[0].items.map((i) => i.note)).toEqual(["ข", "ก"]);
    expect(line(r, "rent").prorated).toBe(6804.3);
    const parts = [...r.groups.map((g) => g.total), ...r.budgets.map((b) => b.counted)].reduce((s, v) => s + v, 0);
    expect(r.total).toBeCloseTo(parts, 6);
  });

  it("ไม่มีข้อมูลเลย = 0 ไม่ใช่ NaN", () => {
    expect(build([], [])).toMatchObject({ total: 0, groups: [], budgets: [] });
  });
});
