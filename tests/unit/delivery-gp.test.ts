import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addToCart, applyDeliveryGp, applyDiscount, emptyCart, updateQuantity } from "@/modules/pos/cart";
import { buildTrustedCartFromCatalog } from "@/modules/pos/server-cart";
import { posPaymentLabel } from "@/modules/pos/payment-label";
import { cashRoundingSatang, deliveryGpNote, parseDeliveryAppInput, percentOfBaht, riderCashHint } from "@/modules/delivery-apps/gp";
import { deliveryCartConflict } from "@/modules/delivery-apps/repository";
import type { Product } from "@/modules/catalog/types";

const foodman = { id: "app-1", name: "Foodman", gpPercent: 16 };
const product = (price: number) =>
  ({
    id: "p1", storeId: "s1", organizationId: "o1", categoryId: "c1", name: "ข้าว", price, basePrice: price,
    isActive: true, availableForPos: true, variants: [], modifierGroups: [], units: [],
  }) as unknown as Product;
const cartOf = (price: number, quantity = 1) =>
  addToCart(emptyCart("s1"), { product: product(price), variant: null, modifiers: [], quantity });

describe("ปุ่มหักค่า GP แอปเดลิเวอรี", () => {
  it("หัก 16% ได้เศษสตางค์ตรง: บิล 285 หัก 45.60 เหลือ 239.40", () => {
    const cart = applyDeliveryGp(cartOf(285), foodman);
    expect(cart).toMatchObject({ subtotal: 285, discount: 45.6, total: 239.4, discountNote: "GP Foodman 16%", deliveryGp: { appId: "app-1", name: "Foodman" } });
  });

  it("ปัดครึ่งสตางค์ขึ้น ไม่เพี้ยนจากทศนิยมของคอมพิวเตอร์", () => {
    expect(percentOfBaht(50.5, 15)).toBe(7.58);
    expect(percentOfBaht(100, 32.1)).toBe(32.1);
    for (let satang = 1; satang < 60000; satang += 7) {
      const exact = Math.floor((satang * 3210 + 5000) / 10000);
      expect(Math.round(percentOfBaht(satang / 100, 32.1) * 100)).toBe(exact);
    }
  });

  it("แก้จำนวนแล้วค่า GP คิดใหม่ และใส่ส่วนลดอื่นแทนแล้วไม่ใช่บิลแอป", () => {
    const cart = applyDeliveryGp(cartOf(285), foodman);
    expect(updateQuantity(cart, cart.items[0].key, 2)).toMatchObject({ discount: 91.2, total: 478.8, deliveryGp: { appId: "app-1" } });
    expect(applyDiscount(cart, 10).deliveryGp).toBeUndefined();
    expect(applyDiscount(cart, 0)).toMatchObject({ discount: 0, total: 285 });
    expect(updateQuantity(cart, cart.items[0].key, 0).deliveryGp).toBeUndefined();
  });

  it("เซิร์ฟเวอร์คิดยอดได้เท่าหน้าขาย และต้องมีสิทธิ์ลดราคา", () => {
    const cart = applyDeliveryGp(cartOf(50.5), { ...foodman, gpPercent: 15 });
    const trusted = buildTrustedCartFromCatalog(cart, [product(50.5)], { storeId: "s1", canDiscount: true });
    expect(trusted).toMatchObject({ discount: cart.discount, total: cart.total, discountNote: cart.discountNote, deliveryGp: cart.deliveryGp });
    expect(() => buildTrustedCartFromCatalog(cart, [product(50.5)], { storeId: "s1", canDiscount: false })).toThrow("ไม่มีสิทธิ์");
  });

  it("ห้ามปนกับโต๊ะ คูปอง และแพ็ก", () => {
    const cart = applyDeliveryGp(cartOf(285), foodman);
    expect(deliveryCartConflict(cart, {})).toBeNull();
    expect(deliveryCartConflict(cart, { tableId: "t1" })).toContain("โต๊ะ");
    expect(deliveryCartConflict(cart, { couponCode: "SAVE" })).toContain("คูปอง");
    expect(deliveryCartConflict({ ...cart, items: [{ ...cart.items[0], prepaidPassId: "pass" }] }, {})).toContain("แพ็ก");
  });

  it("ค่า GP รับทศนิยม 2 ตำแหน่ง ไม่รับ 0, 100 หรือค่าติดลบ", () => {
    expect(parseDeliveryAppInput({ name: "  Food   man ", gpPercent: "32.10" })).toEqual({ ok: true, name: "Food man", gpPercent: 32.1 });
    for (const gpPercent of ["", "0", "0.00", "100", "-5", "16.125", "abc", "1e1"]) {
      expect(parseDeliveryAppInput({ name: "x", gpPercent }).ok).toBe(false);
    }
    expect(parseDeliveryAppInput({ name: " ", gpPercent: "16" }).ok).toBe(false);
  });

  it("ชื่อแอปอยู่ในหมายเหตุบิลและในวิธีชำระ", () => {
    expect(deliveryGpNote({ name: "LINE MAN", gpPercent: 32.1 })).toBe("GP LINE MAN 32.1%");
    expect(posPaymentLabel({ method: "other", reference: "DELIVERY:Foodman" })).toBe("Foodman โอนให้ร้าน");
    expect(posPaymentLabel({ method: "cash", reference: null })).toBe("เงินสด");
  });
});

