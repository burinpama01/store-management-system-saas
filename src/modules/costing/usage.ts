/**
 * การใช้วัตถุดิบตามสูตร (pure) — Plan/Recipe Stock Deduction Plan v4.html ระยะ 0–1
 * จดอย่างเดียว ไม่ตัดยอดคลัง
 */
import type { Ingredient, ProductCostSetting, RecipeLine } from "./types";

export const USAGE_TARGET_DAYS = 7;

export const STOCK_SIDES = ["bar", "kitchen"] as const;
export type StockSide = (typeof STOCK_SIDES)[number];
export const STOCK_SIDE_LABELS: Record<StockSide, string> = { bar: "บาร์", kitchen: "ครัว" };

export function isStockSide(value: unknown): value is StockSide {
  return value === "bar" || value === "kitchen";
}

export interface UsageStatus {
  enabled: boolean;
  startedAt: string | null;
  endedAt: string | null;
}

export interface UsageStation {
  id: string;
  name: string;
  side: StockSide | null;
}

export interface UsageProduct {
  id: string;
  name: string;
  stationId: string | null;
  modifierGroups: ReadonlyArray<{
    name: string;
    isRequired: boolean;
    minSelections: number;
    options: ReadonlyArray<{ id: string; name: string }>;
  }>;
}

export interface UsageIngredientRow {
  ingredientId: string;
  name: string;
  category: string | null;
  usageUnit: string;
  purchaseUnit: string;
  usagePerPurchase: number;
  bar: number;
  kitchen: number;
  unknown: number;
  wasteKitchen: number;
  wastePaid: number;
}

export interface UsageReport {
  ingredients: UsageIngredientRow[];
  soldItems: number;
  recordedItems: number;
  estimatedItems: number;
  missing: Array<{ productId: string; name: string; qty: number; hasRecipe: boolean }>;
  samples: Array<{
    orderItemId: string;
    orderNumber: string;
    createdAt: string;
    productName: string;
    variantName: string | null;
    quantity: number;
    options: string[];
    lines: Array<{ name: string; unit: string; qty: number; side: StockSide | null }>;
  }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** วันที่จดครบแล้ว (เต็ม 24 ชม.) นับจากตอนเปิดสวิตช์ */
export function usageDaysDone(status: UsageStatus, now: Date): number {
  if (!status.startedAt) return 0;
  const end = status.enabled || !status.endedAt ? now.getTime() : Date.parse(status.endedAt);
  return Math.max(0, Math.floor((end - Date.parse(status.startedAt)) / DAY_MS));
}

export type UsageRange = "today" | "7d" | "all";

export function parseUsageRange(value: unknown): UsageRange {
  return value === "today" || value === "7d" ? value : "all";
}

/** ช่วงเวลาของรายงาน — ไม่ย้อนก่อนวันเปิดสวิตช์ (บิลก่อนหน้านั้นไม่ได้จด จะกลายเป็น "ตกหล่น" ปลอม) */
export function usageReportWindow(
  range: UsageRange,
  status: UsageStatus,
  todayStart: string,
  now: Date,
): { from: string; to: string } | null {
  if (!status.startedAt) return null;
  const started = Date.parse(status.startedAt);
  const today = Date.parse(todayStart);
  const wanted = range === "today" ? today : range === "7d" ? today - 6 * DAY_MS : started;
  const to = status.enabled || !status.endedAt ? now.getTime() : Date.parse(status.endedAt);
  const from = Math.max(wanted, started);
  return from < to ? { from: new Date(from).toISOString(), to: new Date(to).toISOString() } : null;
}

export function formatUsageQty(value: number): string {
  return new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 }).format(value);
}

/** เทียบเป็นหน่วยซื้อ เช่น 125 ใบ ÷ แถวละ 50 = "2 แถว 25 ใบ" · ไม่ถึง 1 หน่วยซื้อ = null */
export function purchaseEquivalent(
  qty: number,
  unit: { usagePerPurchase: number; purchaseUnit: string; usageUnit: string },
): string | null {
  if (unit.usagePerPurchase <= 1 || Math.abs(qty) < unit.usagePerPurchase) return null;
  const sign = qty < 0 ? "−" : "";
  const abs = Math.abs(qty);
  let whole = Math.floor(abs / unit.usagePerPurchase);
  let rest = Math.round((abs - whole * unit.usagePerPurchase) * 100) / 100;
  if (rest >= unit.usagePerPurchase) {
    whole += 1;
    rest = 0;
  }
  const head = `${sign}${formatUsageQty(whole)} ${unit.purchaseUnit}`;
  return rest === 0 ? head : `${head} ${formatUsageQty(rest)} ${unit.usageUnit}`;
}

/** บรรจุภัณฑ์ที่นับเป็นชิ้น — ดูจากหมวดก่อน แล้วค่อยดูจากชื่อ (ใช้เตือนเท่านั้น ไม่มีผลกับการจด) */
export function isPackagingIngredient(ingredient: Pick<Ingredient, "name" | "category">): boolean {
  return /บรรจุภัณฑ์|แพ็กเกจจิ้ง|packag/i.test(ingredient.category ?? "") || /^(แก้ว|ฝา|หลอด|กล่อง|ถุง|ถ้วย)/.test(ingredient.name.trim());
}

/** ซื้อทีละลังใหญ่แต่ตั้งหน่วยซื้อเป็นลัง = เทียบหน้างานยาก ควรตั้งเป็นแถว */
const LARGE_PACK = 200;

