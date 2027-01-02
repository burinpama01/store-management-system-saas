/**
 * รายการออกไปซื้อในเช็กลิสต์พนักงาน (pure — เทสต์ได้)
 * ฐานข้อมูลเป็นคนตัดสินว่าต้องซื้ออะไรเท่าไร · คนซื้อกรอกจำนวนกับเงินจริง แล้วกลายเป็นบิลซื้อใบเดียว
 * ไม่มีราคาทุนในข้อมูลชุดนี้ เพราะพนักงานทุกคนเห็น
 */
import { NO_PHOTO_LIMIT, type PurchaseBillInput } from "@/modules/purchasing/types";
import { billTotals } from "@/modules/purchasing/validate";
import { toPurchaseUnits } from "./math";
import type { BuySide, RestockUnits } from "./restock-types";
import { isBuySide, isQty, UUID_RE } from "./restock-validate";

interface BuyRow extends RestockUnits {
  itemId: string;
  ingredientId: string;
  name: string;
  side: BuySide;
  /** เช็กลิสต์ที่รายการนี้ไปอยู่ · null = ยังไม่มีชุดเปิดร้านของฝั่งนี้ */
  templateId: string | null;
  /** หน่วยใช้ */
  qty: number;
}
export interface BuyItem extends BuyRow {
  /** backup = ของที่สั่งไว้มาไม่ทัน ซื้อมาใช้แทน */
  kind: "main" | "backup";
  note: string | null;
  /** ค้างมากี่วัน · 0 = ขึ้นวันนี้ */
  waitingDays: number;
  /** บิลที่เคยส่งไม่ผ่าน */
  returned: boolean;
}
export interface BuyBought extends BuyRow {
  approved: boolean;
  boughtBy: string;
  boughtAt: string;
}
export interface BuySheet {
  enabled: boolean;
  items: BuyItem[];
  bought: BuyBought[];
}

export interface BuySettings {
  enabled: boolean;
  /** ของที่ใช้ทั้งสองฝั่งและไม่ได้ตั้งรายตัว */
  sharedSide: BuySide;
  barTemplateId: string | null;
  kitchenTemplateId: string | null;
}
export interface BuySettingsSheet extends BuySettings {
  autoBarTemplateId: string | null;
  autoKitchenTemplateId: string | null;
  opsEnabled: boolean;
  templates: Array<{ id: string; name: string; area: string }>;
}

export type BuyPay = "cash" | "transfer" | "unpaid";
export const BUY_PAY_LABELS: Record<BuyPay, string> = { cash: "เงินสดจากลิ้นชัก", transfer: "โอน", unpaid: "ค้างจ่าย" };
export interface BuyLine {
  itemId: string;
  qty: number;
  /** กรอกเป็นหน่วยซื้อ (ลิตร) หรือหน่วยใช้ (มล.) */
  unit: "purchase" | "usage";
  baht: number;
}
export interface BuySubmit {
  requestId: string;
  pay: BuyPay;
  handwritten: boolean;
  shop: string;
  imageIds: string[];
  lines: BuyLine[];
  confirmedWarnings: string[];
}

export const MAX_BUY_LINES = 30;
export const buyTotal = (lines: Array<Pick<BuyLine, "baht">>) => billTotals(lines.map((line) => ({ lineTotal: line.baht })), 0, 0).total;
/** ซื้อใกล้ร้านเกิน 100 บาทต้องมีรูปทุกครั้ง · บิลเขียนมือใช้กติกาบิลซื้อเดิม */
export const buyPhotoRequired = (total: number) => total > NO_PHOTO_LIMIT;

export function waitingText(item: Pick<BuyItem, "waitingDays">): string | null {
  if (item.waitingDays < 1) return null;
  return item.waitingDays === 1 ? "ค้างจากเมื่อวาน" : `ค้าง ${item.waitingDays} วัน`;
}

/** รายการของเช็กลิสต์แต่ละชุด · ที่ไม่มีชุดของวันนี้รวมไว้ในกลุ่ม null จะได้ไม่หาย */
export function buyGroups<I extends Pick<BuyRow, "templateId">, B extends Pick<BuyRow, "templateId">>(
  sheet: { items: I[]; bought: B[] },
  templateIds: string[],
): Map<string | null, { items: I[]; bought: B[] }> {
  const groups = new Map<string | null, { items: I[]; bought: B[] }>();
  const at = (row: Pick<BuyRow, "templateId">) => {
    const key = row.templateId && templateIds.includes(row.templateId) ? row.templateId : null;
    if (!groups.has(key)) groups.set(key, { items: [], bought: [] });
    return groups.get(key)!;
  };
  for (const item of sheet.items) at(item).items.push(item);
  for (const item of sheet.bought) at(item).bought.push(item);
  return groups;
}