describe("คำเตือนช่องรับเงินเมื่อบิลไรเดอร์จ่ายสดมีเศษสตางค์", () => {
  it("ยังไม่กรอก ใส่พอดียอด หรือใส่ขาด: บอกยอดที่ต้องใส่พร้อมตัวอย่าง", () => {
    const hint = "บิลมีเศษสตางค์ ให้ใส่เงินที่ร้านได้จริงหลังทอน: ไรเดอร์ให้ ฿46 ใส่ ฿46 · ให้ ฿100 แล้วทอน ฿54 ถ้วน ใส่ ฿46 ไม่ใช่ ฿100";
    for (const received of [null, 4560, 4000]) expect(riderCashHint(received, 4560)).toBe(hint);
    expect(riderCashHint(null, 123940)).toContain("ให้ ฿1,300 แล้วทอน ฿60 ถ้วน ใส่ ฿1,240");
  });

  it("ใส่ 100 บนบิล 45.60: บอกให้ใส่ 46 ถ้าทอน 54 ถ้วน", () => {
    expect(riderCashHint(10000, 4560)).toBe("ถ้าทอน ฿54 ถ้วน ให้ใส่ ฿46 ไม่ใช่ ฿100 (ใส่ ฿100 ระบบจะคิดเงินทอน ฿54.40)");
  });

  it("ไม่เตือนเมื่อบิลลงตัว ใส่ 46/45 แล้ว หรือเงินทอนเป็นบาทถ้วน", () => {
    expect(riderCashHint(null, 4500)).toBeNull();
    expect(riderCashHint(10000, 4500)).toBeNull();
    for (const received of [4600, 4500, 10060]) expect(riderCashHint(received, 4560)).toBeNull();
  });

  it("ยอดที่แนะนำต้องเข้ากติการับตามจริงเสมอ", () => {
    for (let total = 101; total < 30000; total += 37) {
      for (const received of [10000, 50000, 100000]) {
        const advised = riderCashHint(received, total)?.match(/^ถ้าทอน .* ให้ใส่ ฿([\d,.]+) ไม่ใช่/)?.[1];
        if (advised) expect(cashRoundingSatang(Math.round(Number(advised.replace(/,/g, "")) * 100), total)).toBeGreaterThan(0);
      }
    }
  });

  it("หน้าจอเว็บและแอปแสดงคำเตือนเฉพาะบิลแอปที่ไรเดอร์จ่ายสด", () => {
    const web = readFileSync("src/app/pos/PosTerminal.tsx", "utf8");
    expect(web).toMatch(/const riderHint = method === "cash" && cart\.deliveryGp\s+\? riderCashHint\(/);
    expect(web).toMatch(/\{riderHint && \(\s+<p[^>]+role="status">\s+\{riderHint\}/);
    const field = readFileSync("mobile/pos-native/src/CashReceived.tsx", "utf8");
    expect(field).toContain("const hint = allowRounding ? riderCashHint(amount, totalSatang) : null;");
    expect(field).toMatch(/\{hint && <Text[^>]+>\{hint\}<\/Text>\}/);
    expect(readFileSync("mobile/pos-native/App.tsx", "utf8")).toContain("allowRounding={!!gpApp}");
  });
});
