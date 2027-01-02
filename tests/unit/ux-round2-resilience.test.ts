/** รอบ 2: งานไม่หายและจอไม่พัง — ตะกร้า QR, ออกจากหน้าขาย, เน็ตหลุด */
import { describe, expect, it, vi } from "vitest";
import { addToCart, emptyCart } from "@/modules/pos/cart";
import type { Product } from "@/modules/catalog/types";
import {
  cartFingerprint,
  parseCartDraft,
  restoreCart,
  restoredCartNotice,
  toCartDraft,
} from "@/modules/qr-ordering/cart-draft";
import { isDocumentRequest, isOpenBeforeClockIn } from "@/modules/attendance/clock-in-gate";
import { decidePosLeave, POS_LEAVE_EVENT, requestPosLeave, type PosLeaveDetail } from "@/shared/pos/leave-pos";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-22T10:00:00Z");
const product = (patch: Partial<Product> = {}): Product =>
  ({
    id: "p1", storeId: "s", organizationId: "o", categoryId: "c", name: "ชาเย็น", basePrice: 40,
    isActive: true, variants: [],
    modifierGroups: [{ id: "g", name: "หวาน", options: [{ id: "o1", name: "หวานน้อย", priceAdjustment: 5 }] }],
    ...patch,
  }) as unknown as Product;
const cartWith = (p: Product) =>
  addToCart(emptyCart("s"), {
    product: p,
    variant: null,
    modifiers: [{ groupId: "g", groupName: "หวาน", option: p.modifierGroups[0].options[0] }],
    quantity: 2,
    note: "แยกน้ำแข็ง",
  });

describe("ตะกร้า QR หลังรีเฟรช", () => {
  it("ของ ตัวเลือก จำนวน หมายเหตุ กลับมาครบและยอดเท่าเดิม", () => {
    const cart = cartWith(product());
    const raw = JSON.stringify(toCartDraft(cart, "S1", { key: "k", fingerprint: cartFingerprint(cart) }, NOW));
    const draft = parseCartDraft(raw, "S1", NOW + HOUR)!;
    const restored = restoreCart(draft, [product()], "s");
    expect(restored.cart).toEqual(cart);
    expect(restoredCartNotice(restored)).toBeNull();
    expect(draft.attempt).toEqual({ key: "k", fingerprint: cartFingerprint(restored.cart) });
  });

  it("ลูกค้ารอบถัดไป โต๊ะที่ปิดแล้ว และของเก่าเกินกำหนด ไม่เห็นตะกร้าเดิม", () => {
    const raw = JSON.stringify(toCartDraft(cartWith(product()), "S1", null, NOW));
    expect(parseCartDraft(raw, "S2", NOW)).toBeNull();
    expect(parseCartDraft(raw, null, NOW)).toBeNull();
    expect(parseCartDraft(raw, "S1", NOW + 13 * HOUR)).toBeNull();
    const unopened = JSON.stringify(toCartDraft(cartWith(product()), null, null, NOW));
    expect(parseCartDraft(unopened, "S1", NOW + HOUR)).not.toBeNull();
    expect(parseCartDraft(unopened, null, NOW + 3 * HOUR)).toBeNull();
    expect(parseCartDraft("{พัง", "S1", NOW)).toBeNull();
  });

  it("ราคาเปลี่ยนใช้ราคาใหม่และบอก; ของหมด/ตัวเลือกถูกลบเอาออกและบอก", () => {
    const draft = toCartDraft(cartWith(product()), "S1", null, NOW);
    const up = restoreCart(draft, [product({ basePrice: 50 })], "s");
    expect(up.cart.total).toBe(110);
    expect(restoredCartNotice(up)).toContain("ราคาเปลี่ยนแล้ว: ชาเย็น");
    for (const menu of [[], [product({ modifierGroups: [] })]]) {
      const gone = restoreCart(draft, menu, "s");
      expect(gone.cart.items).toHaveLength(0);
      expect(gone.removed).toEqual(["ชาเย็น"]);
    }
  });

  it("แก้ตะกร้าแล้วต้องไม่ใช่คำขอเดิม", () => {
    const cart = cartWith(product());
    const more = { ...cart, items: cart.items.map((i) => ({ ...i, quantity: 3 })) };
    expect(cartFingerprint(more)).not.toBe(cartFingerprint(cart));
  });
});

describe("ออกจากหน้าขายเมื่อมีออเดอร์เด้ง", () => {
  const base = { phase: "ordering", billPending: false, isPaying: false, itemCount: 2 };
  it("มีของ = เก็บตั๋วก่อน, ว่าง = ไปได้, บิลรอจ่าย = อยู่ก่อน, จ่ายแล้ว = ไปได้โดยไม่เก็บซ้ำ", () => {
    expect(decidePosLeave(base)).toBe("save");
    expect(decidePosLeave({ ...base, itemCount: 0 })).toBe("go");
    expect(decidePosLeave({ ...base, phase: "payment", billPending: true })).toBe("stay");
    expect(decidePosLeave({ ...base, phase: "payment", isPaying: true })).toBe("stay");
    expect(decidePosLeave({ ...base, phase: "receipt" })).toBe("go");
  });

  it("รอหน้าขายเก็บตะกร้าเสร็จก่อน และไม่ไปถ้าเก็บไม่สำเร็จ", async () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    try {
      expect(await requestPosLeave()).toBe(true);
      let result = Promise.resolve(true);
      target.addEventListener(POS_LEAVE_EVENT, (e) => (e as CustomEvent<PosLeaveDetail>).detail.tasks.push(result));
      expect(await requestPosLeave()).toBe(true);
      result = Promise.resolve(false);
      expect(await requestPosLeave()).toBe(false);
      result = Promise.reject(new Error("storage"));
      expect(await requestPosLeave()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("พาไปลงเวลาก่อน", () => {
  it("redirect เฉพาะการเปิดหน้าเต็ม ไม่ใช่ refresh หรือ server action", () => {
    expect(isDocumentRequest("text/html,application/xhtml+xml,*/*;q=0.8")).toBe(true);
    expect(isDocumentRequest("*/*")).toBe(false);
    expect(isDocumentRequest("text/x-component")).toBe(false);
    expect(isDocumentRequest(null)).toBe(false);
  });
  it("หน้าลงเวลา ขอลา อนุมัติ และสมุดหุ้นส่วน เปิดได้ก่อนลงเวลา", () => {
    expect(["/attendance", "/my-leave", "/approvals", "/partners", "/accounting", "/qr-orders"].map(isOpenBeforeClockIn)).toEqual([true, true, true, true, false, false]);
  });
});
