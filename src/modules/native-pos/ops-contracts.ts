/** หน้า "งานหน้าร้าน" (เช็กลิสต์พนักงาน) ในแอป POS — รอบเดียวกับหน้า /ops บนเว็บ */
export type NativeOpsAnswer = 'pass' | 'fail' | 'na';

export interface NativeOpsTask {
  templateId: string;
  name: string;
  area: string;
  phaseLabel: string;
  /** HH:MM ตามเวลาสาขา · null = ไม่มีกำหนด */
  dueTime: string | null;
  overdue: boolean;
  /** ตัวเองอยู่ในผู้รับผิดชอบ */
  mine: boolean;
  /** ตัวเองต้องส่งก่อนลงเวลาออก */
  beforeClockOut: boolean;
  assignees: string[];
  run: { id: string; submitted: boolean; answered: number; total: number; failed: number; submittedByName: string | null; submittedTime: string | null } | null;
}
export interface NativeOpsArea { area: string; readiness: 'READY' | 'LIMITED' | 'NOT_READY' | 'UNKNOWN'; label: string; reasons: string[] }
export interface NativeOpsToday { enabled: boolean; dateLabel: string; areas: NativeOpsArea[]; tasks: NativeOpsTask[] }

export interface NativeOpsItem {
  id: string;
  label: string;
  description: string | null;
  critical: boolean;
  /** number = ต้องกรอกค่าที่วัดได้ */
  valueType: 'check' | 'number';
  unit: string | null;
  minValue: number | null;
  maxValue: number | null;
  photoRule: 'never' | 'on_fail' | 'always';
  answer: NativeOpsAnswer | null;
  value: number | null;
  note: string | null;
  hasPhoto: boolean;
  /** ลิงก์อายุสั้นของรูปส่วนตัว */
  photoUrl: string | null;
  answeredByName: string | null;
  answeredTime: string | null;
}
export interface NativeOpsRun {
  id: string;
  templateId: string;
  name: string;
  area: string;
  phaseLabel: string;
  dateLabel: string;
  submitted: boolean;
  submittedByName: string | null;
  submittedTime: string | null;
  items: NativeOpsItem[];
}
/** รายการออกไปซื้อ — จำนวนเป็นหน่วยใช้ · ไม่มีราคาทุน เพราะพนักงานทุกคนเห็น */
export interface NativeBuyUnits { purchaseUnit: string; usageUnit: string; usagePerPurchase: number }
export interface NativeBuyItem extends NativeBuyUnits {
  itemId: string;
  name: string;
  side: 'bar' | 'kitchen';
  /** backup = ของที่สั่งไว้มาไม่ทัน ซื้อมาใช้แทน */
  kind: 'main' | 'backup';
  /** เช็กลิสต์ที่รายการนี้ไปอยู่ */
  templateId: string | null;
  qty: number;
  note: string | null;
  waitingDays: number;
  /** บิลที่เคยส่งไม่ผ่าน */
  returned: boolean;
}
export interface NativeBuyBought extends NativeBuyUnits { itemId: string; name: string; side: 'bar' | 'kitchen'; templateId: string | null; qty: number; approved: boolean; boughtByName: string }
export interface NativeBuyList { enabled: boolean; photoOverSatang: number; items: NativeBuyItem[]; bought: NativeBuyBought[] }
export interface NativeBuySubmit {
  requestId: string;
  pay: 'cash' | 'transfer' | 'unpaid';
  handwritten: boolean;
  shop: string;
  imageIds: string[];
  lines: Array<{ itemId: string; qty: number; unit: 'purchase' | 'usage'; amountSatang: number }>;
  confirmedWarnings: string[];
}
/** warnings = ยังไม่บันทึก ให้คนซื้อตรวจก่อนแล้วส่งซ้ำพร้อมยืนยัน */
export interface NativeBuySaved { status: 'pending' | 'posted' | null; warnings: string[] }

/** due = เช็กลิสต์ที่ตัวเองรับผิดชอบวันนี้และยังไม่ส่ง + ชุดของตัวเองที่ยังมีของต้องออกไปซื้อ */
export interface NativeOpsBadge { due: number }
