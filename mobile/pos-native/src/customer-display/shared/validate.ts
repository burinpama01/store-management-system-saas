/**
 * ตรวจ snapshot จอลูกค้าที่รับมาจากภายนอก (BroadcastChannel / Realtime) — ใช้ทั้งเว็บและแอป POS
 * ไม่มี import ภายนอก (แอปคอมไพล์ไฟล์นี้ด้วย)
 */
import {
  CUSTOMER_DISPLAY_CHANNEL,
  type CustomerDisplayCustomer,
  type CustomerDisplayPayment,
  type CustomerDisplaySnapshot,
} from "./snapshot";

function isValidCustomerDisplayCustomer(value: unknown): value is CustomerDisplayCustomer {
  if (!value || typeof value !== "object") return false;
  const customer = value as Partial<CustomerDisplayCustomer>;
  const hasName = typeof customer.name === "string" && customer.name.trim().length > 0;
  const hasPointsEarned = typeof customer.pointsEarned === "number" && Number.isFinite(customer.pointsEarned);
  const hasPointsBalance = typeof customer.pointsBalance === "number" && Number.isFinite(customer.pointsBalance);
  return (
    (customer.name === undefined || hasName) &&
    (customer.pointsEarned === undefined || hasPointsEarned) &&
    (customer.pointsBalance === undefined || hasPointsBalance) &&
    (hasName || hasPointsEarned || hasPointsBalance)
  );
}

export function isValidCustomerDisplayPayment(value: unknown): value is CustomerDisplayPayment {
  if (!value || typeof value !== "object") return false;
  const payment = value as Partial<CustomerDisplayPayment>;
  return (
    (payment.method === "qr_promptpay" || payment.method === "truemoney") &&
    typeof payment.amount === "number" &&
    Number.isFinite(payment.amount) &&
    payment.amount > 0 &&
    typeof payment.promptPayPayload === "string" &&
    // เว็บ/โปรแกรม Windows ส่ง payload EMV · แอป POS ส่งรูป QR สำเร็จรูป (imageUri) มากับ payload ว่าง
    (payment.promptPayPayload.trim().length > 0 || isCustomerDisplayQrImage(payment.imageUri))
  );
}

/** รูป QR จากแอป POS: data URI ของ PNG/JPEG เท่านั้น (ไม่รับลิงก์ภายนอก) ไม่เกิน ~150KB */
export function isCustomerDisplayQrImage(value: unknown): value is string {
  return typeof value === "string" && value.length <= 200_000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function isValidCustomerDisplayItem(value: unknown): value is CustomerDisplaySnapshot["items"][number] {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<CustomerDisplaySnapshot["items"][number]>;
  return (
    typeof item.name === "string" &&
    item.name.trim().length > 0 &&
    (item.variantName === undefined || typeof item.variantName === "string") &&
    Array.isArray(item.options) &&
    item.options.every((option) => typeof option === "string" && option.trim().length > 0) &&
    typeof item.quantity === "number" &&
    Number.isFinite(item.quantity) &&
    typeof item.unitPrice === "number" &&
    Number.isFinite(item.unitPrice) &&
    typeof item.totalPrice === "number" &&
    Number.isFinite(item.totalPrice)
  );
}

export function validateCustomerDisplayMessage(value: unknown): value is CustomerDisplaySnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<CustomerDisplaySnapshot>;
  return (
    snapshot.channel === CUSTOMER_DISPLAY_CHANNEL &&
    ["idle", "scanning", "checkout", "paid"].includes(String(snapshot.status)) &&
    Array.isArray(snapshot.items) &&
    snapshot.items.every(isValidCustomerDisplayItem) &&
    typeof snapshot.subtotal === "number" &&
    typeof snapshot.discount === "number" &&
    typeof snapshot.total === "number" &&
    (snapshot.customer === undefined || isValidCustomerDisplayCustomer(snapshot.customer)) &&
    (snapshot.payment === undefined || isValidCustomerDisplayPayment(snapshot.payment))
  );
}

/**
 * บิลที่มาช้ากว่าบิลที่โชว์อยู่ (คำขอเก่าค้างในเน็ตแล้วเพิ่งถึง) — ห้ามเอามาทับ
 * ห่างเกิน 1 นาที = นาฬิกาเครื่องขายถูกปรับ ไม่ใช่ข้อความค้าง → รับตามปกติ
 */
export function isOutdatedSnapshot(prev: { updatedAt?: unknown } | null, next: { updatedAt?: unknown }): boolean {
  if (!prev || typeof prev.updatedAt !== "string" || typeof next.updatedAt !== "string") return false;
  const behind = Date.parse(prev.updatedAt) - Date.parse(next.updatedAt);
  return behind > 0 && behind < 60_000;
}
