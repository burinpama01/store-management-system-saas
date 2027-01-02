/**
 * Store Cost Engine — สูตรคำนวณ (pure, ไม่มี I/O)
 * สูตรต้นทุนต่อจานต้องตรงกับ SQL costing_plate_cost() / costing_recipe_lines() ใน migration 20270103120000 และ 20270110120000 (parity test)
 */
import type { Ingredient, PriceRounding, RecipeLine } from "./types";

/** ปัดเศษเงินแบบไม่ลอยจุด (ทศนิยมสูงสุด digits ตำแหน่ง) */
export function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** ช่องที่ใช้คิดต้นทุน · avgUnitCost มีเฉพาะสาขาที่ตัดยอดจากการขายแล้ว */
export type CostedIngredient = Pick<Ingredient, "purchasePrice" | "usagePerPurchase" | "yieldPct" | "avgUnitCost">;

/**
 * ต้นทุนวัตถุดิบต่อ 1 หน่วยที่ใช้จริง เช่น บาท/กรัม = ราคาซื้อ ÷ ปริมาณที่ใช้ได้ต่อการซื้อ ÷ (yield/100)
 * สาขาที่ตัดยอดจากการขายใช้ต้นทุนเฉลี่ยของของที่เหลือแทนราคาซื้อล่าสุด (ตรงกับ SQL ingredient_cost_now)
 */
export function ingredientUnitCost(ingredient: CostedIngredient): number {
  if (!(ingredient.usagePerPurchase > 0) || !(ingredient.yieldPct > 0)) return 0;
  const perUnit = ingredient.avgUnitCost && ingredient.avgUnitCost > 0 ? ingredient.avgUnitCost : ingredient.purchasePrice / ingredient.usagePerPurchase;
  return perUnit / (ingredient.yieldPct / 100);
}

/**
 * บรรทัดสูตรที่ใช้ตอนขาย: สูตรหลัก + บรรทัดของ variant ที่ขาย + บรรทัดของตัวเลือกเสริมที่ลูกค้าเลือก
 * บรรทัด "ใช้แทน" มีผลเมื่อของที่ถูกแทนอยู่ในชุดที่ใช้จริง (ต่อกันได้: ฝาร้อน → ฝาเรียบ → ฝาโดม) ไม่มีให้ข้าม
 * หลายตัวเลือกแทนของเดิมด้วยของเดียวกัน นับครั้งเดียว (ปั่น + วิปครีม = ฝาโดม 1)
 * (ตรงกับ SQL costing_recipe_lines ใน migration 20270103120000)
 */
export function recipeLinesFor(
  lines: RecipeLine[],
  productId: string,
  variantId: string | null,
  optionIds: readonly string[] = [],
): RecipeLine[] {
  const selected = lines.filter(
    (line) =>
      line.productId === productId &&
      (line.variantId === null || line.variantId === variantId) &&
      (line.modifierOptionId === null || optionIds.includes(line.modifierOptionId)),
  );
  if (!selected.some((line) => line.replacesIngredientId)) return selected;

  const active = new Set(selected.filter((line) => !line.replacesIngredientId));
  for (let grew = true; grew; ) {
    grew = false;
    const present = new Set([...active].map((line) => line.ingredientId));
    for (const line of selected) {
      if (active.has(line) || !line.replacesIngredientId || !present.has(line.replacesIngredientId)) continue;
      active.add(line);
      grew = true;
    }
  }
  const replaced = new Set([...active].flatMap((line) => (line.replacesIngredientId ? [line.replacesIngredientId] : [])));
  const biggest = new Map<string, RecipeLine>();
  const result: RecipeLine[] = [];
  for (const line of selected) {
    if (!active.has(line) || replaced.has(line.ingredientId)) continue;
    if (!line.replacesIngredientId) {
      result.push(line);
      continue;
    }
    const key = `${line.replacesIngredientId}:${line.ingredientId}`;
    const current = biggest.get(key);
    if (!current || line.quantity > current.quantity) biggest.set(key, line);
  }
  return [...result, ...biggest.values()];
}

/**
 * ต้นทุนวัตถุดิบต่อจาน — null เมื่อเมนูนี้ยังไม่มีสูตร (ห้ามนับเป็น 0 ในรายงาน)
 * ปัด 4 ตำแหน่งให้ตรงกับคอลัมน์ order_item_costs.unit_cost
 */
