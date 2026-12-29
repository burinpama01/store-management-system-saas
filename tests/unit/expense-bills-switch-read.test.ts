import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), billing: vi.fn(), createTransaction: vi.fn(), perms: vi.fn(), inventory: vi.fn() }));

vi.mock("@/server/integrations/supabase/server", () => {
  const query = { select: () => query, eq: () => query, maybeSingle: () => mocks.read() };
  return { createSupabaseServiceClient: async () => ({ from: () => query }), createSupabaseServerClient: vi.fn() };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/stores/repository",()=>({getStore:async()=>({data:{timezone:"Asia/Bangkok"},error:null})}));
vi.mock("@/modules/attendance/date",async(original)=>({...await original<typeof import("@/modules/attendance/date")>(),getStoreLocalDate:()=>"2026-12-21"}));
vi.mock("@/modules/inventory/access", () => ({ getInventoryAccess: mocks.inventory }));
vi.mock("@/modules/auth/guards", () => ({ getResolvedCurrentPermissions: mocks.perms }));
vi.mock("@/modules/billing/billing-service", () => ({ readBillingStateStrict: mocks.billing }));
vi.mock("@/modules/accounting/repository", () => ({
  createTransaction: mocks.createTransaction,
  listAccountingCategories: vi.fn(async () => ({ data: [CATEGORY], error: null })),
  listTransactions: vi.fn(async () => ({ data: [HISTORY], error: null })),
}));

import { createDispatcher, ToolRegistry, type TrustedContext } from "@/modules/ai-assistant/foundation";
import type { ProposalRecord } from "@/modules/ai-assistant/proposal";
import { registerAccountingTools } from "@/modules/ai-assistant/tools/accounting-tools";
import { createServerAccountingToolDeps } from "@/modules/ai-assistant/tools/accounting-tools-server";
import { DEFAULT_BILLING_STATE } from "@/modules/billing/types";
import { getPurchaseSubmitAccess, ingredientExpenseBlock } from "@/modules/purchasing/access";
import { BILLING_UNREADABLE, decidePurchaseSubmit, EXPENSE_BILLS_UNREADABLE } from "@/modules/purchasing/access-policy";
import { readExpenseBillsEnabled } from "@/modules/purchasing/repository";
import { INGREDIENT_EXPENSE_CATEGORIES } from "@/modules/purchasing/types";

const INGREDIENT = INGREDIENT_EXPENSE_CATEGORIES[0];
const CATEGORY = { id: "c-mat", storeId: "s1", organizationId: "o1", name: INGREDIENT, type: "expense", isDefault: false, sortOrder: 0, createdAt: "", updatedAt: "" };
const HISTORY = { id: "t0", type: "expense", categoryId: "c-mat", categoryName: INGREDIENT, amount: 450, note: "น้ำแข็ง", date: "2026-12-20" };
const scope = { organizationId: "o1", storeId: "s1" };
const row = (expense: unknown, inventory = false) => ({ data: { expense_bills_enabled: expense, inventory_enabled: inventory }, error: null });
const FAILED = { data: null, error: { message: "timeout" } };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.billing.mockResolvedValue({ ...DEFAULT_BILLING_STATE, plan: "enterprise" });
  mocks.perms.mockResolvedValue({ user: { id: "u1" }, ctx: { ...scope, role: "staff" } });
  mocks.createTransaction.mockResolvedValue({ data: { id: "t1" }, error: null });
});

describe("อ่านสวิตช์แนบบิล", () => {
  it("แยก เปิด / ปิด / อ่านไม่สำเร็จ", async () => {
    mocks.read.mockResolvedValue(row(true));
    expect(await readExpenseBillsEnabled("s1")).toBe(true);
    mocks.read.mockResolvedValue(row(false));
    expect(await readExpenseBillsEnabled("s1")).toBe(false);
    mocks.read.mockResolvedValue(FAILED);
    expect(await readExpenseBillsEnabled("s1")).toBeNull();
    mocks.read.mockResolvedValue({ data: null, error: null });
    expect(await readExpenseBillsEnabled("s1")).toBeNull();
    mocks.read.mockRejectedValue(new Error("network"));
    expect(await readExpenseBillsEnabled("s1")).toBeNull();
  });
});

