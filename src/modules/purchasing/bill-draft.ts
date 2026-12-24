/** สถานะบรรทัดในฟอร์มบิล (pure) — ใช้ร่วมกันทั้งหน้าพนักงานและหน้าผู้จัดการ · แผน v6 */
import { matchLine, normalizeItemName, normalizeUnit, rememberedPack, type BillMemory } from "./bill-match";
import type { ScannedBillDraft } from "./bill-scan";
import type { EvidenceKind, PurchaseLineInput } from "./types";

export interface BillLineDraft {
  key: string;
  target: string; // "i:<ingredientId>" | "c:<categoryId>" | ""
  rawName: string;
  /** จำนวนตามหน่วยบนบิล */
  qty: string;
  unitPrice: string;
  lineTotal: string;
  billUnit: string;
  /** 1 หน่วยบนบิล = กี่หน่วยซื้อ · ว่าง = ยังไม่รู้ คนต้องกรอก */
  packSize: string;
  /** AI อ่านแล้วตัวเลขไม่ตรง/ไม่ครบ หรือซ้ำกับรูปก่อนหน้า */
  issue?: boolean;
  /** ระบบเสนอให้ แต่ยังไม่เคยยืนยันกับผู้ขายรายนี้ */
  needsConfirm?: boolean;
}

export interface FormIngredient {
  id: string;
  name: string;
  purchaseUnit: string;
  usageUnit: string;
  usagePerPurchase: number;
}

const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;

export const emptyBillLine = (): BillLineDraft => ({
  key: `l-${Math.random().toString(36).slice(2)}`,
  target: "",
  rawName: "",
  qty: "",
  unitPrice: "",
  lineTotal: "",
  billUnit: "",
  packSize: "1",
});

export const isBlankLine = (l: BillLineDraft) => !l.target && !l.rawName.trim() && !l.lineTotal.trim();
export const lineIngredientId = (l: BillLineDraft) => (l.target.startsWith("i:") ? l.target.slice(2) : null);

/** หน่วยบนบิลต่างจากหน่วยซื้อ และยังไม่เคยจำ → เว้นว่างให้คนใส่ (ห้ามเดาว่า 1) */
function packFor(memory: BillMemory, supplierName: string | null, rawName: string, ingredient: FormIngredient, billUnit: string | null) {
  const known = rememberedPack(memory, supplierName, rawName, ingredient.id, billUnit);
  if (known) return { packSize: String(known.packSize), billUnit: billUnit ?? known.billUnit ?? "" };
  const same = !billUnit || normalizeUnit(billUnit) === normalizeUnit(ingredient.purchaseUnit);
  return { packSize: same ? "1" : "", billUnit: billUnit ?? "" };
}

export function linesFromScan(draft: ScannedBillDraft, ingredients: Map<string, FormIngredient>, memory: BillMemory): BillLineDraft[] {
  return draft.lines.map((l) => {
    const ingredient = l.match.kind === "ingredient" ? ingredients.get(l.match.id) : undefined;
    return {
      ...emptyBillLine(),
      target: ingredient ? `i:${ingredient.id}` : l.match.kind === "category" ? `c:${l.match.id}` : "",
      rawName: l.rawName,
      qty: l.qty === null ? "" : String(l.qty),
      unitPrice: l.unitPrice === null ? "" : String(l.unitPrice),
      lineTotal: l.lineTotal === null ? "" : String(l.lineTotal),
      ...(ingredient ? packFor(memory, draft.supplierLabel, l.rawName, ingredient, l.unit) : { packSize: "1", billUnit: l.unit ?? "" }),
      issue: l.issue,
      needsConfirm: l.match.kind !== "none" && l.match.via !== "history",
    };
  });
}

const sameLine = (a: BillLineDraft, b: BillLineDraft) =>
  normalizeItemName(a.rawName) === normalizeItemName(b.rawName) && num(a.qty) === num(b.qty) && num(a.lineTotal) === num(b.lineTotal);

/** บิลหลายใบ/หลายหน้า: ต่อท้ายของเดิม · บรรทัดที่ซ้ำกับรูปก่อนหน้าไฮไลต์ให้คนตัดสิน (ไม่ลบเอง) */
export function mergeScannedLines(current: BillLineDraft[], scanned: BillLineDraft[]): BillLineDraft[] {
  const kept = current.filter((l) => !isBlankLine(l));
  if (kept.length === 0) return scanned.length > 0 ? scanned : [emptyBillLine()];
  return [...kept, ...scanned.map((l) => (kept.some((k) => sameLine(k, l)) ? { ...l, issue: true } : l))];
}
export const countRepeatedLines = (current: BillLineDraft[], scanned: BillLineDraft[]) =>
  scanned.filter((l) => current.some((k) => !isBlankLine(k) && sameLine(k, l))).length;

/** พิมพ์ชื่อเองแล้วยังไม่ได้เลือกวัตถุดิบ → เติมจากความจำ */
export function suggestLine(
  line: BillLineDraft,
  supplierName: string | null,
  ingredients: Map<string, FormIngredient>,
  categoryIds: Set<string>,
  memory: BillMemory,
): BillLineDraft {
  if (line.target || !line.rawName.trim()) return line;
  const match = matchLine(line.rawName, supplierName, memory, [...ingredients.values()], new Set(ingredients.keys()), categoryIds);
  if (match.kind === "none") return line;
  const needsConfirm = match.via !== "history";
  if (match.kind === "category") return { ...line, target: `c:${match.id}`, needsConfirm };
  const ingredient = ingredients.get(match.id);
  if (!ingredient) return line;
  return { ...line, target: `i:${match.id}`, needsConfirm, ...packFor(memory, supplierName, line.rawName, ingredient, line.billUnit.trim() || null) };
}

