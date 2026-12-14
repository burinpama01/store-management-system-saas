import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluateOnlineCoupon, onlineOrderTotal } from "@/modules/online-orders/coupon";
import { computeRiderPay } from "@/modules/online-orders/core";
import { evaluateCouponForCart } from "@/modules/promotions/coupon-policy";
import type { CouponPolicy } from "@/modules/promotions/types";

const STORE = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-01T05:00:00Z");
const read = (p: string) => readFileSync(p, "utf8");

function coupon(partial: Partial<CouponPolicy & { allowOnline: boolean }> = {}): CouponPolicy & { allowOnline: boolean } {
  return {
    id: "c1",
    storeId: STORE,
    code: "FREESHIP",
    name: "ส่งฟรี",
    discountType: "percentage",
    discountValue: 100,
    minSubtotal: 0,
    startsAt: null,
    endsAt: null,
    isActive: true,
    maxRedemptions: null,
    redeemedCount: 0,
    maxRedemptionsPerCustomer: null,
    customerRedeemedCount: 0,
    customerIds: [],
    stackableWithManualDiscount: false,
    allowOnline: true,
    appliesTo: "delivery",
    ...partial,
  };
}

const run = (c: ReturnType<typeof coupon>, extra: Partial<Parameters<typeof evaluateOnlineCoupon>[0]> = {}) =>
  evaluateOnlineCoupon({ coupon: c, code: "freeship", storeId: STORE, subtotal: 180, deliveryFee: 35, fulfillment: "delivery", customerId: null, now: NOW, ...extra });

describe("คูปองค่าส่ง — คิดส่วนลด", () => {
  it("ส่งฟรี (100%) = ลดค่าส่งเต็ม ไม่แตะค่าอาหาร", () => {
    const r = run(coupon());
    expect(r).toMatchObject({ ok: true, discount: 0, deliveryDiscount: 35, appliesTo: "delivery" });
    expect(onlineOrderTotal(180, 0, 35, 35)).toBe(180);
  });

  it("ลด ฿X เกินค่าส่ง = ลดได้แค่ค่าส่ง", () => {
    expect(run(coupon({ discountType: "amount", discountValue: 50 }))).toMatchObject({ ok: true, deliveryDiscount: 35 });
  });

  it("ลด ฿X น้อยกว่าค่าส่ง", () => {
    const r = run(coupon({ discountType: "amount", discountValue: 20 }));
    expect(r).toMatchObject({ ok: true, deliveryDiscount: 20 });
    expect(onlineOrderTotal(180, 0, 35, 20)).toBe(195);
  });

  it("ลด % ของค่าส่ง", () => {
    expect(run(coupon({ discountValue: 50 }))).toMatchObject({ ok: true, deliveryDiscount: 17.5 });
  });

  it("รับที่ร้าน = ใช้ไม่ได้", () => {
    expect(run(coupon(), { fulfillment: "pickup", deliveryFee: 0 })).toMatchObject({ ok: false, error: "คูปองนี้ใช้กับส่งถึงบ้านเท่านั้น" });
  });

  it("ไม่ระบุช่องทาง = ถือว่ารับที่ร้าน (ไม่ลดค่าส่งโดยไม่ตั้งใจ)", () => {
    const { fulfillment: _omit, ...rest } = { coupon: coupon(), code: "freeship", storeId: STORE, subtotal: 180, deliveryFee: 35, fulfillment: "delivery" as const, customerId: null, now: NOW };
    void _omit;
    expect(evaluateOnlineCoupon(rest).ok).toBe(false);
  });

  it("ค่าส่งเป็น 0 อยู่แล้ว = แจ้งส่งฟรีอยู่แล้ว ไม่นับสิทธิ์", () => {
    expect(run(coupon(), { deliveryFee: 0 })).toMatchObject({ ok: false, error: "ออเดอร์นี้ส่งฟรีอยู่แล้ว" });
  });

  it("ยังใช้กติกาเดิม: ขั้นต่ำค่าอาหาร / หมดอายุ", () => {
    expect(run(coupon({ minSubtotal: 200 })).ok).toBe(false);
    expect(run(coupon({ endsAt: "2026-11-01T00:00:00Z" })).ok).toBe(false);
  });

  it("ยอดชำระเหลืออย่างน้อย 1 บาท", () => {
    const r = run(coupon({ discountType: "amount", discountValue: 100 }), { subtotal: 0.5, deliveryFee: 30 });
    expect(r).toMatchObject({ ok: true, deliveryDiscount: 29.5 });
    expect(onlineOrderTotal(0.5, 0, 30, 29.5)).toBe(1);
  });

  it("คูปองค่าอาหารเดิมไม่เปลี่ยน", () => {
    expect(run(coupon({ appliesTo: "items", discountType: "amount", discountValue: 20 }))).toMatchObject({ ok: true, discount: 20, deliveryDiscount: 0, appliesTo: "items" });
  });
});

