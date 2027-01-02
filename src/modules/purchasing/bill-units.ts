/**
 * ขนาดบนขวดหรือถุง → หน่วยซื้อของวัตถุดิบ (pure)
 * ไฟล์นี้มีสำเนาเหมือนกันทุกตัวอักษรที่ mobile/pos-native/src/domain/bill-units.ts (มีเทสต์ตรวจ) แก้ที่ไหนให้แก้ทั้งสองที่
 * แปลงเป็นหน่วยที่ใช้ในสูตรก่อน เช่น มล. แล้วค่อยคิดเป็นหน่วยซื้อ ผลจึงถูกไม่ว่าหน่วยซื้อจะตั้งชื่อว่าอะไร
 */
export type SizeUnit = "มล." | "ลิตร" | "กรัม" | "กก.";
type SizeKind = "volume" | "weight";
const SIZE: Record<SizeUnit, { kind: SizeKind; base: number }> = {
  "มล.": { kind: "volume", base: 1 },
  ลิตร: { kind: "volume", base: 1000 },
  กรัม: { kind: "weight", base: 1 },
  "กก.": { kind: "weight", base: 1000 },
};
const ALIASES: Record<string, SizeUnit> = {
  มล: "มล.", ml: "มล.", มิลลิลิตร: "มล.", ซีซี: "มล.", cc: "มล.",
  ล: "ลิตร", ลิตร: "ลิตร", l: "ลิตร", lt: "ลิตร", liter: "ลิตร", litre: "ลิตร",
  ก: "กรัม", กรัม: "กรัม", g: "กรัม", gm: "กรัม", gram: "กรัม",
  กก: "กก.", กิโล: "กก.", กิโลกรัม: "กก.", โล: "กก.", kg: "กก.", kgs: "กก.",
};
export interface SizedIngredient {
  purchaseUnit: string;
  usageUnit: string;
  /** 1 หน่วยซื้อ = กี่หน่วยใช้ */
  usagePerPurchase: number;
}

export const sizeUnitOf = (raw: string | null | undefined): SizeUnit | null => ALIASES[(raw ?? "").toLowerCase().replace(/[\s.]+/g, "")] ?? null;

const round4 = (value: number) => Math.round((value + Number.EPSILON) * 10000) / 10000;

/** หน่วยที่เลือกได้: ชนิดเดียวกับที่สูตรใช้ · นับเป็นชิ้น/ใบ = ไม่มี */
export function sizeUnitsFor(ingredient: SizedIngredient): SizeUnit[] {
  const unit = sizeUnitOf(ingredient.usageUnit) ?? sizeUnitOf(ingredient.purchaseUnit);
  if (!unit) return [];
  return SIZE[unit].kind === "volume" ? ["มล.", "ลิตร"] : ["กรัม", "กก."];
}

/** 1 ขวดขนาดนี้ = กี่หน่วยซื้อ · null = แปลงไม่ได้ (คนละชนิด เช่น ขวดบอก มล. แต่สูตรใช้กรัม) */
export function packFromSize(size: number, unit: SizeUnit, ingredient: SizedIngredient): number | null {
  if (!(size > 0) || !(ingredient.usagePerPurchase > 0)) return null;
  const usage = sizeUnitOf(ingredient.usageUnit);
  const purchase = sizeUnitOf(ingredient.purchaseUnit);
  const target = usage ?? purchase;
  if (!target || SIZE[target].kind !== SIZE[unit].kind) return null;
  const inTarget = (size * SIZE[unit].base) / SIZE[target].base;
  const pack = round4(usage ? inTarget / ingredient.usagePerPurchase : inTarget);
  return pack > 0 ? pack : null;
}

/** อ่านขนาดจากข้อความบนบิล: "นมจืด 830 มล." → 830 มล. · มีหลายขนาดเอาตัวท้าย (แพ็ก 6x180ml อ่านเป็น 180 มล. คนต้องตรวจ) */
export function parseSize(text: string | null | undefined): { size: number; unit: SizeUnit } | null {
  const found = [...(text ?? "").matchAll(/(\d+(?:[.,]\d+)?)\s*(มิลลิลิตร|มล\.?|ml|ซีซี|cc|ลิตร|litre|liter|lt|l|กิโลกรัม|กิโล|กก\.?|kgs|kg|กรัม|gram|gm|g)(?![a-z\u0E01-\u0E5B])/gi)];
  const last = found.at(-1);
  if (!last) return null;
  const size = Number(last[1].replace(",", "."));
  const unit = sizeUnitOf(last[2]);
  return size > 0 && unit ? { size, unit } : null;
}

/** "ขวด 2 ลิตร" → "ขวด" */
export const unitWithoutSize = (label: string): string => {
  const at = label.search(/\d/);
  return (at > 0 && parseSize(label) ? label.slice(0, at) : label).trim();
};

const sizeText = (size: number, unit: SizeUnit) => `${round4(size)} ${unit}`;

/** ชื่อหน่วยที่เก็บกับบิล (ไม่เกิน 30 ตัว) เพื่อให้เลือกขนาดเดิมได้ครั้งหน้า */
export const unitWithSize = (label: string, size: number, unit: SizeUnit): string => `${unitWithoutSize(label) || "ชิ้น"} ${sizeText(size, unit)}`.slice(0, 30);

/** ตัวเลขน่าจะผิดหน่วย เช่น เลือกลิตรแต่พิมพ์ 2000 */
export function sizeWarning(size: number, unit: SizeUnit): string | null {
  if (!(size > 0)) return null;
  const big = unit === "ลิตร" || unit === "กก.";
  if (big && size >= 100) return `ขนาด ${sizeText(size, unit)} ดูมากผิดปกติ ตั้งใจเลือก ${unit === "ลิตร" ? "มล." : "กรัม"} หรือเปล่า`;
  if (!big && size < 5) return `ขนาด ${sizeText(size, unit)} ดูน้อยผิดปกติ ตั้งใจเลือก ${unit === "มล." ? "ลิตร" : "กก."} หรือเปล่า`;
  return null;
}
