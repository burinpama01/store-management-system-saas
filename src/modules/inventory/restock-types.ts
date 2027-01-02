/** เตือนวัตถุดิบใกล้หมด สรุปเช้า และของที่สั่งแล้วรอ — ตัวเลขทุกตัวมาจากฐานข้อมูล (ingredient_restock_rows) หน่วยใช้ ไม่มีราคา */

export type BuySource = "supplier" | "nearby";
export const BUY_SOURCE_LABELS: Record<BuySource, string> = { supplier: "สั่งร้านส่ง", nearby: "ซื้อใกล้ร้าน" };

export type BuySide = "bar" | "kitchen";
export const BUY_SIDE_LABELS: Record<BuySide, string> = { bar: "บาร์", kitchen: "ครัว" };

export interface RestockUnits {
  purchaseUnit: string;
  usageUnit: string;
  usagePerPurchase: number;
}

export interface RestockShort {
  orderId: string;
  expectedOn: string;
  /** ขาดกี่วันก่อนของมา */
  days: number;
  /** ซื้อเสริมเท่าไรจึงพอถึงวันของมา + วันสำรอง */
  qty: number;
}

export interface RestockItem extends RestockUnits {
  ingredientId: string;
  name: string;
  source: BuySource;
  supplierName: string | null;
  /** วันรอที่ใช้จริง: ของวัตถุดิบ > ของผู้ขายประจำ > 1 วัน · ซื้อใกล้ร้าน = 0 */
  leadDays: number;
  safetyDays: number;
  minQty: number | null;
  targetQty: number | null;
  lotQty: number;
  backupNearby: boolean;
  backupLotQty: number;
  backupNote: string | null;
  /** ยอดล่าสุดที่รู้ รวมผลนับที่รออนุมัติ · null = ยังไม่เคยนับ */
  level: number | null;
  low: "low" | "out" | null;
  countedAt: string | null;
  /** ใช้ต่อวันจากยอดขาย 30 วัน · null = ไม่มีสูตรหรือขายไม่ถึง 3 วัน */
  dailyUse: number | null;
  suggestedMin: number | null;
  incomingQty: number;
  /** count = ยอดเก่าเกินรอบนับ ต้องนับก่อน · buy = ต้องสั่งหรือซื้อ */
  action: "count" | "buy" | null;
  buyQty: number | null;
  short: RestockShort | null;
}

export interface RestockOrder extends RestockUnits {
  orderId: string;
  ingredientId: string;
  name: string;
  source: BuySource;
  supplierName: string | null;
  qty: number;
  receivedQty: number;
  orderedOn: string;
  expectedOn: string;
  note: string | null;
  overdueDays: number;
}

export interface RestockSettings {
  enabled: boolean;
  /** HH:MM ตามเวลาสาขา · null = ไม่ส่งสรุป */
  summaryTime: string | null;
  defaultSource: BuySource;
}

export interface RestockSheet {
  inventoryEnabled: boolean;
  canConfigure: boolean;
  settings: RestockSettings;
  items: RestockItem[];
  orders: RestockOrder[];
}

/** ค่าที่ตั้งต่อวัตถุดิบ · null = ใช้ค่ากลาง */
export interface RestockItemConfig {
  buySource: BuySource | null;
  leadDays: number | null;
  orderLotQty: number | null;
  restockTargetQty: number | null;
  backupNearby: boolean;
  backupLotQty: number | null;
  backupNote: string | null;
  /** ใครเป็นคนออกไปซื้อ · null = ดูจากสูตรว่าใช้ที่บาร์หรือครัว */
  buySide: BuySide | null;
}

/** แก้วสุดท้าย: เมนูที่เพิ่งขายแล้วของไม่พอทำซ้ำ · others = แบบอื่นของเมนูเดียวกันที่ยังทำได้ */
export interface LastCup {
  name: string;
  variant: string | null;
  options: string[];
  others: Array<{ variant: string | null; options: string[]; cups: number }>;
}

export type NoticeItem = RestockItem & { isNew?: boolean; lastCup?: LastCup | null; menus?: string[] };

export interface StockNotice {
  id: string;
  organizationId: string;
  storeId: string;
  kind: "alert" | "summary";
  summaryDate: string | null;
  attempt: number;
  payload: {
    items: NoticeItem[];
    orders?: RestockOrder[];
    /** ใช้เองเมื่อวาน (สรุปเช้า) · null = ไม่มี */
    ownUse?: { count: number; cost: number } | null;
  };
}
