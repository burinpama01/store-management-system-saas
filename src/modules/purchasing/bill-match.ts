/**
 * จับคู่ชื่อบนบิล → วัตถุดิบ/หมวด + ขนาดบรรจุ (pure, ใช้ได้ทั้งเซิร์ฟเวอร์และฟอร์ม) · แผน v6
 * แต่ละผู้ขายเรียกของไม่เหมือนกัน จึงจำแยกตามผู้ขาย:
 *   ผู้ขายเดิม + ชื่อเดิม  → เติมให้เลย
 *   ชื่อเดิมจากผู้ขายอื่น / ชื่อใกล้เคียง → เสนอเท่านั้น คนต้องกดยืนยัน
 */
import { parseSize, unitWithoutSize } from "./bill-units";

/** ทำชื่อให้เทียบกันได้: ตัดช่องว่าง เครื่องหมาย ราคา @55 และตัวพิมพ์ */
export function normalizeItemName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/@\s*\d+(\.\d+)?/g, "")
    .replace(/[\s*().,\-_/\\'"#:+]+/g, "")
    .trim();
}

const UNIT_ALIASES: Record<string, string> = {
  กก: "กิโลกรัม", กิโล: "กิโลกรัม", โล: "กิโลกรัม", kg: "กิโลกรัม", kgs: "กิโลกรัม",
  ก: "กรัม", g: "กรัม", gram: "กรัม",
  ล: "ลิตร", l: "ลิตร", lt: "ลิตร", litre: "ลิตร", liter: "ลิตร",
  มล: "มิลลิลิตร", ml: "มิลลิลิตร", ซีซี: "มิลลิลิตร", cc: "มิลลิลิตร",
  แพ็ก: "แพ็ค", แพค: "แพ็ค", pack: "แพ็ค", pk: "แพ็ค",
  อัน: "ชิ้น", pcs: "ชิ้น", pc: "ชิ้น", ea: "ชิ้น",
  ขว: "ขวด", btl: "ขวด", bottle: "ขวด",
};
export function normalizeUnit(raw: string | null | undefined): string {
  const key = normalizeItemName(raw ?? "");
  return UNIT_ALIASES[key] ?? key;
}

/** หน่วยเดียวกันไหม ไม่สนขนาด ("ขวด" กับ "ขวด 2 ลิตร") แต่ถ้าบิลบอกขนาดมาเอง ต้องตรงกับที่จำไว้ */
function sameBillUnit(billUnit: string, known: string): boolean {
  const asked = parseSize(billUnit);
  const remembered = parseSize(known);
  if (asked && (asked.size !== remembered?.size || asked.unit !== remembered.unit)) return false;
  return normalizeUnit(unitWithoutSize(billUnit)) === normalizeUnit(unitWithoutSize(known));
}

export interface MatchCandidate {
  id: string;
  name: string;
}

/** บรรทัดบิลเก่าที่คนยืนยันแล้ว = ความจำของร้าน (ใหม่ → เก่า) */
export interface RememberedLine {
  supplierName: string | null;
  rawName: string;
  ingredientId: string | null;
  categoryId: string | null;
  packSize: number;
  billUnit: string | null;
}

/** คีย์ `ผู้ขาย|ชื่อ` = จำต่อผู้ขาย · `*|ชื่อ` = ล่าสุดของทุกผู้ขาย (ใช้เสนอเท่านั้น) */
export type BillMemory = Map<string, RememberedLine>;

const supplierKeyOf = (name: string | null | undefined) => normalizeItemName(name ?? "");
const memoryKey = (supplierKey: string, itemKey: string) => `${supplierKey}|${itemKey}`;

/** ใส่บรรทัดเรียงใหม่ → เก่า: ค่าล่าสุดชนะ (แก้แล้วจำค่าที่แก้) */
export function buildBillMemory(lines: RememberedLine[]): BillMemory {
  const memory: BillMemory = new Map();
  for (const line of lines) {
    const item = normalizeItemName(line.rawName);
    if (!item || (!line.ingredientId && !line.categoryId)) continue;
    const supplier = supplierKeyOf(line.supplierName);
    for (const key of supplier ? [memoryKey(supplier, item), memoryKey("*", item)] : [memoryKey("*", item)]) {
      if (!memory.has(key)) memory.set(key, line);
    }
  }
  return memory;
}

/** ตัดบรรทัดซ้ำก่อนส่งให้ฟอร์ม (เหลือค่าล่าสุดต่อ ผู้ขาย+ชื่อ) */
export function dedupeRemembered(lines: RememberedLine[], limit = 600): RememberedLine[] {
  const seen = new Set<string>();
  const out: RememberedLine[] = [];
  for (const line of lines) {
    const item = normalizeItemName(line.rawName);
    const key = memoryKey(supplierKeyOf(line.supplierName), item);
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= limit) break;
  }
  return out;
}

