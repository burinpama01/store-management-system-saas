/** รับเงินบิลแอปเดลิเวอรี: ต้องมีแถวค่า GP ก่อนรับเงินเสมอ และเงินสดกับแอปโอนลงคนละช่อง */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addToCart, applyDeliveryGp, emptyCart } from "@/modules/pos/cart";
import type { Product } from "@/modules/catalog/types";

const m = vi.hoisted(() => ({
  create: vi.fn(), close: vi.fn(), log: vi.fn(), upsert: vi.fn(), products: vi.fn(), cash: vi.fn(),
  tables: {} as Record<string, unknown>,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/auth/guards", () => ({
  getResolvedCurrentPermissions: async () => ({
    user: { id: "u" },
    ctx: { storeId: "s", organizationId: "o", storeTimezone: "Asia/Bangkok" },
    resolved: { can: () => true },
  }),
  requireFeature: vi.fn(),
  requirePermission: vi.fn(),
}));
vi.mock("@/server/integrations/supabase/server", () => {
  const from = (table: string) => {
    const list = { data: m.tables[table] ?? [], error: null };
    const builder: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(list).then(ok) };
    for (const method of ["select", "eq", "order", "limit"]) builder[method] = () => builder;
    builder.maybeSingle = async () => ({ data: (list.data as unknown[])[0] ?? null, error: null });
    builder.upsert = m.upsert;
    return builder;
  };
  const client = async () => ({ from, rpc: async () => ({ data: null, error: null }) });
  return { createSupabaseServerClient: client, createSupabaseServiceClient: client };
});
vi.mock("@/modules/catalog/repository", async (orig) => ({ ...(await orig<object>()), listProducts: m.products }));
vi.mock("@/modules/cashflow/repository", async (orig) => ({ ...(await orig<object>()), getOpenCashSession: m.cash }));
vi.mock("@/modules/prepaid-passes/repository", async (orig) => ({ ...(await orig<object>()), listPassSaleProducts: async () => [] }));
vi.mock("@/modules/pos/order-repository", async (orig) => ({
  ...(await orig<object>()),
  createWalkInOrderIds: m.create,
  addPaymentAndClose: m.close,
  getOrderPaymentContext: async () => ({ data: { storeId: "s", customerId: null }, error: null }),
  getOrder: async () => ({ data: null, error: null }),
}));

import { checkoutAndPayAction, collectPaymentAction, submitOrderAction } from "@/app/pos/actions";

const product = {
  id: "p1", storeId: "s", organizationId: "o", categoryId: "c", name: "ข้าว", price: 285, basePrice: 285,
  isActive: true, availableForPos: true, variants: [], modifierGroups: [], units: [],
} as unknown as Product;
const app = { id: "a1", name: "Foodman", gpPercent: 16 };
const cart = applyDeliveryGp(addToCart(emptyCart("s"), { product, variant: null, modifiers: [] }), app);
const cash = { method: "cash" as const, amount: 239.4, receivedAmount: 240, changeAmount: 0.6 };
const other = { method: "other" as const, amount: 239.4 };

