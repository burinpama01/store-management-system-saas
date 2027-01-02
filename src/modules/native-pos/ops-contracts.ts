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
  name: string;
  area: string;
  phaseLabel: string;
  dateLabel: string;
  submitted: boolean;
  submittedByName: string | null;
  submittedTime: string | null;
  items: NativeOpsItem[];
}
/** due = เช็กลิสต์ที่ตัวเองรับผิดชอบวันนี้และยังไม่ส่ง */
export interface NativeOpsBadge { due: number }
