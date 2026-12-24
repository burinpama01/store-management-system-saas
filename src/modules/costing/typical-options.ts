/**
 * ตัวเลือกมาตรฐานของเมนู (pure) — ใช้คิดต้นทุนในหน้าที่ยังไม่มีบิลจริง
 * ร้านที่ผูกเนื้อ/นม/ความหวานไว้ใต้ตัวเลือก สูตรหลักอย่างเดียวจะว่างหรือต่ำกว่าจริง
 */
import { ingredientUnitCost, plateIngredientCost, roundTo } from "./math";
import type { Ingredient, RecipeLine } from "./types";

export interface CostOptionGroup {
  name: string;
  isRequired: boolean;
  minSelections: number;
  options: ReadonlyArray<{ id: string; name: string; priceAdjustment: number; isDefault: boolean; isActive?: boolean }>;
}

type IngredientMap = Map<string, Pick<Ingredient, "purchasePrice" | "usagePerPurchase" | "yieldPct">>;

/** จำนวนที่ลูกค้าต้องเลือกในกลุ่มนี้ (0 = ไม่บังคับ → ไม่นับในต้นทุนมาตรฐาน) */
function requiredCount(group: CostOptionGroup): number {
  return Math.max(group.isRequired ? 1 : 0, group.minSelections);
}

/** กลุ่มที่บังคับเลือก: ตัวเลือกเริ่มต้นก่อน ถ้าไม่ได้ตั้งไว้ใช้ตัวที่บวกราคาน้อยสุด (เท่ากัน = ลำดับบนสุด) */
export function typicalOptions(groups: readonly CostOptionGroup[]) {
  return groups.flatMap((group) =>
    group.options
      .filter((o) => o.isActive !== false)
      .map((option, index) => ({ option, index }))
      .sort(
        (a, b) =>
          Number(b.option.isDefault) - Number(a.option.isDefault) ||
          a.option.priceAdjustment - b.option.priceAdjustment ||
          a.index - b.index,
      )
      .slice(0, requiredCount(group))
      .map(({ option }) => option),
  );
}

export interface TypicalPlate {
  optionIds: string[];
  /** ราคาขายของชุดตัวเลือกมาตรฐาน = ราคาเมนู + ราคาบวกของตัวเลือก */
  price: number;
  /** null = ยังไม่มีสูตรที่ใช้กับชุดนี้ */
  ingredientCost: number | null;
  /** ชื่อตัวเลือกมาตรฐานที่มีผลกับต้นทุนหรือราคา */
  labels: string[];
  /** ต้นทุนวัตถุดิบต่ำสุด/สูงสุดเมื่อเปลี่ยนตัวเลือกบังคับ (null = ไม่ต่างกัน) */
  range: { min: number; max: number } | null;
}

export function typicalPlate(
  product: { id: string; basePrice: number; modifierGroups: readonly CostOptionGroup[] },
  lines: RecipeLine[],
  ingredientsById: IngredientMap,
): TypicalPlate {
  const productLines = lines.filter((line) => line.productId === product.id);
  const chosen = typicalOptions(product.modifierGroups);
  const optionIds = chosen.map((o) => o.id);
  const ingredientCost = plateIngredientCost(productLines, ingredientsById, product.id, null, optionIds);

  const extraByOption = new Map<string, number>();
  let base = 0;
  for (const line of productLines) {
    if (line.variantId !== null) continue;
    const ingredient = ingredientsById.get(line.ingredientId);
    const cost = ingredient ? line.quantity * ingredientUnitCost(ingredient) : 0;
    if (line.modifierOptionId === null) base += cost;
    else extraByOption.set(line.modifierOptionId, (extraByOption.get(line.modifierOptionId) ?? 0) + cost);
  }
  let min = base;
  let max = base;
  for (const group of product.modifierGroups) {
    const count = requiredCount(group);
    if (count === 0) continue;
    const extras = group.options
      .filter((o) => o.isActive !== false)
      .map((o) => extraByOption.get(o.id) ?? 0)
      .sort((a, b) => a - b);
    min += extras.slice(0, count).reduce((s, v) => s + v, 0);
    max += extras.slice(-count).reduce((s, v) => s + v, 0);
  }

  return {
    optionIds,
    price: roundTo(product.basePrice + chosen.reduce((s, o) => s + o.priceAdjustment, 0)),
    ingredientCost,
    labels: chosen.filter((o) => extraByOption.has(o.id) || o.priceAdjustment !== 0).map((o) => o.name.trim()),
    range: ingredientCost !== null && roundTo(max) > roundTo(min) ? { min: roundTo(min), max: roundTo(max) } : null,
  };
}

/**
 * ต้นทุนต่อชิ้นของเมนูที่ขายแล้ว: ใช้ต้นทุนที่บันทึกตอนขาย (ตรงตัวเลือกที่ลูกค้าเลือก) เมื่อรู้ครบทุกบรรทัด
 * ไม่ครบหรือเป็น 0 (ขายก่อนใส่ราคาวัตถุดิบ) → ใช้ต้นทุนของตัวเลือกมาตรฐาน
 */
export function soldUnitCost(
  sold: { qty: number; revenue: number; cost: number | null; costedRevenue: number },
  fallback: number | null,
): number | null {
  const covered = sold.cost !== null && sold.cost > 0 && sold.qty > 0 && sold.revenue > 0 && sold.costedRevenue >= sold.revenue - 0.01;
  return covered ? roundTo((sold.cost as number) / sold.qty, 4) : fallback;
}