export function validateBuySettings(input: BuySettings): { value: BuySettings } | { error: string } {
  const template = (value: unknown) => value === null || (typeof value === "string" && UUID_RE.test(value));
  if (typeof input.enabled !== "boolean" || !isBuySide(input.sharedSide) || !template(input.barTemplateId) || !template(input.kitchenTemplateId)) {
    return { error: "ข้อมูลที่ส่งไม่ถูกต้อง" };
  }
  return { value: { enabled: input.enabled, sharedSide: input.sharedSide, barTemplateId: input.barTemplateId, kitchenTemplateId: input.kitchenTemplateId } };
}

/**
 * สิ่งที่คนซื้อกรอก + รายการบนเซิร์ฟเวอร์ → บิลซื้อ
 * ชื่อ หน่วย และวัตถุดิบมาจากฐานข้อมูลเสมอ ไม่เชื่อค่าจากเครื่อง
 * settled = มีรายการที่ถูกบันทึกไปแล้ว (กดซ้ำหลังเน็ตหลุด หรือคนอื่นซื้อแล้ว) ให้ฐานข้อมูลตอบว่าเป็นกรณีไหน
 */
export function buildBuyBill(sheet: BuySheet, input: BuySubmit, billDate: string): { bill: PurchaseBillInput; settled: boolean } | { error: string } {
  if (!sheet.enabled) return { error: "สาขานี้ยังไม่ได้เปิดรายการออกไปซื้อ" };
  if (!UUID_RE.test(input.requestId ?? "") || !Array.isArray(input.lines) || !(input.pay in BUY_PAY_LABELS)) return { error: "ข้อมูลที่ส่งไม่ถูกต้อง" };
  if (input.lines.length < 1) return { error: "ติ๊กของที่ซื้อมาอย่างน้อย 1 อย่าง" };
  if (input.lines.length > MAX_BUY_LINES) return { error: `บันทึกครั้งละไม่เกิน ${MAX_BUY_LINES} อย่าง` };
  if (new Set(input.lines.map((line) => line.itemId)).size !== input.lines.length) return { error: "ข้อมูลที่ส่งไม่ถูกต้อง" };
  const open = new Map(sheet.items.map((item): [string, BuyRow] => [item.itemId, item]));
  const bought = new Map(sheet.bought.map((item): [string, BuyRow] => [item.itemId, item]));
  const lines: PurchaseBillInput["lines"] = [];
  let settled = false;
  for (const line of input.lines) {
    const item = open.get(line.itemId) ?? bought.get(line.itemId);
    if (!item) return { error: "มีรายการที่ไม่ต้องซื้อแล้ว โหลดใหม่เพื่อดูล่าสุด" };
    settled ||= !open.has(line.itemId);
    if (!isQty(line.qty) || (line.unit !== "purchase" && line.unit !== "usage")) return { error: `${item.name}: ใส่จำนวนที่ซื้อจริง` };
    if (!isQty(line.baht) || line.baht > 9_999_999) return { error: `${item.name}: ใส่เงินที่จ่ายจริง` };
    const qty = line.unit === "usage" ? toPurchaseUnits(line.qty, item.usagePerPurchase) : Math.round(line.qty * 10_000) / 10_000;
    if (!(qty > 0)) return { error: `${item.name}: จำนวนน้อยเกินไป` };
    const baht = Math.round(line.baht * 100) / 100;
    lines.push({
      ingredientId: item.ingredientId,
      expenseCategoryId: null,
      rawName: item.name,
      qty,
      unitLabel: item.purchaseUnit,
      unitPrice: Math.round((baht / qty) * 10_000) / 10_000,
      lineTotal: baht,
      billQty: qty,
      billUnit: item.purchaseUnit,
      packSize: 1,
    });
  }
  const total = buyTotal(input.lines.map((_, index) => ({ baht: lines[index].lineTotal })));
  const imageIds = Array.isArray(input.imageIds) ? input.imageIds : [];
  if (imageIds.length === 0 && buyPhotoRequired(total)) return { error: `ยอดเกิน ${NO_PHOTO_LIMIT} บาท ถ่ายรูปใบเสร็จก่อน` };
  return {
    settled,
    bill: {
      supplierId: null,
      supplierName: typeof input.shop === "string" ? input.shop : null,
      billNo: null,
      billDate,
      evidenceKind: input.handwritten === true ? "handwritten" : "receipt",
      discount: 0,
      vatAmount: 0,
      total,
      paymentStatus: input.pay === "unpaid" ? "unpaid" : "paid",
      paymentMethod: input.pay === "unpaid" ? null : input.pay,
      dueDate: null,
      note: "รายการออกไปซื้อ",
      source: "manual",
      imageIds,
      lines,
    },
  };
}
