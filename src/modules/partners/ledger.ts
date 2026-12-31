/**
 * สมุดบัญชีกลางของหุ้นส่วน — ฟังก์ชันล้วน ไม่มี I/O (ฐานข้อมูลตรวจกติกาเดียวกันซ้ำใน 20270107120000)
 * คิดเงินเป็นสตางค์ (จำนวนเต็ม) กันทศนิยมเพี้ยน
 */
import type { Partner, PartnerEntryKind, PartnerTotals, PayerInput, ShareSet } from "./types";

export const MAX_PARTNERS = 20;
export const MAX_AMOUNT = 1_000_000_000;

export const ENTRY_KIND_LABELS: Record<PartnerEntryKind, string> = {
  investment: "ลงทุน",
  loan: "ให้ร้านยืม",
  repayment: "ร้านจ่ายคืน",
  withdrawal: "ถอน",
};

/** เลขสองตำแหน่งพอดี → หน่วยย่อย (สตางค์ หรือ 0.01%) · ไม่ใช่ = null */
export function toHundredths(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const units = Math.round(value * 100);
  return Math.abs(value * 100 - units) < 1e-6 * Math.max(1, Math.abs(value)) ? units : null;
}

export function validAmount(value: unknown): value is number {
  const units = toHundredths(value);
  return units !== null && units > 0 && (value as number) <= MAX_AMOUNT;
}

/** null = ใช้ได้ */
export function checkShares(items: Array<{ partnerId: string; percent: number }>): string | null {
  if (items.length === 0) return "ใส่เปอร์เซ็นต์อย่างน้อยหนึ่งคน";
  if (items.length > MAX_PARTNERS) return `ใส่ได้ไม่เกิน ${MAX_PARTNERS} คน`;
  if (new Set(items.map((i) => i.partnerId)).size !== items.length) return "มีชื่อหุ้นส่วนซ้ำ";
  let sum = 0;
  for (const item of items) {
    const units = toHundredths(item.percent);
    if (units === null || units <= 0) return "เปอร์เซ็นต์ต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง";
    sum += units;
  }
  if (sum !== 10_000) return `รวมกันต้องได้ 100% พอดี ตอนนี้ได้ ${sum / 100}%`;
  return null;
}

/** บิลเดียวหลายคนจ่าย: ทุกคนรวมส่วนที่ร้านจ่ายเองต้องเท่ายอดบิล · null = ใช้ได้ */
export function checkSplit(total: number, shopAmount: number, payers: PayerInput[]): string | null {
  const totalUnits = toHundredths(total);
  const shopUnits = toHundredths(shopAmount);
  if (totalUnits === null || !validAmount(total)) return "ยอดเงินไม่ถูกต้อง";
  if (shopUnits === null || shopUnits < 0) return "ส่วนที่ร้านจ่ายเองไม่ถูกต้อง";
  if (payers.length === 0) return "เลือกหุ้นส่วนที่จ่ายอย่างน้อยหนึ่งคน";
  if (payers.length > MAX_PARTNERS) return `ใส่ได้ไม่เกิน ${MAX_PARTNERS} คน`;
  if (new Set(payers.map((p) => p.partnerId)).size !== payers.length) return "มีชื่อหุ้นส่วนซ้ำ";
  let sum = shopUnits;
  for (const payer of payers) {
    if (!validAmount(payer.amount)) return "ยอดของแต่ละคนต้องมากกว่า 0";
    sum += toHundredths(payer.amount)!;
  }
  const diff = totalUnits - sum;
  if (diff === 0) return null;
  const text = (Math.abs(diff) / 100).toLocaleString("th-TH", { minimumFractionDigits: 2 });
  return diff > 0 ? `ยังขาดอีก ${text} บาท จึงจะเท่ายอดบิล` : `เกินยอดบิลไป ${text} บาท`;
}

