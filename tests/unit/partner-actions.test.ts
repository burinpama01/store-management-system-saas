import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  decision: { allowed: true, canEdit: true } as Record<string, unknown>,
  block: null as { message: string; retry: boolean } | null,
  rpcError: null as string | null,
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  log: vi.fn(async (event: Record<string, unknown>) => void event),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/partners/access", () => ({
  getPartnerAccess: async () => ({ user: { id: "u1" }, ctx: { organizationId: "o1", storeId: "s1", role: "owner", storeTimezone: "Asia/Bangkok" }, decision: m.decision }),
}));
vi.mock("@/modules/attendance/date", () => ({ getStoreLocalDate: () => "2026-12-31" }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/purchasing/access", () => ({ ingredientExpenseBlock: async () => m.block }));
vi.mock("@/modules/accounting/transaction-images", () => ({ saveTransactionImage: vi.fn(), transactionImageCleanup: async () => async () => true }));
vi.mock("@/modules/accounting/repository", () => ({
  listAccountingCategories: async () => ({ data: [{ id: "c1111111-1111-4111-8111-111111111111", type: "expense", name: "ของใช้" }], error: null }),
}));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      m.rpc.push({ fn, args });
      return { data: null, error: m.rpcError ? { message: m.rpcError } : null };
    },
  }),
}));

import { recordMoneyAction, recordPurchaseAction, setSharesAction, tagExistingAction, voidEntryAction } from "@/app/(dashboard)/partners/actions";

const ID = "a1111111-1111-4111-8111-111111111111";
const A = "b1111111-1111-4111-8111-111111111111";
const B = "b2222222-2222-4222-8222-222222222222";
const CAT = "c1111111-1111-4111-8111-111111111111";
const money = { id: ID, partnerId: A, kind: "investment" as const, amount: 100000, date: "2026-12-31", throughDrawer: false, description: "" };
const purchase = {
  id: ID, side: "expense" as const, categoryId: CAT, description: "แก้ว", total: 1000, shopAmount: 0, date: "2026-12-30", lifeMonths: 12,
  payers: [{ partnerId: A, amount: 600, refund: false }, { partnerId: B, amount: 400, refund: true }],
};

beforeEach(() => {
  m.decision = { allowed: true, canEdit: true };
  m.block = null;
  m.rpcError = null;
  m.rpc.length = 0;
  m.log.mockClear();
});

describe("สมุดหุ้นส่วน: แอ็กชันฝั่งเซิร์ฟเวอร์", () => {
  it("หุ้นส่วนที่ดูได้อย่างเดียวและคนนอกเขียนไม่ได้ และไม่ไปถึงฐานข้อมูล", async () => {
    m.decision = { allowed: true, canEdit: false };
    expect((await recordMoneyAction(money)).error).toContain("เจ้าของร้าน");
    m.decision = { allowed: false, message: "ดูไม่ได้" };
    expect((await recordPurchaseAction(purchase)).error).toBe("ดูไม่ได้");
    expect((await voidEntryAction({ groupId: ID, reason: "x", removeShopSide: false })).error).toBe("ดูไม่ได้");
    expect(m.rpc).toHaveLength(0);
  });

  it("เงินลงทุนส่งไปที่สมุดหุ้นส่วน ไม่ใช่รายรับ", async () => {
    expect(await recordMoneyAction(money)).toEqual({ error: null });
    expect(m.rpc).toEqual([{ fn: "partner_record_money", args: { p_store: "s1", p_id: ID, p_partner: A, p_kind: "investment", p_amount: 100000, p_date: "2026-12-31", p_through_drawer: false, p_description: "ลงทุน" } }]);
  });

  it("ค่าผิดไม่ไปถึงฐานข้อมูล", async () => {
    for (const bad of [{ amount: 0 }, { amount: 1.005 }, { date: "2027-01-01" }, { date: "31/12/2026" }, { kind: "toString" as never }, { partnerId: "x" }]) {
      expect((await recordMoneyAction({ ...money, ...bad })).error).not.toBeNull();
    }
    expect((await setSharesAction({ id: ID, month: "2026-12", items: [{ partnerId: A, percent: 99 }], note: "" })).error).toContain("100%");
    expect((await setSharesAction({ id: ID, month: "2026-13", items: [{ partnerId: A, percent: 100 }], note: "" })).error).not.toBeNull();
    expect((await recordPurchaseAction({ ...purchase, total: 999 })).error).toContain("เกินยอดบิล");
    expect((await tagExistingAction({ id: ID, side: "expense", targetId: CAT, total: 50, shopAmount: 0, payers: [{ partnerId: A, amount: 49, refund: false }] })).error).toContain("ขาดอีก");
    expect((await voidEntryAction({ groupId: ID, reason: "  ", removeShopSide: false })).error).toContain("เหตุผล");
    expect(m.rpc).toHaveLength(0);
  });

  it("บิลหลายคนจ่ายส่งครบทุกคนในคำสั่งเดียว และรายจ่ายไม่ส่งอายุใช้งาน", async () => {
    expect(await recordPurchaseAction(purchase)).toEqual({ error: null });
    expect(m.rpc).toHaveLength(1);
    expect(m.rpc[0]).toMatchObject({ fn: "partner_record_purchase", args: { p_total: 1000, p_shop_amount: 0, p_life_months: null, p_category: CAT, p_payers: purchase.payers } });
    m.rpc.length = 0;
    await recordPurchaseAction({ ...purchase, side: "startup" });
    expect(m.rpc[0].args).toMatchObject({ p_side: "startup", p_category: null, p_life_months: 12 });
  });

  it("ร้านที่บังคับลงวัตถุดิบผ่านบิลซื้อ บอกให้แนบบิลก่อน", async () => {
    m.block = { message: "ต้องลงผ่านบิล", retry: false };
    expect((await recordPurchaseAction(purchase)).error).toContain("แนบบิลซื้อ");
    expect(m.rpc).toHaveLength(0);
  });

  it("ข้อผิดพลาดจากฐานข้อมูลเป็นภาษาไทย และ log ไม่มียอดเงิน", async () => {
    m.rpcError = "partner_repay_too_much";
    expect((await recordMoneyAction({ ...money, kind: "repayment" })).error).toBe("จ่ายคืนมากกว่าที่ร้านค้างอยู่");
    expect(m.log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(m.log.mock.calls)).not.toContain("100000");
  });
});
