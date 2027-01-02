/** สมุดบัญชีกลางของหุ้นส่วน — ชนิดข้อมูล (ไม่มี I/O) */
export type PartnerEntryKind = "investment" | "loan" | "repayment" | "withdrawal";
export type PartnerEntrySource = "money" | "expense" | "startup";
/** ของที่หุ้นส่วนจ่าย ลงฝั่งร้านแบบไหน: รายจ่ายปกติ หรือของชิ้นใหญ่/ตกแต่ง (เงินลงทุนเริ่มต้น) */
export type ShopSide = "expense" | "startup";

export interface Partner {
  id: string;
  name: string;
  userId: string | null;
  note: string | null;
  isActive: boolean;
}

export interface ShareSet {
  id: string;
  /** วันที่ 1 ของเดือนที่เริ่มใช้ (YYYY-MM-DD) */
  effectiveFrom: string;
  createdAt: string;
  items: Array<{ partnerId: string; percent: number }>;
}

export interface PartnerEntry {
  id: string;
  groupId: string;
  partnerId: string;
  kind: PartnerEntryKind;
  source: PartnerEntrySource;
  amount: number;
  date: string;
  description: string;
  transactionId: string | null;
  budgetId: string | null;
  createdShopSide: boolean;
  throughDrawer: boolean;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface PartnerTotals {
  partnerId: string;
  invested: number;
  withdrawn: number;
  lent: number;
  repaid: number;
}

export interface PayerInput {
  partnerId: string;
  amount: number;
  /** true = ให้ร้านคืนเงินทีหลัง (ไม่นับเป็นเงินลงทุน) */
  refund: boolean;
}

export interface LedgerEvent {
  id: string;
  actorId: string | null;
  action: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

/** รายการฝั่งร้านที่ยังไม่ได้ระบุว่าใครจ่าย */
export interface TagCandidate {
  id: string;
  side: ShopSide;
  label: string;
  amount: number;
  date: string | null;
}