describe("รายจ่ายวัตถุดิบ", () => {
  it("อ่านไม่สำเร็จ → ไม่รับรายการ แม้แพ็กเกจจะอ่านไม่ได้ไปด้วย", async () => {
    mocks.read.mockResolvedValue(FAILED);
    mocks.billing.mockResolvedValue(null);
    expect(await ingredientExpenseBlock(scope, INGREDIENT)).toEqual({ message: EXPENSE_BILLS_UNREADABLE, retry: true });
  });
  it("ปิด = ลงได้ · เปิด = ต้องผ่านบิล · หมวดอื่นไม่เกี่ยว", async () => {
    mocks.read.mockResolvedValue(row(false));
    expect(await ingredientExpenseBlock(scope, INGREDIENT)).toBeNull();
    mocks.read.mockResolvedValue(row(true));
    expect(await ingredientExpenseBlock(scope, INGREDIENT)).toMatchObject({ retry: false });
    mocks.read.mockResolvedValue(FAILED);
    expect(await ingredientExpenseBlock(scope, "ค่าไฟ")).toBeNull();
  });
  it("เปิดอยู่แต่อ่านแพ็กเกจไม่สำเร็จ → ไม่รับรายการ · แพ็กเกจฟรีจริง → ลงได้", async () => {
    mocks.read.mockResolvedValue(row(true));
    mocks.billing.mockResolvedValue(null);
    expect(await ingredientExpenseBlock(scope, INGREDIENT)).toEqual({ message: BILLING_UNREADABLE, retry: true });
    expect(await ingredientExpenseBlock(scope, "ค่าไฟ")).toBeNull();
    mocks.billing.mockResolvedValue(DEFAULT_BILLING_STATE);
    expect(await ingredientExpenseBlock(scope, INGREDIENT)).toBeNull();
  });
  it("หน้าบัญชีส่งข้อความกลับก่อนบันทึก", () => {
    const src = readFileSync(join(process.cwd(), "src/app/(dashboard)/accounting/actions.ts"), "utf8");
    expect(src).toContain("if (blocked) return { error: blocked.message };");
    expect(src.indexOf("blocked.message")).toBeLessThan(src.indexOf("await createTransaction({"));
  });
});

describe("ผู้ช่วย AI", () => {
  const ARGS = { type: "expense", amount: 450, note: "น้ำแข็ง", date: "2026-12-21" };
  async function confirmExpense() {
    const rows = new Map<string, ProposalRecord>();
    const registry = new ToolRegistry("test");
    registerAccountingTools(registry, createServerAccountingToolDeps());
    const context: TrustedContext = {
      ...scope, userId: "u1", sessionId: "sess-1", role: "owner", expiresAt: Date.now() + 60_000,
      allowedTools: ["accounting.create_transaction"], billing: { ...DEFAULT_BILLING_STATE, plan: "enterprise" }, can: () => true,
    };
    const dispatch = createDispatcher({
      registry, enabled: true, mutationsEnabled: true, environment: "test",
      resolveContext: async () => context, audit: async () => {},
      proposals: {
        save: async (r) => { rows.set(r.id, r); },
        load: async (id) => rows.get(id) ?? null,
        consume: async (id) => rows.delete(id),
      },
    });
    const card = await dispatch({ tool: "accounting.create_transaction", args: ARGS, idempotencyKey: "propose-0001" });
    expect(card).toMatchObject({ ok: true, kind: "proposal" });
    const proposalId = [...rows.keys()][0];
    return dispatch({ tool: "accounting.create_transaction", args: {}, confirm: { proposalId }, idempotencyKey: "confirm-0001" });
  }
  it("อ่านไม่สำเร็จ → ไม่บันทึก และบอกให้สั่งใหม่", async () => {
    mocks.read.mockResolvedValue(FAILED);
    expect(await confirmExpense()).toEqual({ ok: false, code: "SETTING_UNAVAILABLE" });
    expect(mocks.createTransaction).not.toHaveBeenCalled();
    const ui = readFileSync(join(process.cwd(), "src/app/(dashboard)/BackOfficeAssistant.tsx"), "utf8");
    expect(ui).toMatch(/SETTING_UNAVAILABLE: "[^"]*สั่งใหม่/);
  });
  it("อ่านแพ็กเกจไม่สำเร็จ → ไม่บันทึก และบอกให้สั่งใหม่", async () => {
    mocks.read.mockResolvedValue(row(true));
    mocks.billing.mockResolvedValue(null);
    expect(await confirmExpense()).toEqual({ ok: false, code: "SETTING_UNAVAILABLE" });
    expect(mocks.createTransaction).not.toHaveBeenCalled();
  });
  it("เปิดอยู่ → ไม่บันทึก · ปิดอยู่ → บันทึกได้", async () => {
    mocks.read.mockResolvedValue(row(true));
    expect(await confirmExpense()).toEqual({ ok: false, code: "EXECUTION_FAILED" });
    expect(mocks.createTransaction).not.toHaveBeenCalled();
    mocks.read.mockResolvedValue(row(false));
    expect(await confirmExpense()).toMatchObject({ ok: true });
    expect(mocks.createTransaction).toHaveBeenCalledTimes(1);
  });
});