/** ผู้ขายคนละรายแน่นอน = รู้ชื่อทั้งคู่และชื่อไม่ตรงกัน (ไม่รู้ชื่อ = ยังอาจเป็นรายเดียวกัน) */
export function isDifferentSupplier(a: string | null | undefined, b: string | null | undefined): boolean {
  const [ka, kb] = [supplierKeyOf(a), supplierKeyOf(b)];
  return Boolean(ka && kb && ka !== kb);
}

export type LineMatch =
  | { kind: "ingredient"; id: string; via: "history" | "other_supplier" | "name" }
  | { kind: "category"; id: string; via: "history" | "other_supplier" }
  | { kind: "none" };

function rememberedMatch(
  line: RememberedLine | undefined,
  via: "history" | "other_supplier",
  activeIngredientIds: Set<string>,
  activeCategoryIds: Set<string>,
): LineMatch | null {
  if (line?.ingredientId && activeIngredientIds.has(line.ingredientId)) return { kind: "ingredient", id: line.ingredientId, via };
  if (line?.categoryId && activeCategoryIds.has(line.categoryId)) return { kind: "category", id: line.categoryId, via };
  return null;
}

/**
 * 1) ผู้ขายเดิม + ชื่อเดิม (history) 2) ชื่อเดิมจากผู้ขายอื่น (other_supplier)
 * 3) ชื่อวัตถุดิบตรง/อยู่ในกัน เลือกชื่อยาวสุด (name) 4) ไม่เจอ → ให้คนเลือก
 */
export function matchLine(
  rawName: string,
  supplierName: string | null,
  memory: BillMemory,
  ingredients: MatchCandidate[],
  activeIngredientIds: Set<string>,
  activeCategoryIds: Set<string>,
): LineMatch {
  const key = normalizeItemName(rawName);
  if (!key) return { kind: "none" };
  const supplier = supplierKeyOf(supplierName);
  const own = supplier ? rememberedMatch(memory.get(memoryKey(supplier, key)), "history", activeIngredientIds, activeCategoryIds) : null;
  if (own) return own;
  const other = rememberedMatch(memory.get(memoryKey("*", key)), "other_supplier", activeIngredientIds, activeCategoryIds);
  if (other) return other;
  let best: { id: string; len: number } | null = null;
  for (const ing of ingredients) {
    const n = normalizeItemName(ing.name);
    if (n.length < 2) continue;
    if (key === n || key.includes(n) || (n.includes(key) && key.length >= 3)) {
      if (!best || n.length > best.len) best = { id: ing.id, len: n.length };
    }
  }
  return best ? { kind: "ingredient", id: best.id, via: "name" } : { kind: "none" };
}

/** ขนาดบรรจุที่จำไว้ของผู้ขายนี้ — ใช้ได้เมื่อเป็นวัตถุดิบเดิมและหน่วยบนบิลไม่เปลี่ยน */
export function rememberedPack(
  memory: BillMemory,
  supplierName: string | null,
  rawName: string,
  ingredientId: string,
  billUnit: string | null,
): { packSize: number; billUnit: string | null } | null {
  const supplier = supplierKeyOf(supplierName);
  if (!supplier) return null;
  const line = memory.get(memoryKey(supplier, normalizeItemName(rawName)));
  if (!line || line.ingredientId !== ingredientId) return null;
  if (billUnit && line.billUnit && !sameBillUnit(billUnit, line.billUnit)) return null;
  return { packSize: line.packSize, billUnit: line.billUnit };
}

/** ขนาดที่เคยซื้อของวัตถุดิบนี้ (ใหม่ → เก่า ไม่ซ้ำ) — ให้เลือกยี่ห้อหรือขนาดเดิมได้เลย */
export function knownSizes(lines: RememberedLine[], ingredientId: string, limit = 4): Array<{ billUnit: string; packSize: number }> {
  const out = new Map<string, { billUnit: string; packSize: number }>();
  for (const line of lines) {
    if (line.ingredientId !== ingredientId || !line.billUnit?.trim() || !(line.packSize > 0) || line.packSize === 1) continue;
    const key = `${normalizeUnit(line.billUnit)}|${line.packSize}`;
    if (!out.has(key)) out.set(key, { billUnit: line.billUnit.trim(), packSize: line.packSize });
    if (out.size >= limit) break;
  }
  return [...out.values()];
}
