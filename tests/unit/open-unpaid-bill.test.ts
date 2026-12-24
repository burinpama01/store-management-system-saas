/** เปิดบิลค้างจากประวัติบิล — บิลที่มีหน้าชำระของตัวเองต้องไม่ถูกเก็บเงินที่ POS */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getOrder: vi.fn(), log: vi.fn(), can: vi.fn(), rows: {} as Record<string, unknown[]>, error: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/auth/guards", () => ({
  getResolvedCurrentPermissions: async () => ({ user: { id: "u" }, ctx: { storeId: "s", organizationId: "o" }, resolved: { can: m.can } }),
  requireFeature: vi.fn(),
  requirePermission: vi.fn(),
}));
vi.mock("@/modules/pos/order-repository", async (orig) => ({ ...(await orig<object>()), getOrder: m.getOrder }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceClient: async () => ({
    from: (table: string) => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: m.rows[table] ?? [], error: m.error }) }) }) }),
  }),
}));

import { openUnpaidBillAction } from "@/app/pos/actions";

const ID = "7224ab3a-2897-448c-a7b3-9b8205337921";
const item = { id: "i", productId: "p", productName: "กาแฟ", modifiers: [], quantity: 1, unitPrice: 40, totalPrice: 40, discountAmount: 0 };
const order = (over: object = {}) => ({
  data: { id: ID, orderNumber: "A1", storeId: "s", status: "open", items: [item], subtotal: 40, discount: 0, total: 40, payments: [], qrOrderSource: false, ...over },
  error: null,
});

describe("openUnpaidBillAction", () => {
  beforeEach(() => {
    m.getOrder.mockReset();
    m.log.mockReset();
    m.can.mockReset().mockReturnValue(true);
    m.rows = {};
    m.error = null;
  });

  it("opens an ordinary unpaid bill with its real total and logs it", async () => {
    m.getOrder.mockResolvedValue(order());
    const res = await openUnpaidBillAction(ID);
    expect(res).toMatchObject({ kind: "bill", order: { orderId: ID, orderNumber: "A1" }, cart: { total: 40 } });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: "openUnpaidBill" }));
  });

  it("sends table bills to the table screen", async () => {
    m.getOrder.mockResolvedValue(order({ qrOrderSource: true, tableId: "t", tableNumber: "2" }));
    expect(await openUnpaidBillAction(ID)).toEqual({ kind: "table", tableId: "t", tableNumber: "2", error: null });
  });

  it.each([
    ["paid", { status: "paid" }],
    ["cancelled", { status: "cancelled" }],
    ["other store", { storeId: "x" }],
    ["buffet", { buffetSessionId: "b" }],
    ["empty", { items: [] }],
  ])("refuses a %s bill", async (_name, over) => {
    m.getOrder.mockResolvedValue(order(over));
    expect((await openUnpaidBillAction(ID)).kind).toBeNull();
    expect(m.log).not.toHaveBeenCalled();
  });

  it.each(["connect_orders", "online_orders"])("refuses a bill owned by %s", async (table) => {
    m.getOrder.mockResolvedValue(order());
    m.rows = { [table]: [{ id: "x" }] };
    expect((await openUnpaidBillAction(ID)).kind).toBeNull();
  });

  it("refuses when ownership cannot be checked, or without permission", async () => {
    m.getOrder.mockResolvedValue(order());
    m.error = { message: "down" };
    expect((await openUnpaidBillAction(ID)).kind).toBeNull();
    m.error = null;
    m.can.mockReturnValue(false);
    expect((await openUnpaidBillAction(ID)).kind).toBeNull();
  });
});
