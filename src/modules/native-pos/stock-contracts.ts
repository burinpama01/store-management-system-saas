/** หน้า "สต็อกวัตถุดิบ" ในแอป POS — ไม่มีราคาหรือต้นทุนในข้อมูลที่ส่งออก */
export type NativeCountFrequency = 'daily' | 'weekly' | 'monthly';
export type NativeCountSide = 'bar' | 'kitchen' | 'all';
/** open = ยังนับไม่ครบฝั่ง · matched = ตรงกับระบบ · superseded = มียอดใหม่กว่าแล้ว */
export type NativeCountStatus = 'open' | 'pending' | 'matched' | 'approved' | 'rejected' | 'superseded';

export interface NativeStockUnits {
  purchaseUnit: string;
  usageUnit: string;
  /** 1 หน่วยซื้อ = กี่หน่วยใช้ — ยอดทุกช่องเป็นหน่วยใช้ */
  usagePerPurchase: number;
}
/** เหตุที่ยอดขาด: ใช้เอง · หกหรือเสีย · ยังไม่ได้ลงบิล · ไม่ทราบ */
export type NativeCountReason = 'own_use' | 'waste' | 'bill' | 'unknown';
export interface NativeCountEntry { side: NativeCountSide; qty: number; note: string | null; /** เซิร์ฟเวอร์รุ่นเก่าไม่มี */ reason?: NativeCountReason | null; countedByName: string; countedAt: string; mine: boolean }
export interface NativeStockItem extends NativeStockUnits {
  ingredientId: string;
  name: string;
  category: string | null;
  /** หมวดที่คนตั้งไว้ */
  frequency: NativeCountFrequency | null;
  /** ใกล้หมดหรือหมดเร็วแล้วขึ้นรายวันเอง (มีผลกับรายอาทิตย์/รายเดือน) */
  autoDaily: boolean;
  /** รอบที่ต้องนับจริงตอนนี้ */
  round: NativeCountFrequency | null;
  /** เหตุที่ round ต่างจากหมวด: หมด · ถึงขั้นต่ำ · เหลือใช้ไม่ถึง 3 วัน · นับค้างอยู่ในรอบเดิม (null = อยู่หมวดที่ตั้งไว้) */
  moved: 'out' | 'low' | 'fast' | 'started' | null;
  /** เหลือใช้อีกกี่วันโดยประมาณ จากยอดขาย x สูตร และผลนับ null = ยังไม่รู้อัตราใช้ */
  daysLeft: number | null;
  /** ยอดขั้นต่ำ (ingredients.reorder_point) null = ไม่ได้ตั้ง */
  minQty: number | null;
  /** ยอดคลังที่อนุมัติแล้ว null = ยังไม่เคยตั้งยอด */
  onHand: number | null;
  /** ยอดล่าสุดที่รู้ รวมผลนับที่รออนุมัติ */
  level: number | null;
  low: 'low' | 'out' | null;
  sides: NativeCountSide[];
  /** ฝั่งที่ยังไม่นับในรอบนี้ */
  dueSides: NativeCountSide[];
  status: NativeCountStatus | null;
  entries: NativeCountEntry[];
}
export interface NativePendingCount extends NativeStockUnits {
  countId: string;
  ingredientId: string;
  name: string;
  frequency: NativeCountFrequency;
  periodStart: string;
  countedQty: number;
  /** ยอดระบบตอนนับครบ null = ยังไม่เคยตั้งยอด (อนุมัติแล้วเป็นยอดเริ่มต้น) */
  systemQty: number | null;
  /** ผลนับของตัวเอง อนุมัติเองไม่ได้ (เจ้าของได้) */
  isOwn: boolean;
  entries: NativeCountEntry[];
}
export interface NativeStock {
  /** สาขาเปิดคลังแล้ว — ปิดอยู่ ผู้จัดการจัดหมวดล่วงหน้าได้ แต่ยังนับไม่ได้ */
  enabled: boolean;
  canManage: boolean;
  items: NativeStockItem[];
  pending: NativePendingCount[];
}
/** due = รายวันที่ยังไม่นับ รวมของที่ขึ้นรายวันเอง · low = ใกล้หมด/หมด (lowNames ไม่เกิน 3 ชื่อแรก) · pending = ผลนับรอผู้จัดการอนุมัติ */
export interface NativeStockBadge { due: number; low: number; lowNames: string[]; pending: number }

/** ของใช้เอง: พนักงานหรือเจ้าของกินเองใช้เอง ไม่มีราคาในข้อมูลที่ส่งออก */
export interface NativeOwnUsePerson { userId: string; name: string; kind: 'owner' | 'staff'; me: boolean }
export interface NativeOwnUseEntry {
  id: string; kind: 'menu' | 'ingredient'; name: string; options: string[]; quantity: number; unit: string;
  /** ใช้แก้วส่วนตัว ไม่ตัดแก้ว ฝา หลอด */
  ownCup: boolean; consumerName: string; createdAt: string; canCancel: boolean;
}
export interface NativeOwnUse { enabled: boolean; people: NativeOwnUsePerson[]; entries: NativeOwnUseEntry[] }
export type NativeOwnUseItem = { productId: string; variantId: string | null; optionIds: string[]; quantity: number } | { ingredientId: string; quantity: number };
/** noRecipe = ชื่อเมนูที่ยังไม่มีสูตร จดไว้แล้วแต่ไม่ได้ตัดวัตถุดิบ */
export interface NativeOwnUseSaved { repeated: boolean; noRecipe: string[] }

/** แท็บ "ต้องสั่ง" ของผู้จัดการขึ้นไป — ชุดเดียวกับหน้าต้องสั่งบนเว็บ · จำนวนเป็นหน่วยใช้ ไม่มีราคา */
export interface NativeRestockUnits { purchaseUnit: string; usageUnit: string; usagePerPurchase: number }
export interface NativeRestockItem extends NativeRestockUnits {
  ingredientId: string;
  name: string;
  source: 'supplier' | 'nearby';
  supplierName: string | null;
  leadDays: number;
  level: number;
  out: boolean;
  minQty: number | null;
  incomingQty: number;
  buyQty: number;
  /** yyyy-mm-dd ที่ของน่าจะถึงถ้าสั่งวันนี้ */
  expectedOn: string;
}
export interface NativeRestockShort extends NativeRestockUnits { ingredientId: string; name: string; expectedOn: string; days: number; qty: number; backup: boolean; note: string | null }
export interface NativeRestockOrder extends NativeRestockUnits {
  orderId: string;
  name: string;
  from: string;
  qty: number;
  receivedQty: number;
  expectedOn: string;
  overdueDays: number;
  note: string | null;
}
export interface NativeRestock { canEdit: boolean; today: string; buy: NativeRestockItem[]; short: NativeRestockShort[]; count: string[]; orders: NativeRestockOrder[] }
