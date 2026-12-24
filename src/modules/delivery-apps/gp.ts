/** กติกาหักค่า GP แอปเดลิเวอรี — ใช้ร่วมกันทั้งหน้าขาย เซิร์ฟเวอร์ และแอป POS (แอปมีสำเนาใน mobile/pos-native/src/domain/delivery-gp.ts) */
export interface DeliveryApp {
  id: string;
  name: string;
  /** ค่า GP ที่ถูกหักจริง (รวมภาษีแล้วถ้ามี) ทศนิยมไม่เกิน 2 ตำแหน่ง */
  gpPercent: number;
}

/** จำนวนแอปสูงสุดต่อสาขา — ปุ่มต้องพอดีจอหน้าขาย */
export const MAX_DELIVERY_APPS = 12;

/** คำขึ้นต้น payments.reference ของบิลที่แอปโอนเงินให้ร้านทีหลัง */
export const DELIVERY_PAYMENT_PREFIX = "DELIVERY:";

/** คิด % เป็นจำนวนเต็มสตางค์ — คูณทศนิยมตรง ๆ เพี้ยนได้ 1 สตางค์ (50.50 × 15% ต้องได้ 7.58 ไม่ใช่ 7.57) */
export function percentOfSatang(satang: number, percent: number): number {
  return Math.round((satang * Math.round(percent * 100)) / 10000);
}

export function percentOfBaht(baht: number, percent: number): number {
  return percentOfSatang(Math.round(baht * 100), percent) / 100;
}

/** คำขึ้นต้น reference ที่ส่งส่วนต่างเศษเงินสดไปกับคำสั่งรับเงิน (trigger apply_delivery_cash_rounding อ่านแล้วล้างทิ้ง) */
export const CASH_ROUNDING_PREFIX = "ROUND:";

/**
 * ไรเดอร์จ่ายสดไม่ตรงเศษสตางค์ (บิล 45.60 ให้มา 46 หรือ 45): ต่างไม่ถึง 1 บาท = รับตามจริง คืนส่วนต่าง (สตางค์)
 * ต่างตั้งแต่ 1 บาทคืน 0 = ใช้กติกาเงินสดปกติ (ขาดรับไม่ได้ เกินเป็นเงินทอน)
 */
export function cashRoundingSatang(receivedSatang: number, totalSatang: number): number {
  const diff = receivedSatang - totalSatang;
  return receivedSatang > 0 && Math.abs(diff) < 100 ? diff : 0;
}

export function cashRoundingBaht(received: number, total: number): number {
  return cashRoundingSatang(Math.round(received * 100), Math.round(total * 100)) / 100;
}

/** สตางค์ → "฿46" หรือ "฿54.40" (ไม่พึ่ง locale ข้อความเว็บกับแอปจึงตรงกันทุกเครื่อง) */
function hintBaht(satang: number): string {
  const [whole, fraction] = (satang / 100).toFixed(2).split(".");
  return `฿${whole.replace(/\B(?=(\d{3})+$)/g, ",")}${fraction === "00" ? "" : `.${fraction}`}`;
}

/**
 * คำเตือนที่ช่องรับเงิน เมื่อบิลไรเดอร์จ่ายสดมีเศษสตางค์: ต้องใส่เงินที่ร้านได้จริงหลังทอน
 * (บิล 45.60 ไรเดอร์ให้ 100 ทอน 54 ถ้วน ต้องใส่ 46 — ใส่ 100 ระบบคิดเงินทอน 54.40 ลิ้นชักจะไม่ตรง)
 * คืน null เมื่อไม่ต้องเตือน: บิลลงตัว, ยอดที่ใส่เข้ากติการับตามจริงแล้ว, หรือเงินทอนลงตัวเป็นบาทถ้วน
 */
export function riderCashHint(receivedSatang: number | null, totalSatang: number): string | null {
  if (totalSatang <= 0 || totalSatang % 100 === 0) return null;
  const change = (receivedSatang ?? 0) - totalSatang;
  if (receivedSatang !== null && cashRoundingSatang(receivedSatang, totalSatang) !== 0) return null;
  if (receivedSatang !== null && change > 0) {
    if (change % 100 === 0) return null;
    const given = change - (change % 100);
    return `ถ้าทอน ${hintBaht(given)} ถ้วน ให้ใส่ ${hintBaht(receivedSatang - given)} ไม่ใช่ ${hintBaht(receivedSatang)} (ใส่ ${hintBaht(receivedSatang)} ระบบจะคิดเงินทอน ${hintBaht(change)})`;
  }
  const net = Math.ceil(totalSatang / 100) * 100;
  const note = (Math.floor(net / 10000) + 1) * 10000;
  return `บิลมีเศษสตางค์ ให้ใส่เงินที่ร้านได้จริงหลังทอน: ไรเดอร์ให้ ${hintBaht(net)} ใส่ ${hintBaht(net)} · ให้ ${hintBaht(note)} แล้วทอน ${hintBaht(note - net)} ถ้วน ใส่ ${hintBaht(net)} ไม่ใช่ ${hintBaht(note)}`;
}

/** ข้อความส่วนลดบนบิล/ใบเสร็จ เช่น "GP Foodman 16%" */
export function deliveryGpNote(app: { name: string; gpPercent: number }): string {
  return `GP ${app.name} ${app.gpPercent}%`;
}

export function parseDeliveryAppInput(input: { name: string; gpPercent: string }):
  | { ok: true; name: string; gpPercent: number }
  | { ok: false; error: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "กรอกชื่อแอปเดลิเวอรี" };
  if (name.length > 40) return { ok: false, error: "ชื่อแอปยาวเกิน 40 ตัวอักษร" };
  const raw = input.gpPercent.trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
    return { ok: false, error: "ค่า GP ต้องมากกว่า 0 และน้อยกว่า 100 ทศนิยมไม่เกิน 2 ตำแหน่ง เช่น 16 หรือ 32.10" };
  }
  return { ok: true, name, gpPercent: Number(raw) };
}