/** ชุดเปอร์เซ็นต์ที่ใช้ในเดือนนั้น (YYYY-MM) — ชุดล่าสุดที่เริ่มไม่เกินเดือนนั้น · ก่อนชุดแรก = null */
export function shareSetForMonth(sets: ShareSet[], month: string): ShareSet | null {
  let found: ShareSet | null = null;
  for (const set of sets) {
    if (set.effectiveFrom.slice(0, 7) > month) continue;
    if (!found || set.effectiveFrom > found.effectiveFrom) found = set;
  }
  return found;
}

export function addMonths(month: string, count: number): string {
  const [year, m] = month.split("-").map(Number);
  const index = year * 12 + (m - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const FIX_WINDOW_MS = 24 * 60 * 60 * 1000;
const FIRST_SET_BACK_MONTHS = 120;

/** เดือนที่เลือกเริ่มใช้เปอร์เซ็นต์ได้: ชุดแรกย้อนได้ · ชุดต่อไปตั้งแต่เดือนนี้ · ชุดล่าสุดที่เพิ่งกรอกแก้ได้ใน 24 ชั่วโมง */
export function shareMonthOptions(sets: ShareSet[], thisMonth: string, now: number): string[] {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => addMonths(thisMonth, from + i));
  if (sets.length === 0) return range(-FIRST_SET_BACK_MONTHS, 12);
  const latest = shareSetForMonth(sets, "9999-12")!;
  const month = latest.effectiveFrom.slice(0, 7);
  const fixable = month < thisMonth && now - Date.parse(latest.createdAt) < FIX_WINDOW_MS;
  return [...(fixable ? [month] : []), ...range(0, 12)];
}

export interface PartnerSummary {
  partner: Partner;
  invested: number;
  withdrawn: number;
  /** ลงทุน − ถอน */
  net: number;
  /** ร้านยังค้างคืน (ติดลบ = คืนเกิน เช่น ยกเลิกบิลหลังจ่ายคืนแล้ว) */
  owed: number;
  /** % ของเงินลงทุนจริงทั้งหมด (สองตำแหน่ง) · ยังไม่มีเงินลงทุนเลย = null */
  realPercent: number | null;
  /** % ที่ตกลงกันของเดือนที่ดู · ไม่อยู่ในชุด = null */
  agreedPercent: number | null;
}

/** ยอดต่อคน + เทียบ % เงินจริงกับ % ที่ตกลง (สมุดไม่เปลี่ยน % ที่ตกลงเอง) */
export function summarizePartners(partners: Partner[], totals: PartnerTotals[], shares: ShareSet | null): PartnerSummary[] {
  const units = (value: number) => Math.round(value * 100);
  const byId = new Map(totals.map((t) => [t.partnerId, t]));
  const percentBy = new Map((shares?.items ?? []).map((i) => [i.partnerId, i.percent]));
  const allInvested = totals.reduce((sum, t) => sum + units(t.invested), 0);
  const real = splitPercent(partners.map((p) => units(byId.get(p.id)?.invested ?? 0)), allInvested);
  return partners.map((partner, index) => {
    const t = byId.get(partner.id) ?? { invested: 0, withdrawn: 0, lent: 0, repaid: 0 };
    return {
      partner,
      invested: t.invested,
      withdrawn: t.withdrawn,
      net: (units(t.invested) - units(t.withdrawn)) / 100,
      owed: (units(t.lent) - units(t.repaid)) / 100,
      realPercent: allInvested > 0 ? real[index] : null,
      agreedPercent: percentBy.get(partner.id) ?? null,
    };
  });
}

/** ปัดสองตำแหน่งแบบเศษมากสุดได้ก่อน ให้รวมได้ 100 พอดี */
function splitPercent(parts: number[], total: number): number[] {
  if (total <= 0) return parts.map(() => 0);
  const exact = parts.map((part) => (part * 10_000) / total);
  const floors = exact.map(Math.floor);
  let left = Math.round(exact.reduce((a, b) => a + b, 0)) - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    floors[index] += 1;
    left -= 1;
  }
  return floors.map((value) => value / 100);
}

