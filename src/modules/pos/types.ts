import type { ModifierOption, ProductVariant } from "@/modules/catalog/types";

export type OrderStatus =
  | "draft"
  | "open"
  | "pending_payment"
  | "paid"
  | "refunded"
  | "voided"
  | "cancelled";

export type PaymentMethod =
  | "cash"
  | "qr_promptpay"
  | "credit_card"
  | "bank_transfer"
  | "other";

export type PaymentStatus = "pending" | "completed" | "failed" | "refunded";

export interface SelectedModifier {
  modifierGroupId: string;
  modifierGroupName: string;
  option: Pick<ModifierOption, "id" | "name" | "priceAdjustment">;
}

/** หน่วยขายแพ็คที่เลือกในตะกร้า (โหล/ลัง) — quantity คือตัวคูณสต๊อกต่อ 1 หน่วย */
export interface CartItemUnit {
  id: string;
  name: string;
  quantity: number;
}

export interface CartItem {
  key: string;
  productId: string;
  productName: string;
  categoryId: string;
  variant: Pick<ProductVariant, "id" | "name" | "priceAdjustment"> | null;
  /** null/undefined = ขายหน่วยฐาน (ชิ้น) */
  unit?: CartItemUnit | null;
  modifiers: SelectedModifier[];
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  discount?: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountNote?: string;
  note?: string;
  /** Set when this line is a redeemed product reward (priced ฿0, validated server-side via the voucher). */
  rewardVoucherCode?: string;
  /** บรรทัดใช้แพ็กซื้อล่วงหน้า (ราคา ฿0) — server จองสิทธิ์จากแพ็กนี้ตอนสร้างออเดอร์ */
  prepaidPassId?: string;
}

export type DiscountType = "amount" | "percentage";

export interface ReceiptMissionProgress {
  name: string;
  progress: number;
  targetCount: number;
  completed: boolean;
  /** วิธีนับ — ใบเสร็จแสดงหน่วย (ชิ้น/บาท/ครั้ง) ไม่มี = ชิ้น */
  countMode?: "items" | "spend" | "orders";
  /** รางวัลเป็นแต้ม (ครบแล้วแต้มเข้าบัญชีเลย ไม่ใช่คูปอง) */
  pointsReward?: boolean;
}

export interface Cart {
  storeId: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountNote?: string;
  /** คนที่ให้ส่วนลดท้ายบิลของบิลพัก — server ประทับตอนเก็บตั๋วเท่านั้น ค่าจากเครื่องขายไม่ถูกใช้ */
  discountByUserId?: string;
  /** กดปุ่มแอปเดลิเวอรี: ส่วนลดท้ายบิลใบนี้คือค่า GP ของแอป (เซิร์ฟเวอร์ตรวจ % กับที่ร้านตั้งอีกครั้ง) */
  deliveryGp?: { appId: string; name: string };
  total: number;
}

export interface SavedOrderTicket {
  id: string;
  ticketNumber: string;
  label: string;
  cart: Cart;
  tableId?: string;
  tableNumber?: string;
  customerName?: string;
  note?: string;
  buffetSessionId?: string;
  /** table_auto = ตั๋วที่ระบบเปิดรอไว้ตอนเปิดโต๊ะ (1 ใบต่อโต๊ะ) */
  ticketSource?: "manual" | "table_auto";
  syncState?: "synced" | "local" | "sync_failed";
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  storeId: string;
  organizationId: string;
  orderNumber: string;
  status: OrderStatus;
  tableId?: string;
  tableNumber?: string;
  buffetSessionId?: string;
  cashierId: string | null;
  customerId?: string;
  couponId?: string;
  couponDiscountAmount?: number;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  loyaltyPointsBalance?: number;
  /** ภารกิจสะสมที่บิลนี้ถูกนับ (โหลดหลังจ่าย) — ใบเสร็จพิมพ์ “อีก X ชิ้นได้รางวัล” */
  missionProgress?: ReceiptMissionProgress[];
  items: OrderItem[];
  subtotal: number;
  discount: number;
  discountNote?: string;
  total: number;
  payments: Payment[];
  note?: string;
  qrOrderSource?: boolean;
  /** บิลรวมโต๊ะ (ออเดอร์ QR + รายการหน้าร้านของโต๊ะรวมเป็นบิลเดียว) — รายงานนับในช่องทาง QR */
  tableBill?: boolean;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  voidedAt?: string;
  voidReason?: string;
  voidedByUserId?: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  variantId?: string;
  variantName?: string;
  unitId?: string;
  unitName?: string;
  /** ตัวคูณสต๊อกต่อ 1 หน่วยที่ขาย (1 = หน่วยฐาน, 12 = โหล) */
  unitQuantity?: number;
  modifiers: SelectedModifier[];
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  discount?: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountNote?: string;
  note?: string;
}

export interface Payment {
  id: string;
  orderId: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  reference?: string;
  receivedAmount?: number;
  changeAmount?: number;
  processedAt: string;
  processedByUserId: string;
  /** ช่องทางที่บันทึกไว้ครั้งแรก — มีค่าเมื่อบิลนี้ถูกแก้ช่องทางชำระภายหลังเท่านั้น */
  originalMethod?: PaymentMethod;
  methodChangedAt?: string;
  methodChangeReason?: string;
}

export interface CartItemKey {
  productId: string;
  variantId: string | null;
  unitId?: string | null;
  modifierOptionIds: string[];
  note?: string;
}

export function buildCartItemKey(input: CartItemKey): string {
  const modifierPart = [...input.modifierOptionIds].sort().join(",");
  const notePart = input.note?.trim().replace(/\s+/g, " ") ?? "";
  return [input.productId, input.variantId ?? "", input.unitId ?? "", modifierPart, notePart].join("|");
}