describe("หน้าส่งบิล", () => {
  it("อ่านไม่สำเร็จ → บอกว่าอ่านไม่สำเร็จ ไม่ใช่ยังไม่เปิดใช้", async () => {
    mocks.read.mockResolvedValue(FAILED);
    expect((await getPurchaseSubmitAccess()).decision).toEqual({ allowed: false, message: EXPENSE_BILLS_UNREADABLE });
    expect(decidePurchaseSubmit({ hasStockManagement: true, inventoryEnabled: true, expenseBillsEnabled: null, role: "owner" })).toEqual({ allowed: false, message: EXPENSE_BILLS_UNREADABLE });
  });
  it("ปิดจริง → ยังบอกว่ายังไม่ได้เปิด", async () => {
    mocks.read.mockResolvedValue(row(false));
    const { decision } = await getPurchaseSubmitAccess();
    expect(decision.allowed === false && decision.message).toContain("ยังไม่ได้เปิด");
  });
  it("แพ็กเกจไม่มีสต็อก → บอกเรื่องแพ็กเกจ ไม่ใช่อ่านไม่สำเร็จ", async () => {
    mocks.read.mockResolvedValue(FAILED);
    mocks.billing.mockResolvedValue(DEFAULT_BILLING_STATE);
    const { decision } = await getPurchaseSubmitAccess();
    expect(decision.allowed === false && decision.message).toContain("แพ็กเกจ");
  });
  it("อ่านแพ็กเกจไม่สำเร็จ → บอกให้ลองใหม่ ไม่ใช่บอกว่าแพ็กเกจไม่มี", async () => {
    mocks.read.mockResolvedValue(row(true));
    mocks.billing.mockResolvedValue(null);
    expect((await getPurchaseSubmitAccess()).decision).toEqual({ allowed: false, message: BILLING_UNREADABLE });
  });
  it("ผู้จัดการ: อ่านแพ็กเกจไม่สำเร็จ → ให้ลองใหม่ · แพ็กเกจไม่รองรับจริง → ข้อความเดิม", async () => {
    mocks.inventory.mockResolvedValue({ user: { id: "u1" }, ctx: { ...scope, role: "manager" }, decision: { allowed: false, message: "ต้องอัปเกรด" } });
    const { voidPurchaseBillAction } = await import("@/app/(dashboard)/costing/purchase-actions");
    const voidBill = () => voidPurchaseBillAction("11111111-1111-4111-8111-111111111111", "ทดสอบ");
    mocks.billing.mockResolvedValue(null);
    expect(await voidBill()).toEqual({ error: BILLING_UNREADABLE });
    mocks.billing.mockResolvedValue(DEFAULT_BILLING_STATE);
    expect(await voidBill()).toEqual({ error: "ต้องอัปเกรด" });
  });
  it("ผู้จัดการจัดการบิล: อ่านไม่สำเร็จ → ปฏิเสธและให้ลองใหม่", async () => {
    mocks.inventory.mockResolvedValue({ user: { id: "u1" }, ctx: { ...scope, role: "manager" }, decision: { allowed: true, enabled: false, canEdit: true } });
    mocks.read.mockResolvedValue(FAILED);
    const { voidPurchaseBillAction } = await import("@/app/(dashboard)/costing/purchase-actions");
    expect(await voidPurchaseBillAction("11111111-1111-4111-8111-111111111111", "ทดสอบ")).toEqual({ error: EXPENSE_BILLS_UNREADABLE });
  });
});