export function plateIngredientCost(
  lines: RecipeLine[],
  ingredientsById: Map<string, CostedIngredient>,
  productId: string,
  variantId: string | null,
  optionIds: readonly string[] = [],
): number | null {
  const used = recipeLinesFor(lines, productId, variantId, optionIds);
  if (used.length === 0) return null;
  let total = 0;
  for (const line of used) {
    const ingredient = ingredientsById.get(line.ingredientId);
    if (!ingredient) continue;
    total += line.quantity * ingredientUnitCost(ingredient);
  }
  return roundTo(total, 4);
}

/** ต้นทุนที่ตัวเลือกหนึ่งทำให้เปลี่ยน เทียบกับชุดตัวเลือกอื่นที่เลือกอยู่ (ติดลบได้ถ้าใช้แทนด้วยของถูกกว่า) */
export function optionExtraCost(
  lines: RecipeLine[],
  ingredientsById: Map<string, CostedIngredient>,
  productId: string,
  optionId: string,
  otherOptionIds: readonly string[] = [],
): number {
  const cost = (ids: readonly string[]) => plateIngredientCost(lines, ingredientsById, productId, null, ids) ?? 0;
  return roundTo(cost([...otherOptionIds, optionId]) - cost(otherOptionIds), 4);
}

export function foodCostPct(plateCost: number, price: number): number | null {
  if (!(price > 0)) return null;
  return (plateCost / price) * 100;
}

/** ปัดราคาขึ้นตามกติกาของร้าน */
export function roundPrice(value: number, rule: PriceRounding): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  // ตัดเศษลอยจุดก่อนปัดขึ้น (เช่น 50.0000000001 ต้องเป็น 50 ไม่ใช่ 51)
  const clean = roundTo(value, 6);
  switch (rule) {
    case "none":
      return roundTo(clean, 2);
    case "ceil_1":
      return Math.ceil(clean);
    case "ceil_5":
      return Math.ceil(clean / 5) * 5;
    case "ceil_10":
      return Math.ceil(clean / 10) * 10;
  }
}

/** ราคาแนะนำจากเป้า food cost% (ต้นทุนรวมบรรจุภัณฑ์) */
export function suggestedPriceForFoodCost(plateCost: number, targetFoodCostPct: number, rule: PriceRounding): number | null {
  if (!(targetFoodCostPct > 0 && targetFoodCostPct < 100) || !(plateCost > 0)) return null;
  return roundPrice(plateCost / (targetFoodCostPct / 100), rule);
}

/** ราคาเดลิเวอรีที่ได้เงินเท่าหน้าร้านหลังหัก GP */
export function deliveryPriceForCommission(storePrice: number, commissionPct: number, rule: PriceRounding): number | null {
  if (!(storePrice > 0) || !(commissionPct >= 0 && commissionPct < 100)) return null;
  return roundPrice(storePrice / (1 - commissionPct / 100), rule);
}

export interface TargetsInput {
  fixedCostMonthly: number;
  /** ต้นทุนผันแปร % (food cost เฉลี่ย + อื่น ๆ) */
  variablePct: number;
  targetProfitMonthly: number;
  openDaysPerMonth: number;
  avgBill: number;
}

export interface TargetsResult {
  contribution: number;
  breakEvenMonth: number | null;
  targetMonth: number | null;
  targetDay: number | null;
  billsPerDay: number | null;
}

/** จุดคุ้มทุนและเป้า (7 ขั้นตอน) */
export function salesTargets(input: TargetsInput): TargetsResult {
  const contribution = 1 - input.variablePct / 100;
  if (!(contribution > 0)) {
    return { contribution, breakEvenMonth: null, targetMonth: null, targetDay: null, billsPerDay: null };
  }
  const breakEvenMonth = input.fixedCostMonthly / contribution;
  const targetMonth = (input.fixedCostMonthly + input.targetProfitMonthly) / contribution;
  const targetDay = input.openDaysPerMonth > 0 ? targetMonth / input.openDaysPerMonth : null;
  const billsPerDay = targetDay !== null && input.avgBill > 0 ? Math.ceil(roundTo(targetDay / input.avgBill, 6)) : null;
  return { contribution, breakEvenMonth, targetMonth, targetDay, billsPerDay };
}

/** ยอดขายเพิ่มขั้นต่ำที่ทำให้แคมเปญคุ้ม */
export function campaignMinSales(campaignCost: number, contribution: number): number | null {
  if (!(contribution > 0)) return null;
  return campaignCost / contribution;
}
