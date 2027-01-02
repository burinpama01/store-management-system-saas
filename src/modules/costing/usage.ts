/**
 * การใช้วัตถุดิบตามสูตร (pure) — Plan/Recipe Stock Deduction Plan v4.html
 * record = จดอย่างเดียว · deduct = จดและตัดยอดคลัง
 */
import type { Ingredient, ProductCostSetting, RecipeLine } from "./types";

export const USAGE_TARGET_DAYS = 7;

export const STOCK_SIDES = ["bar", "kitchen"] as const;
export type StockSide = (typeof STOCK_SIDES)[number];
export const STOCK_SIDE_LABELS: Record<StockSide, string> = { bar: "บาร์", kitchen: "ครัว" };

export function isStockSide(value: unknown): value is StockSide {
  return value === "bar" || value === "kitchen";
}

export const USAGE_MODES = ["off", "record", "deduct"] as const;
export type UsageMode = (typeof USAGE_MODES)[number];
export const isUsageMode = (value: unknown): value is UsageMode => USAGE_MODES.includes(value as UsageMode);

export interface UsageStatus {
  /** กำลังจดอยู่ (record หรือ deduct) */
  enabled: boolean;
  mode: UsageMode;
  /** เปิดคลังแล้ว — ต้องเปิดก่อนจึงตัดยอดได้ */
  inventoryEnabled: boolean;
  /** เริ่มตัดยอดครั้งล่าสุด */
  deductStartedAt: string | null;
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

/** ของเสียเป็นบาท แยกตามสาเหตุ (ผู้จัดการขึ้นไป) */
export interface WasteReport {
  ownOwner: { count: number; cost: number };
  ownStaff: { count: number; cost: number };
  /** ขาดตอนนับ คนนับเลือกว่าใช้เองแต่ลืมบันทึก */
  ownForgotten: number;
  cancelledMade: number;
  cancelledPaid: number;
  countWaste: number;
  shortUnknown: number;
  /** ขาดเพราะบิลซื้อยังไม่ลง ไม่ใช่ของเสีย */
  billPending: number;
  /** เคยเปิดตัดยอดแล้ว จึงแยกของขาดจากของที่ขายได้ */
  deducting: boolean;
  /** ใช้เองต่อวัตถุดิบ (หน่วยใช้) ไว้เทียบกับของจริง */
  ownQty: Record<string, number>;
  shortTop: Array<{ name: string; unit: string; qty: number; cost: number }>;
}

/** บรรทัดในรายงาน · รวม = ทุกบรรทัดบวกกัน นับต้นทุนครั้งเดียว */
export function wasteLines(report: WasteReport): { lines: Array<{ key: string; label: string; hint: string | null; cost: number }>; total: number } {
  const lines = [
    { key: "ownStaff", label: "ใช้เอง พนักงาน", hint: report.ownStaff.count > 0 ? `${formatUsageQty(report.ownStaff.count)} รายการ` : null, cost: report.ownStaff.cost },
    { key: "ownOwner", label: "ใช้เอง เจ้าของ", hint: report.ownOwner.count > 0 ? `${formatUsageQty(report.ownOwner.count)} รายการ` : null, cost: report.ownOwner.cost },
    ...(report.ownForgotten > 0 ? [{ key: "ownForgotten", label: "ใช้เอง ไม่ระบุชื่อ", hint: "เลือกสาเหตุตอนนับ", cost: report.ownForgotten }] : []),
    { key: "cancelledMade", label: "ทำแล้วยกเลิก", hint: null, cost: report.cancelledMade },
    ...(report.cancelledPaid > 0 ? [{ key: "cancelledPaid", label: "จ่ายแล้วยกเลิก", hint: "ไม่รู้ว่าทำไปแล้วหรือยัง", cost: report.cancelledPaid }] : []),
    ...(report.countWaste > 0 ? [{ key: "countWaste", label: "ของเสียที่พบตอนนับ", hint: null, cost: report.countWaste }] : []),
    { key: "shortUnknown", label: "ขาดตอนนับ ไม่ทราบสาเหตุ", hint: report.deducting ? null : "เริ่มคิดเมื่อเปิดตัดยอดจากการขาย", cost: report.shortUnknown },
  ];
  return { lines, total: Math.round(lines.reduce((sum, line) => sum + line.cost, 0) * 100) / 100 };
}

/** ใครใช้เองเท่าไร (เจ้าของ/แอดมินเท่านั้น) */
export interface OwnUseReport {
  people: Array<{
    userId: string;
    name: string;
    kind: "owner" | "staff";
    menus: number;
    picks: number;
    cost: number;
    top: { name: string; options: string[]; qty: number; unit: string; kind: "menu" | "ingredient" } | null;
  }>;
  forgotten: number;
  entries: Array<{
    id: string;
    userId: string;
    kind: "menu" | "ingredient";
    name: string;
    options: string[];
    quantity: number;
    unit: string;
    ownCup: boolean;
    hasRecipe: boolean;
    cost: number;
    note: string | null;
    createdAt: string;
    createdBy: string;
  }>;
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
export function usageDaysDone(status: Pick<UsageStatus, "enabled" | "startedAt" | "endedAt">, now: Date): number {
  if (!status.startedAt) return 0;
  const end = status.enabled || !status.endedAt ? now.getTime() : Date.parse(status.endedAt);
  return Math.max(0, Math.floor((end - Date.parse(status.startedAt)) / DAY_MS));
}

export type UsageRange = "today" | "7d" | "month" | "all" | "custom";

export function parseUsageRange(value: unknown): UsageRange {
  return value === "today" || value === "7d" || value === "month" || value === "custom" ? value : "all";
}

export interface UsageRangeBounds {
  todayStart: string;
  monthStart: string;
  /** เลือกวันเอง: ต้นวันแรก ถึงต้นวันถัดจากวันสุดท้าย */
  custom: { from: string; toExclusive: string } | null;
}

/** ช่วงเวลาที่เลือก · ตั้งแต่เริ่มจด = เริ่มเมื่อเปิดสวิตช์ · null = ยังไม่มีอะไรให้ดู */
export function reportWindow(
  range: UsageRange,
  status: Pick<UsageStatus, "startedAt">,
  bounds: UsageRangeBounds,
  now: Date,
): { from: string; to: string } | null {
  const today = Date.parse(bounds.todayStart);
  const started = status.startedAt ? Date.parse(status.startedAt) : NaN;
  const from =
    range === "today"
      ? today
      : range === "7d"
        ? today - 6 * DAY_MS
        : range === "month"
          ? Date.parse(bounds.monthStart)
          : range === "custom" && bounds.custom
            ? Date.parse(bounds.custom.from)
            : started;
  const to = range === "custom" && bounds.custom ? Math.min(now.getTime(), Date.parse(bounds.custom.toExclusive)) : now.getTime();
  return from < to ? { from: new Date(from).toISOString(), to: new Date(to).toISOString() } : null;
}

/** ตัดช่วงให้อยู่ในช่วงที่จดจริง (บิลก่อนเปิดสวิตช์ไม่ได้จด จะกลายเป็น "ตกหล่น" ปลอม) */
export function clampToRecording(
  window: { from: string; to: string } | null,
  status: Pick<UsageStatus, "enabled" | "startedAt" | "endedAt">,
): { from: string; to: string } | null {
  if (!window || !status.startedAt) return null;
  const from = Math.max(Date.parse(window.from), Date.parse(status.startedAt));
  const to = status.enabled || !status.endedAt ? Date.parse(window.to) : Math.min(Date.parse(window.to), Date.parse(status.endedAt));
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