export type ReadinessKey =
  | "noRecipe"
  | "stationSide"
  | "optionPackaging"
  | "packagingCostTwice"
  | "largePack"
  | "inactiveIngredient";

export interface ReadinessItem {
  key: ReadinessKey;
  title: string;
  hint: string;
  href: string;
  names: string[];
}

/** สิ่งที่ควรแก้ก่อนเริ่มจด (ว่าง = พร้อม) */
export function usageReadiness(input: {
  products: readonly UsageProduct[];
  stations: readonly UsageStation[];
  ingredients: readonly Ingredient[];
  recipeLines: readonly RecipeLine[];
  productSettings: readonly ProductCostSetting[];
}): ReadinessItem[] {
  const ingredientById = new Map(input.ingredients.map((i) => [i.id, i]));
  const sideByStation = new Map(input.stations.map((s) => [s.id, s.side]));
  const linesByProduct = new Map<string, RecipeLine[]>();
  for (const line of input.recipeLines) {
    const list = linesByProduct.get(line.productId);
    if (list) list.push(line);
    else linesByProduct.set(line.productId, [line]);
  }
  const isPackagingLine = (line: RecipeLine) => {
    const ingredient = ingredientById.get(line.ingredientId);
    return ingredient !== undefined && isPackagingIngredient(ingredient);
  };
  const packagingCost = new Map(input.productSettings.map((s) => [s.productId, s.packagingCost]));

  const noRecipe: string[] = [];
  const stationSide: string[] = [];
  const optionPackaging: string[] = [];
  const packagingCostTwice: string[] = [];
  for (const product of input.products) {
    const lines = linesByProduct.get(product.id) ?? [];
    if (!product.stationId || !sideByStation.get(product.stationId)) stationSide.push(product.name);
    if (lines.length === 0) {
      noRecipe.push(product.name);
      continue;
    }
    if ((packagingCost.get(product.id) ?? 0) > 0 && lines.some(isPackagingLine)) packagingCostTwice.push(product.name);
    // กลุ่มบังคับ (ร้อน/เย็น/ปั่น) ที่บางตัวเลือกมีแก้ว/ฝาแล้ว แต่บางตัวเลือกยังไม่มี
    for (const group of product.modifierGroups) {
      if (!group.isRequired && group.minSelections < 1) continue;
      const withPackaging = new Set(lines.filter(isPackagingLine).map((l) => l.modifierOptionId));
      if (!group.options.some((o) => withPackaging.has(o.id))) continue;
      const without = group.options.filter((o) => !withPackaging.has(o.id));
      if (without.length > 0) optionPackaging.push(`${product.name} (${without.map((o) => o.name.trim()).join(", ")})`);
    }
  }

  const usedIds = new Set(input.recipeLines.map((l) => l.ingredientId));
  const largePack = input.ingredients
    .filter((i) => i.isActive && isPackagingIngredient(i) && i.usagePerPurchase >= LARGE_PACK)
    .map((i) => `${i.name} (${i.purchaseUnit}ละ ${formatUsageQty(i.usagePerPurchase)} ${i.usageUnit})`);
  const inactiveIngredient = input.ingredients.filter((i) => !i.isActive && usedIds.has(i.id)).map((i) => i.name);

  const items: ReadinessItem[] = [
    {
      key: "noRecipe",
      title: "เมนูที่ยังไม่มีสูตร",
      hint: "ขายแล้วจะไม่จดการใช้ — ใส่สูตรที่หน้าต้นทุนเมนู",
      href: "/costing/menu",
      names: noRecipe,
    },
    {
      key: "stationSide",
      title: "เมนูที่ยังไม่รู้ว่าใช้ของฝั่งไหน",
      hint: "ตั้งสถานีครัวให้เมนู แล้วตั้งฝั่งของสถานีด้านล่าง — ไม่ตั้งก็จดได้ แต่จะรวมอยู่ในช่องไม่รู้ฝั่ง",
      href: "/catalog",
      names: stationSide,
    },
    {
      key: "optionPackaging",
      title: "ตัวเลือกที่ยังไม่มีแก้ว/ฝา",
      hint: "ตัวเลือกอื่นในกลุ่มเดียวกันมีแล้ว — ใส่แก้วและฝาในสูตรของตัวเลือกนี้ด้วย",
      href: "/costing/menu",
      names: optionPackaging,
    },
    {
      key: "packagingCostTwice",
      title: "ค่าบรรจุภัณฑ์คิดซ้ำ",
      hint: "มีแก้ว/ฝาในสูตรแล้ว และยังมีค่าบรรจุภัณฑ์เหมาต่อชิ้นอยู่ — แก้ค่าเหมาเป็น 0 เพื่อไม่ให้ต้นทุนเกินจริง",
      href: "/costing/menu",
      names: packagingCostTwice,
    },
    {
      key: "largePack",
      title: "หน่วยซื้อใหญ่เกินไป",
      hint: "ตั้งหน่วยซื้อเป็นแถว (เช่น แถวละ 50 ใบ) และใส่ราคาต่อแถว จะนับและเทียบหน้างานง่ายกว่า",
      href: "/costing/ingredients",
      names: largePack,
    },
    {
      key: "inactiveIngredient",
      title: "วัตถุดิบที่ปิดอยู่แต่ยังอยู่ในสูตร",
      hint: "ยังถูกจดตามสูตร — เปิดใช้หรือเอาออกจากสูตร",
      href: "/costing/ingredients",
      names: inactiveIngredient,
    },
  ];
  return items.filter((item) => item.names.length > 0);
}
