import { describe, expect, it } from "vitest";
import { addToCart, applyDeliveryGp, applyDiscount, emptyCart, updateQuantity } from "@/modules/pos/cart";
import { buildTrustedCartFromCatalog } from "@/modules/pos/server-cart";
import { posPaymentLabel } from "@/modules/pos/payment-label";
import { deliveryGpNote, parseDeliveryAppInput, percentOfBaht } from "@/modules/delivery-apps/gp";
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