/** คนเลือกวัตถุดิบ/หมวดเอง = ยืนยันแล้ว */
export function chooseTarget(
  line: BillLineDraft,
  target: string,
  supplierName: string | null,
  ingredients: Map<string, FormIngredient>,
  memory: BillMemory,
): BillLineDraft {
  const next = { ...line, target, needsConfirm: false };
  const ingredient = target.startsWith("i:") ? ingredients.get(target.slice(2)) : undefined;
  if (!ingredient) return { ...next, packSize: "1" };
  const rawName = line.rawName || ingredient.name;
  return { ...next, rawName, ...packFor(memory, supplierName, rawName, ingredient, line.billUnit.trim() || null) };
}

/** หน่วยบนบิลเปลี่ยน → ขนาดบรรจุเดิมใช้ไม่ได้ ต้องคิดใหม่ */
export function changeBillUnit(
  line: BillLineDraft,
  billUnit: string,
  supplierName: string | null,
  ingredients: Map<string, FormIngredient>,
  memory: BillMemory,
): BillLineDraft {
  const ingredient = ingredients.get(lineIngredientId(line) ?? "");
  if (!ingredient) return { ...line, billUnit };
  return { ...line, billUnit, packSize: packFor(memory, supplierName, line.rawName, ingredient, billUnit.trim() || null).packSize };
}

/** ตรวจก่อนส่ง — คืนข้อความผิดพลาดแรก */
export function checkBillLines(lines: BillLineDraft[]): string | null {
  for (const [i, l] of lines.entries()) {
    const at = `บรรทัด ${i + 1}`;
    if (!l.target) return `${at}: เลือกวัตถุดิบ หรือหมวดค่าใช้จ่าย`;
    if (l.needsConfirm) return `${at}: ระบบเสนอให้จากชื่อที่คล้ายกัน — ตรวจแล้วกด "ถูกต้อง" หรือเลือกใหม่`;
    if (!(num(l.qty) > 0)) return `${at}: ใส่จำนวน`;
    if (!(num(l.lineTotal) >= 0)) return `${at}: ใส่ยอดเงิน`;
    if (lineIngredientId(l) && !(num(l.packSize) > 0)) return `${at}: ใส่ว่า 1 ${l.billUnit || "หน่วยบนบิล"} เท่ากับกี่หน่วยซื้อ`;
  }
  return null;
}

/** ฟอร์ม → ข้อมูลที่บันทึก: จำนวนหน่วยซื้อ = จำนวนบนบิล × ขนาดบรรจุ */
export function toPurchaseLine(l: BillLineDraft, ingredients: Map<string, FormIngredient>): PurchaseLineInput {
  const ingredientId = lineIngredientId(l);
  const packSize = ingredientId ? num(l.packSize) : 1;
  const billQty = num(l.qty);
  const qty = round4(billQty * packSize);
  const lineTotal = num(l.lineTotal);
  return {
    ingredientId,
    expenseCategoryId: l.target.startsWith("c:") ? l.target.slice(2) : null,
    rawName: l.rawName,
    qty,
    unitLabel: ingredientId ? ingredients.get(ingredientId)?.purchaseUnit || null : null,
    unitPrice: round4(lineTotal / qty),
    lineTotal,
    billQty,
    billUnit: l.billUnit.trim() || null,
    packSize,
  };
}

/** สัดส่วนต้นทุนหลังเฉลี่ยส่วนลด/VAT — สูตรเดียวกับ purchase_apply_stock (VAT ที่ขอคืนได้ไม่ใช่ต้นทุน) */
export function billCostFactor(
  bill: { subtotal: number; discount: number; vatAmount: number; evidenceKind: EvidenceKind },
  vatRegistered: boolean,
): number {
  if (!(bill.subtotal > 0)) return 1;
  const vat = vatRegistered && bill.evidenceKind === "tax_invoice" ? 0 : bill.vatAmount;
  return Math.max(0, 1 + (vat - bill.discount) / bill.subtotal);
}

/** ราคาใหม่ต่อหน่วยซื้อของแต่ละวัตถุดิบในบิล */
export function newPurchasePrices(
  lines: Array<{ ingredientId: string | null; qty: number; lineTotal: number }>,
  factor: number,
): Map<string, number> {
  const sums = new Map<string, { cost: number; qty: number }>();
  for (const l of lines) {
    if (!l.ingredientId) continue;
    const s = sums.get(l.ingredientId) ?? { cost: 0, qty: 0 };
    sums.set(l.ingredientId, { cost: s.cost + l.lineTotal * factor, qty: s.qty + l.qty });
  }
  return new Map([...sums].filter(([, s]) => s.qty > 0).map(([id, s]) => [id, Math.round((s.cost / s.qty) * 100) / 100]));
}

export const PRICE_JUMP_LIMIT = 0.3;
/** ราคาต่างจากเดิมเกิน 30% (มักเกิดจากจำนวน/ขนาดบรรจุผิด) · ยังไม่เคยมีราคา = ไม่เตือน */
export function isPriceJump(current: number, next: number): boolean {
  return current > 0 && Math.abs(next - current) / current > PRICE_JUMP_LIMIT;
}
