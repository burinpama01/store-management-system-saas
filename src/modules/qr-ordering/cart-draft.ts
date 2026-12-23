import { addToCart, emptyCart } from "@/modules/pos/cart";
import type { Cart } from "@/modules/pos/types";
import { sellableVariantUnits, type Product } from "@/modules/catalog/types";

/**
 * ตะกร้าของลูกค้า QR ที่เก็บไว้ในเครื่อง (รีเฟรช/แท็บถูกปิดแล้วของยังอยู่)
 * เก็บเฉพาะ "เลือกอะไรไว้" ไม่ใช่ราคาที่เชื่อถือได้ — ตอนกู้คืนประกอบใหม่จากเมนูปัจจุบันเสมอ
 */
export interface QrCartDraft {
  v: 1;
  /** เวลาเริ่มรอบของโต๊ะ — คนละรอบ = ลูกค้าคนละกลุ่ม ห้ามเห็นตะกร้าเก่า */
  session: string | null;
  savedAt: number;
  items: {
    productId: string;
    name: string;
    variantId: string | null;
    optionIds: string[];
    quantity: number;
    note?: string;
    unitPrice: number;
  }[];
  /** การส่งครั้งล่าสุดที่ยังไม่รู้ผล (เน็ตหลุด) — ใช้รหัสคำขอเดิมเมื่อส่งใหม่ */
  attempt?: QrSubmitAttempt | null;
}

export interface QrSubmitAttempt {
  key: string;
  fingerprint: string;
}

const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;
/** ยังไม่มีรอบโต๊ะ (ร้านที่ลูกค้าเปิดโต๊ะเอง) ไม่มีอะไรบอกว่าคนละกลุ่ม จึงเก็บสั้นกว่า */
const NO_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

export function qrCartStorageKey(storeId: string, tableId: string): string {
  return `qr-cart:${storeId}:${tableId}`;
}

/** รหัสคำขอผูกกับรายการ — แก้ตะกร้าแล้วต้องเป็นคำขอใหม่ */
export function cartFingerprint(cart: Cart): string {
  return cart.items.map((item) => `${item.key}x${item.quantity}`).sort().join("|");
}

export function toCartDraft(cart: Cart, session: string | null, attempt: QrSubmitAttempt | null, now: number): QrCartDraft {
  return {
    v: 1,
    session,
    savedAt: now,
    items: cart.items.map((item) => ({
      productId: item.productId,
      name: item.productName,
      variantId: item.variant?.id ?? null,
      optionIds: item.modifiers.map((m) => m.option.id),
      quantity: item.quantity,
      note: item.note,
      unitPrice: item.unitPrice,
    })),
    attempt,
  };
}

export function parseCartDraft(raw: string | null, session: string | null, now: number): QrCartDraft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw) as QrCartDraft;
    if (draft?.v !== 1 || !Array.isArray(draft.items) || draft.items.length === 0) return null;
    const age = now - draft.savedAt;
    if (!(age >= 0)) return null;
    if (draft.session === null) return age <= NO_SESSION_TTL_MS ? draft : null;
    return draft.session === session && age <= DRAFT_TTL_MS ? draft : null;
  } catch {
    return null;
  }
}

export interface RestoredCart {
  cart: Cart;
  /** รายการที่ใส่กลับไม่ได้ (หมด/ปิดขาย/ตัวเลือกถูกลบ) */
  removed: string[];
  /** รายการที่ราคาไม่เท่าตอนเลือก */
  repriced: string[];
}

export function restoreCart(draft: QrCartDraft, products: Product[], storeId: string): RestoredCart {
  let cart = emptyCart(storeId);
  const removed: string[] = [];
  const repriced: string[] = [];
  for (const item of draft.items) {
    const product = products.find((p) => p.id === item.productId);
    const variant = item.variantId ? (product?.variants.find((v) => v.id === item.variantId) ?? null) : null;
    const modifiers = (item.optionIds ?? []).map((id) => {
      const group = product?.modifierGroups.find((g) => g.options.some((o) => o.id === id));
      const option = group?.options.find((o) => o.id === id);
      return group && option ? { groupId: group.id, groupName: group.name, option } : null;
    });
    const quantity = Math.min(99, Math.floor(Number(item.quantity)));
    const variantMissing = item.variantId ? !variant : (product?.variants.length ?? 0) > 0;
    const soldOut = variant ? (sellableVariantUnits(variant) ?? Infinity) < quantity : false;
    if (!product || !(quantity > 0) || variantMissing || soldOut || modifiers.some((m) => m === null)) {
      removed.push(item.name);
      continue;
    }
    const before = cart;
    cart = addToCart(cart, {
      product,
      variant,
      modifiers: modifiers.filter((m) => m !== null),
      quantity,
      note: item.note,
    });
    const line = cart.items.find((next) => !before.items.some((prev) => prev.key === next.key));
    if (line && line.unitPrice !== item.unitPrice) repriced.push(item.name);
  }
  return { cart, removed, repriced };
}

export function restoredCartNotice({ removed, repriced }: Pick<RestoredCart, "removed" | "repriced">): string | null {
  const parts = [
    removed.length ? `นำออกเพราะหมดหรือเปลี่ยนตัวเลือก: ${removed.join(", ")}` : null,
    repriced.length ? `ราคาเปลี่ยนแล้ว: ${repriced.join(", ")}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