describe("คูปองค่าส่ง — กันใช้นอกสั่งออนไลน์", () => {
  it("POS/ร้านขายของชำ/แอป (evaluateCouponForCart) ปฏิเสธ", () => {
    const r = evaluateCouponForCart({ coupon: coupon(), cart: { storeId: STORE, subtotal: 500, discount: 0 }, code: "FREESHIP", now: NOW });
    expect(r).toMatchObject({ ok: false, reason: "coupon_delivery_only" });
  });

  it("migration: คอลัมน์ default เดิม + check + RPC ตรวจ + trigger กัน POS", () => {
    const sql = read("supabase/migrations/20261226120000_free_delivery_coupon.sql");
    expect(sql).toContain("add column if not exists applies_to text not null default 'items'");
    expect(sql).toContain("(applies_to = 'items' or allow_online)");
    expect(sql).toContain("add column if not exists delivery_discount numeric(12,2) not null default 0");
    expect(sql).toContain("check (delivery_discount >= 0 and delivery_discount <= delivery_fee)");
    expect(sql).toContain("round(p_discount, 2) <> round(v_order.delivery_discount, 2)");
    expect(sql).toContain("before insert on public.coupon_redemptions");
    expect(sql).toMatch(/new\.online_order_id is null\s+and exists \(select 1 from public\.coupons c where c\.id = new\.coupon_id and c\.applies_to = 'delivery'\)/);
    expect(sql.split("grant execute on function public.reserve_online_order_coupon(uuid, uuid, uuid, numeric) to service_role;").length).toBe(2);
  });
});

describe("คูปองค่าส่ง — ออเดอร์/บิล/คนส่ง", () => {
  it("สร้างออเดอร์เก็บ delivery_discount และจองสิทธิ์ด้วยส่วนลดค่าส่ง", () => {
    const src = read("src/app/s/[slug]/order/actions.ts");
    expect(src).toContain("onlineOrderTotal(priced.subtotal, discount, fee.fee, deliveryDiscount)");
    expect(src).toContain("...(deliveryDiscount > 0 ? { delivery_discount: deliveryDiscount } : {})");
    expect(src).toContain('discount: applied.appliesTo === "delivery" ? deliveryDiscount : discount,');
    expect(src).toContain('applied?.appliesTo === "delivery" && deliveryDiscount <= 0');
    // เพดานเก็บปลายทางเทียบยอดหลังหักส่วนลดค่าส่ง
    expect(src.indexOf("if (total > cap)")).toBeGreaterThan(src.indexOf("onlineOrderTotal(priced.subtotal, discount, fee.fee, deliveryDiscount)"));
  });

  it("บิล POS ลงส่วนลดค่าส่งเป็นส่วนลดคูปองท้ายบิล", () => {
    const src = read("src/app/(dashboard)/website/orders/actions.ts");
    expect(src).toContain("order.couponId && (order.discount > 0 || order.deliveryDiscount > 0)");
    expect(src).toContain('`${isDelivery ? "คูปองค่าส่ง" : "คูปอง"}');
    expect(src).toContain("coupon_discount_amount: amount,");
  });

  it("คนส่งได้ค่าส่งเต็ม (ร้านออกค่าโปร) — คิดจาก deliveryFee เต็ม", () => {
    expect(computeRiderPay({ subtotal: 180, deliveryFee: 35, rate: 0, includeFee: true })).toBe(35);
    expect(read("src/modules/online-orders/transition-service.ts")).toContain("deliveryFee: order.deliveryFee");
  });

  it("หน้าจอแสดงส่วนลดค่าส่ง + ฟอร์มคูปองมีตัวเลือกค่าส่ง", () => {
    expect(read("src/app/s/[slug]/order/OrderApp.tsx")).toContain('data-testid="order-delivery-discount"');
    expect(read("src/app/s/[slug]/order/t/[token]/TrackingClient.tsx")).toContain("view.deliveryDiscount > 0");
    expect(read("src/app/(dashboard)/website/orders/OnlineOrdersBoard.tsx")).toContain("o.deliveryDiscount > 0");
    expect(read("src/app/pos/OnlineOrderTickets.tsx")).toContain("order.deliveryDiscount > 0");
    const form = read("src/app/(dashboard)/customers/CustomerLoyaltyManager.tsx");
    expect(form).toContain('data-testid="coupon-applies-to"');
    expect(form).toContain('data-testid="coupon-free-delivery-preset"');
    expect(read("src/app/(dashboard)/customers/actions.ts")).toContain('allowOnline: appliesTo === "delivery" ? true');
  });
});