const ERRORS: Array<[string, string]> = [
  ["partner_forbidden", "เฉพาะเจ้าของร้านเท่านั้นที่บันทึกหรือแก้สมุดหุ้นส่วนได้"],
  ["partner_name_taken", "มีหุ้นส่วนชื่อนี้แล้ว"],
  ["partner_user_taken", "บัญชีนี้ผูกกับหุ้นส่วนคนอื่นแล้ว"],
  ["partner_user_not_member", "บัญชีนี้ไม่ได้อยู่ในร้าน"],
  ["partner_has_share", "คนนี้ยังมีเปอร์เซ็นต์อยู่ ตั้งเปอร์เซ็นต์ใหม่ก่อนแล้วค่อยปิด"],
  ["partner_not_found", "ไม่พบหุ้นส่วนคนนี้ หรือปิดใช้งานอยู่"],
  ["partner_shares_not_100", "เปอร์เซ็นต์รวมกันต้องได้ 100% พอดี"],
  ["partner_shares_past", "เปลี่ยนเปอร์เซ็นต์ของเดือนที่ผ่านมาแล้วไม่ได้ เลือกเดือนนี้หรือเดือนถัดไป"],
  ["partner_shares_invalid", "เปอร์เซ็นต์ไม่ถูกต้อง"],
  ["partner_payers_invalid", "ยอดของแต่ละคนไม่ถูกต้อง"],
  ["partner_split_mismatch", "ยอดที่แต่ละคนจ่ายรวมกันไม่เท่ายอดบิล"],
  ["partner_repay_too_much", "จ่ายคืนมากกว่าที่ร้านค้างอยู่"],
  ["partner_loan_repaid", "ร้านจ่ายคืนรายการนี้ไปแล้ว ยกเลิกรายการจ่ายคืนก่อน"],
  ["partner_drawer_closed", "ยังไม่ได้เปิดรอบเงินสด เปิดรอบก่อน หรือเลือกว่าไม่ผ่านลิ้นชัก"],
  ["partner_drawer_insufficient", "เงินสดในลิ้นชักไม่พอ"],
  ["partner_drawer_today_only", "เงินผ่านลิ้นชักบันทึกได้เฉพาะวันนี้ ถ้าเป็นวันก่อนให้เลือกว่าไม่ผ่านลิ้นชัก"],
  ["partner_category_invalid", "ไม่พบหมวดรายจ่ายนี้"],
  ["partner_target_not_found", "ไม่พบรายการนี้ อาจถูกลบไปแล้ว"],
  ["partner_target_cash", "รายการนี้จ่ายด้วยเงินสดในลิ้นชัก จึงเป็นเงินของร้านแล้ว"],
  ["partner_target_tagged", "รายการนี้ระบุคนจ่ายไว้แล้ว"],
  ["partner_reason_required", "ใส่เหตุผลที่ยกเลิก"],
  ["partner_entry_not_found", "ไม่พบรายการนี้ หรือยกเลิกไปแล้ว"],
  ["partner_shop_side_not_ours", "รายจ่ายนี้มีอยู่ก่อนแล้ว ลบได้ที่หน้าบัญชี"],
  ["partner_request_conflict", "รายการนี้บันทึกไปแล้วด้วยข้อมูลอื่น โหลดหน้าใหม่แล้วตรวจก่อน"],
  ["partner_linked_transaction", "รายการนี้ผูกกับสมุดหุ้นส่วน ให้เจ้าของร้านยกเลิกที่หน้าหุ้นส่วนก่อน"],
  ["partner_invalid", "ข้อมูลไม่ถูกต้อง ตรวจยอดเงิน วันที่ และคำอธิบาย"],
];

/** รหัสจากฐานข้อมูล → ภาษาไทย (ไม่ส่งข้อความ SQL ดิบขึ้นจอ) */
export function partnerErrorMessage(raw: string | null | undefined): string {
  return ERRORS.find(([code]) => (raw ?? "").includes(code))?.[1] ?? "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง";
}

export function isPartnerLinkedError(raw: string | null | undefined): boolean {
  return (raw ?? "").includes("partner_linked_transaction");
}
