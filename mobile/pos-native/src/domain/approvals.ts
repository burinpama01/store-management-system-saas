import type { NativeApprovalItem } from '../../../../src/modules/native-pos/parity-contracts';

/** ถามจำนวนคำขอค้างสำหรับจุดแดง ทุก 60 วิ ขณะแอปเปิดอยู่ (เซิร์ฟเวอร์แคชตัวเลข 60 วิเท่ากัน) */
export const APPROVALS_POLL_MS = 60_000;
export const MAX_LEAVE_DAYS = 31;
const MAX_BACK_DAYS = 31;
const MAX_AHEAD_DAYS = 365;
/** ขนาดรูปแนบหลังแปลงเป็น base64 — เท่ากับเพดานของเซิร์ฟเวอร์ */
export const MAX_LEAVE_IMAGE_BASE64 = 4_000_000;

export type LeaveType = 'sick' | 'personal' | 'vacation';
export const LEAVE_TYPES: Array<{ id: LeaveType; label: string }> = [
  { id: 'sick', label: 'ลาป่วย' },
  { id: 'personal', label: 'ลากิจ' },
  { id: 'vacation', label: 'ลาพักร้อน' },
];
export const KIND_LABEL: Record<NativeApprovalItem['kind'], string> = { backdate: 'ลงเวลาย้อนหลัง', advance: 'เบิกเงิน', leave: 'ลา' };
export const STATE_LABEL: Record<NativeApprovalItem['state'], string> = { pending: 'รออนุมัติ', approved: 'อนุมัติแล้ว', rejected: 'ปฏิเสธ', cancelled: 'ยกเลิก' };

const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);
const addDays = (date: string, days: number) => new Date(utc(date) + days * 86_400_000).toISOString().slice(0, 10);

/** จำนวนวันรวมวันแรกและวันสุดท้าย */
export const leaveDays = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / 86_400_000) + 1;

/** "2026-12" → "ธ.ค. 2569" */
export function monthTh(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS_TH[m - 1]} ${y + 543}`;
}
export function shiftMonth(month: string, step: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7);
}
/** วันที่ขอลาได้: ย้อนหลังไม่เกิน 31 วัน ล่วงหน้าไม่เกิน 1 ปี (เซิร์ฟเวอร์ตรวจซ้ำ) */
export const canPickLeaveDate = (date: string, today: string): boolean => date >= addDays(today, -MAX_BACK_DAYS) && date <= addDays(today, MAX_AHEAD_DAYS);
/** เดือนที่เลื่อนไปดูได้ ต้องมีอย่างน้อย 1 วันที่เลือกได้ */
export const canShowMonth = (month: string, today: string): boolean => month >= addDays(today, -MAX_BACK_DAYS).slice(0, 7) && month <= addDays(today, MAX_AHEAD_DAYS).slice(0, 7);

export interface LeaveRange { from: string; to: string; /** แตะครั้งแรกแล้ว รอแตะวันสุดท้าย */ open: boolean }
/** แตะครั้งแรก = วันเดียว · แตะวันหลังจากนั้น = วันสุดท้าย · แตะก่อนวันแรก/เกิน 31 วัน/เลือกครบแล้ว = เริ่มใหม่ */
export function pickLeaveDate(range: LeaveRange, date: string): LeaveRange {
  if (range.open && date >= range.from && leaveDays(range.from, date) <= MAX_LEAVE_DAYS) return { from: range.from, to: date, open: false };
  return { from: date, to: date, open: true };
}

/** ขอลาทับวันนี้ทั้งที่กะยังเปิดอยู่ — เตือนให้ออกงานก่อนกลับ ไม่ห้ามส่ง (ข้อความเดียวกับ /my-leave บนเว็บ) */
export function workingTodayWarning(range: Pick<LeaveRange, 'from' | 'to'>, today: string, workingSince: string | null | undefined): string | null {
  if (!workingSince || range.from > today || range.to < today) return null;
  return `วันนี้คุณเข้างานแล้ว ${workingSince} น. และยังไม่ได้ออกงาน — ถ้าป่วยกลางวันส่งคำขอได้ แต่กดออกงานก่อนกลับ เวลาที่ทำไปแล้วจึงจะถูกนับ ถ้าตั้งใจลาวันอื่น ให้เปลี่ยนวันที่`;
}

/** ข้อความบนจุดแดง (null = ไม่แสดง) */
export const badgeText = (count: number): string | null => (count > 0 ? (count > 99 ? '99+' : String(count)) : null);

export const baht = (satang: number) => `฿${(satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** ถามย้ำก่อนยืนยันเฉพาะเบิกเงิน (จ่ายเงินจริง) — เรื่องอื่นกดยืนยันครั้งเดียวเหมือนเว็บ */
export function approveConfirmText(item: Pick<NativeApprovalItem, 'kind' | 'amountSatang' | 'payMethod' | 'employeeName'>): string | null {
  if (item.kind !== 'advance' || item.amountSatang === undefined) return null;
  return `จ่าย ${baht(item.amountSatang)} ให้ ${item.employeeName} เป็น${item.payMethod === 'transfer' ? 'เงินโอน' : 'เงินสดจากลิ้นชัก'} และหักจากค่าแรงรอบนี้`;
}
/** สิ่งที่จะเกิดเมื่อกดยืนยัน */
export function approveEffectText(item: Pick<NativeApprovalItem, 'kind' | 'payMethod' | 'overlap'>): string {
  if (item.kind === 'advance') return `กดยืนยันแล้วระบบบันทึกว่าจ่ายเงิน${item.payMethod === 'transfer' ? '' : ' ตัดเงินสดในลิ้นชัก'} และหักจากค่าแรงรอบนี้`;
  if (item.kind === 'backdate') return 'กดยืนยันแล้วระบบบันทึกเวลาให้ และคิดค่าแรงตามเวลานี้';
  return `กดยืนยันแล้วระบบลงวันลาให้ทุกวันในช่วงนี้ ไม่นับเป็นขาดงาน${item.overlap ? ` · ${item.overlap}` : ''}`;
}