describe("รับเงินบิลแอปเดลิเวอรี", () => {
  beforeEach(() => {
    for (const fn of [m.create, m.close, m.log, m.upsert, m.products, m.cash]) fn.mockReset();
    m.log.mockResolvedValue(undefined);
    m.products.mockResolvedValue({ data: [product], error: null });
    m.cash.mockResolvedValue({ data: { id: "cs" }, error: null });
    m.create.mockResolvedValue({ data: { id: "o1", orderNumber: "A1" }, error: null });
    m.close.mockResolvedValue({ data: { id: "pay", amount: 239.4, method: "cash" }, error: null });
    m.upsert.mockResolvedValue({ error: null });
    m.tables = {
      delivery_apps: [{ id: "a1", name: "Foodman", gp_percent: "16.00" }],
      orders: [{ subtotal: 285, discount: 45.6, total: 239.4, discount_note: "GP Foodman 16%" }],
    };
  });

  it("ไรเดอร์จ่ายสด → บันทึกค่า GP ก่อน แล้วลงเป็นเงินสดตามยอดหลังหัก", async () => {
    expect(await checkoutAndPayAction(cart, cash, {})).toMatchObject({ orderId: "o1", error: null });
    expect(m.create.mock.calls[0][0].cart).toMatchObject({ subtotal: 285, discount: 45.6, total: 239.4, discountNote: "GP Foodman 16%" });
    expect(m.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ order_id: "o1", store_id: "s", app_name: "Foodman", gp_percent: 16, gross_amount: 285, gp_amount: 45.6, net_amount: 239.4 }),
      expect.objectContaining({ onConflict: "order_id", ignoreDuplicates: true }),
    );
    expect(m.upsert.mock.invocationCallOrder[0]).toBeLessThan(m.close.mock.invocationCallOrder[0]);
    expect(m.close.mock.calls[0][3]).toEqual({ ...cash, receivedAmount: 239.4, changeAmount: 0, reference: "ROUND:0.60" });
  });

  it.each([[240, "0.60"], [239, "-0.40"], [240.39, "0.99"]])("ไรเดอร์ให้ %s → รับตามจริง เก็บส่วนต่าง %s ยอดขายเท่าเดิม", async (receivedAmount, rounding) => {
    expect((await checkoutAndPayAction(cart, { ...cash, receivedAmount, changeAmount: 0 }, {})).error).toBeNull();
    expect(m.upsert.mock.calls[0][0]).toMatchObject({ net_amount: 239.4 });
    expect(m.close.mock.calls[0][3]).toEqual({ method: "cash", amount: 239.4, receivedAmount: 239.4, changeAmount: 0, reference: `ROUND:${rounding}` });
  });

  it.each([[240.4, 1], [238.4, 0], [1000, 760.6]])("ต่างตั้งแต่ 1 บาท (%s) → กติกาเงินสดเดิม", async (receivedAmount, changeAmount) => {
    await checkoutAndPayAction(cart, { ...cash, receivedAmount, changeAmount }, {});
    expect(m.close.mock.calls[0][3]).toEqual({ ...cash, receivedAmount, changeAmount });
  });

  it("แอปโอนทีหลัง → ไม่ลงเป็นเงินสด และเก็บชื่อแอปไว้ในรายการรับเงิน", async () => {
    expect((await checkoutAndPayAction(cart, other, { deliveryAppPaysLater: true })).error).toBeNull();
    expect(m.close.mock.calls[0][3]).toEqual({ method: "other", amount: 239.4, reference: "DELIVERY:Foodman" });
  });

  it("บันทึกค่า GP ไม่สำเร็จ → ยังไม่รับเงิน กดซ้ำแล้วบันทึกและรับเงินบิลเดิม", async () => {
    m.upsert.mockResolvedValueOnce({ error: { message: "down" } });
    expect(await checkoutAndPayAction(cart, cash, {})).toMatchObject({ orderId: "o1", failedStage: "payment", error: expect.stringContaining("ยังไม่ได้รับเงิน") });
    expect(m.close).not.toHaveBeenCalled();
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ level: "error", source: "pos.delivery-gp" }));
    expect((await collectPaymentAction("o1", other, { deliveryApp: { appId: "a1", paysLater: true } })).error).toBeNull();
    // ลองใหม่ด้วยเงินสดคนละยอด → ใช้ส่วนต่างของครั้งนั้น ไม่ค้างค่าเดิม
    await collectPaymentAction("o1", { ...cash, receivedAmount: 239 }, { deliveryApp: { appId: "a1", paysLater: false } });
    expect(m.close.mock.calls[1][3]).toMatchObject({ reference: "ROUND:-0.40" });
    expect(m.upsert).toHaveBeenCalledTimes(3);
    expect(m.close.mock.calls[0][3]).toMatchObject({ reference: "DELIVERY:Foodman" });
  });

  it("ร้านแก้ % หรือปิดแอประหว่างบิลค้าง → ไม่สร้างบิล", async () => {
    m.tables.delivery_apps = [{ id: "a1", name: "Foodman", gp_percent: 20 }];
    expect((await checkoutAndPayAction(cart, cash, {})).error).toContain("เปลี่ยนเป็น 20%");
    m.tables.delivery_apps = [];
    expect((await checkoutAndPayAction(cart, cash, {})).error).toContain("ปิดใช้");
    expect(m.create).not.toHaveBeenCalled();
  });

  it("ร้านแก้ % หลังสร้างบิลแล้ว → ไม่รับเงิน และบอกให้เปิดบิลใหม่", async () => {
    m.tables.delivery_apps = [{ id: "a1", name: "Foodman", gp_percent: 20 }];
    expect((await collectPaymentAction("o1", other, { deliveryApp: { appId: "a1", paysLater: true } })).error).toContain("เปิดบิลใหม่");
    expect(m.close).not.toHaveBeenCalled();
  });

  it("บิลที่พักไว้รอไรเดอร์ (ผ่านการเก็บเป็น JSON) เรียกกลับมารับเงินได้", async () => {
    expect((await checkoutAndPayAction(JSON.parse(JSON.stringify(cart)), cash, {})).error).toBeNull();
    expect(m.close).toHaveBeenCalledTimes(1);
  });

  it("ใช้วิธีแอปโอนกับบิลธรรมดา คูปอง โต๊ะ หรือเปิดบิลค้างไม่ได้", async () => {
    const plain = addToCart(emptyCart("s"), { product, variant: null, modifiers: [] });
    expect((await checkoutAndPayAction(plain, other, { deliveryAppPaysLater: true })).error).toContain("เลือกแอป");
    expect((await checkoutAndPayAction(cart, cash, { couponCode: "SAVE" })).error).toContain("คูปอง");
    expect((await checkoutAndPayAction(cart, cash, { tableId: "t" })).error).toContain("โต๊ะ");
    expect((await submitOrderAction(cart)).error).toContain("รับชำระทันที");
    expect(m.create).not.toHaveBeenCalled();
  });
});
