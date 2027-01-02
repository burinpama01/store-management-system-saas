import type { Role } from "@/modules/tenants/types";

export type NotificationChannel = "line" | "telegram" | "push";

export type NotificationType =
  | "payment"
  | "new_table"
  | "new_pos_order"
  | "new_qr_order"
  | "new_buffet_order"
  | "new_delivery_order"
  | "kitchen_order"
  | "buffet_expiring"
  | "stock_alert"
  | "order_cancelled"
  | "attendance_clock_in"
  | "attendance_clock_out"
  | "approval"
  | "service_request"
  | "test"
  | "activation_nudge"
  | "subscription_expiring"
  | "daily_summary"
  | "ops_checklist"
  | "new_online_order"
  | "salary_advance_request"
  | "pass_purchase"
  | "ad_order"
  | "cod_collected"
  | "ingredient_stock";

export interface NotificationPayload {
  type: NotificationType;
  channel?: NotificationChannel;
  destination?: "owner" | "group" | "all";
  title?: string;
  message: string;
  organizationId?: string;
  storeId?: string;
  metadata?: Record<string, string | number | boolean | null>;
  /** ส่งซ้ำหลังส่งไม่สำเร็จ: ไม่เก็บลงศูนย์แจ้งเตือนอีกแถว */
  isRetry?: boolean;
}

// หมายเหตุ: "kitchen_order" ยังอยู่ใน union/DB enum เพื่อความเข้ากันได้ แต่ถูกตัดออกจาก
// รายการนี้ (ซ้ำซ้อนกับ "ออร์เดอร์ POS/QR ใหม่") จึงไม่แสดงใน Notification Matrix และไม่ถูกยิง
export const NOTIFICATION_TYPES: NotificationType[] = [
  "payment",
  "new_table",
  "new_pos_order",
  "new_qr_order",
  "new_buffet_order",
  "new_delivery_order",
  "buffet_expiring",
  "stock_alert",
  "order_cancelled",
  "attendance_clock_in",
  "attendance_clock_out",
  "approval",
  "service_request",
  "test",
  "activation_nudge",
  "subscription_expiring",
  "daily_summary",
  "ops_checklist",
  "new_online_order",
  "salary_advance_request",
  "pass_purchase",
  "ad_order",
  "cod_collected",
  "ingredient_stock",
];

export const NOTIFICATION_CHANNELS: NotificationChannel[] = ["line", "telegram", "push"];

/**
 * ประเภทแจ้งเตือนเชิงปฏิบัติการหน้าร้าน (ออเดอร์เข้า/ยกเลิก/เรียกพนักงาน) ที่ push
 * ต้องถึงมือทุก role ของสาขา รวมแคชเชียร์/สตาฟ — ประเภทอื่น (ยอดขาย, สรุปยอด,
 * ลงเวลา, สต็อก, billing) ส่งเฉพาะผู้บริหารร้าน เพื่อไม่ให้ข้อมูลธุรกิจรั่วไปมือถือพนักงาน
 */
export const STAFF_PUSH_NOTIFICATION_TYPES: ReadonlySet<NotificationType> = new Set([
  "new_pos_order",
  "new_qr_order",
  "new_buffet_order",
  "new_delivery_order",
  "new_online_order",
  "order_cancelled",
  "buffet_expiring",
  "service_request",
  "test",
]);

/** วัตถุดิบใกล้หมดและสรุปของที่ต้องซื้อ ถึงเจ้าของกับแอดมินเท่านั้น (เจ้าของสั่ง 2027-01-02) — เพิ่ม role ที่นี่ที่เดียว */
export const INGREDIENT_STOCK_PUSH_ROLES: readonly Role[] = ["super_admin", "owner", "admin"];

/** LINE/Telegram เป็นกลุ่มที่คนอื่นในร้านอาจอ่านได้ ชนิดเหล่านี้จึงส่งเฉพาะ push จนกว่าร้านจะเปิดช่องทางเอง */
const PUSH_ONLY_BY_DEFAULT: ReadonlySet<NotificationType> = new Set(["ingredient_stock"]);

export function isChannelOnByDefault(type: NotificationType, channel: NotificationChannel): boolean {
  return channel === "push" || !PUSH_ONLY_BY_DEFAULT.has(type);
}

const MANAGEMENT_PUSH_ROLES: readonly Role[] = ["super_admin", "owner", "admin", "manager"];

export function isPushRecipientRole(type: NotificationType, role: Role): boolean {
  if (STAFF_PUSH_NOTIFICATION_TYPES.has(type)) return true;
  if (type === "ingredient_stock") return INGREDIENT_STOCK_PUSH_ROLES.includes(role);
  return MANAGEMENT_PUSH_ROLES.includes(role);
}
