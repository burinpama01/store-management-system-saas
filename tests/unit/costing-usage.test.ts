import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ingredientUnitCost, optionExtraCost, plateIngredientCost, recipeLinesFor } from "@/modules/costing/math";
import { typicalPlate } from "@/modules/costing/typical-options";
import type { Ingredient, RecipeLine } from "@/modules/costing/types";
import { clampToRecording, parseUsageRange, purchaseEquivalent, reportWindow, usageDaysDone, usageReadiness, wasteLines, type WasteReport } from "@/modules/costing/usage";

let seq = 0;
const line = (ingredientId: string, quantity: number, modifierOptionId: string | null = null, replacesIngredientId: string | null = null): RecipeLine => ({
  id: `l${seq++}`,
  productId: "latte",
  variantId: null,
  modifierOptionId,
  ingredientId,
  quantity,
  replacesIngredientId,
});
const LINES = [
  line("milk", 150),
  line("pcup", 1, "hot"),
  line("hlid", 1, "hot"),
  line("cup", 1, "iced"),
  line("flat", 1, "iced"),
  line("cup", 1, "blend"),
  line("dome", 1, "blend"),
  line("dome", 1, "whip", "flat"),
];
const used = (lines: RecipeLine[], options: string[]) =>
  recipeLinesFor(lines, "latte", null, options)
    .map((l) => `${l.ingredientId}${l.quantity}`)
    .sort()
    .join(" ");

describe("ใช้แทน — ฝา 1 ฝาต่อแก้วเสมอ (ชุดเดียวกับ supabase/tests/008)", () => {
  it.each([
    [["hot"], "hlid1 milk150 pcup1"],
    [["hot", "whip"], "hlid1 milk150 pcup1"],
    [["iced"], "cup1 flat1 milk150"],
    [["iced", "whip"], "cup1 dome1 milk150"],
    [["blend"], "cup1 dome1 milk150"],
    [["blend", "whip"], "cup1 dome1 milk150"],
  ])("%j", (options, expected) => {
    expect(used(LINES, options)).toBe(expected);
  });

  it("แทนต่อกันเป็นทอด และของเดียวกันจากหลายตัวเลือกนับครั้งเดียว", () => {
    const chain = [line("hlid", 1), line("flat", 1, "iced", "hlid"), line("dome", 1, "whip", "flat")];
    expect(used(chain, ["whip", "iced"])).toBe("dome1");
    expect(used(chain, ["whip"])).toBe("hlid1");
    const twice = [line("flat", 1), line("dome", 1, "blend", "flat"), line("dome", 2, "whip", "flat")];
    expect(used(twice, ["blend", "whip"])).toBe("dome2");
  });

  it("วนแทนกันเองไม่ค้าง", () => {
    expect(used([line("a", 1), line("b", 1, "x", "a"), line("a", 1, "y", "b")], ["x", "y"])).toBe("");
  });

  it("ต้นทุนเพิ่มของตัวเลือกหักของที่ถูกแทน และช่วงต้นทุนมาตรฐานใช้กติกาเดียวกัน", () => {
    const price = (purchasePrice: number) => ({ purchasePrice, usagePerPurchase: 1, yieldPct: 100 });
    const ingredients = new Map([["milk", price(0.1)], ["pcup", price(2)], ["hlid", price(1)], ["cup", price(1.5)], ["flat", price(1)], ["dome", price(1.25)]]);
    expect(optionExtraCost(LINES, ingredients, "latte", "whip", ["iced"])).toBeCloseTo(0.25);
    expect(plateIngredientCost(LINES, ingredients, "latte", null, ["iced", "whip"])).toBeCloseTo(17.75);
    const option = (id: string, isDefault = false) => ({ id, name: id, priceAdjustment: 0, isDefault });
    const plate = typicalPlate(
      { id: "latte", basePrice: 60, modifierGroups: [{ name: "ประเภท", isRequired: true, minSelections: 1, options: [option("hot"), option("iced", true), option("blend")] }] },
      LINES,
      ingredients,
    );
    expect(plate.ingredientCost).toBeCloseTo(17.5);
    expect(plate.range).toEqual({ min: 17.5, max: 18 });
  });
});

describe("รอบจด 7 วัน", () => {
  const now = new Date("2027-01-10T05:00:00Z");
  const on = { enabled: true, startedAt: "2027-01-08T04:00:00Z", endedAt: null };

  it("นับวันเต็ม และหยุดนับเมื่อปิด", () => {
    expect(usageDaysDone(on, now)).toBe(2);
    expect(usageDaysDone({ enabled: false, startedAt: on.startedAt, endedAt: "2027-01-09T05:00:00Z" }, now)).toBe(1);
    expect(usageDaysDone({ enabled: false, startedAt: null, endedAt: null }, now)).toBe(0);
  });

  const bounds = { todayStart: "2027-01-09T17:00:00Z", monthStart: "2026-12-31T17:00:00Z", custom: { from: "2027-01-08T17:00:00Z", toExclusive: "2027-01-09T17:00:00Z" } };
  const usageWindow = (range: Parameters<typeof reportWindow>[0], status: Parameters<typeof clampToRecording>[1]) => clampToRecording(reportWindow(range, status, bounds, now), status);

  it("รายงานการใช้ไม่ย้อนก่อนวันเปิดสวิตช์ และไม่นับบิลหลังปิด", () => {
    expect(usageWindow("all", on)?.from).toBe("2027-01-08T04:00:00.000Z");
    expect(usageWindow("7d", on)?.from).toBe("2027-01-08T04:00:00.000Z");
    expect(usageWindow("month", on)?.from).toBe("2027-01-08T04:00:00.000Z");
    expect(usageWindow("today", on)?.from).toBe("2027-01-09T17:00:00.000Z");
    const off = { enabled: false, startedAt: on.startedAt, endedAt: "2027-01-09T05:00:00Z" };
    expect(usageWindow("all", off)?.to).toBe("2027-01-09T05:00:00.000Z");
    expect(usageWindow("today", off)).toBeNull();
    expect(usageWindow("all", { enabled: false, startedAt: null, endedAt: null })).toBeNull();
    expect(parseUsageRange("x")).toBe("all");
  });

  it("ของเสียและใช้เองดูย้อนได้เต็มช่วงที่เลือก แม้เริ่มจดรอบใหม่ทีหลัง", () => {
    expect(reportWindow("month", on, bounds, now)?.from).toBe("2026-12-31T17:00:00.000Z");
    expect(reportWindow("custom", on, bounds, now)).toEqual({ from: "2027-01-08T17:00:00.000Z", to: "2027-01-09T17:00:00.000Z" });
    expect(reportWindow("custom", on, { ...bounds, custom: { from: "2027-01-09T17:00:00Z", toExclusive: "2027-01-10T17:00:00Z" } }, now)?.to).toBe(now.toISOString());
  });

  it("เทียบเป็นแถว", () => {
    const row = { usagePerPurchase: 50, purchaseUnit: "แถว", usageUnit: "ใบ" };
    expect(purchaseEquivalent(125, row)).toBe("2 แถว 25 ใบ");
    expect(purchaseEquivalent(100, row)).toBe("2 แถว");
    expect(purchaseEquivalent(49, row)).toBeNull();
    expect(purchaseEquivalent(99.999, row)).toBe("2 แถว");
  });
});

describe("ความพร้อมก่อนเริ่มจด", () => {
  const ingredient = (id: string, name: string, extra: Partial<Ingredient> = {}): Ingredient => ({
    id, name, storeId: "s", purchaseUnit: "แถว", usageUnit: "ใบ", usagePerPurchase: 50, purchasePrice: 50, yieldPct: 100, isActive: true, category: null, ...extra,
  });
  const group = { name: "ประเภท", isRequired: true, minSelections: 1, options: [{ id: "hot", name: "ร้อน" }, { id: "iced", name: "เย็น" }, { id: "blend", name: "ปั่น" }] };
  const base = {
    products: [{ id: "latte", name: "ลาเต้", stationId: "bar", modifierGroups: [group] }],
    stations: [{ id: "bar", name: "บาร์", side: "bar" as const }],
    ingredients: [ingredient("milk", "นม"), ingredient("pcup", "แก้วกระดาษ"), ingredient("hlid", "ฝาร้อน"), ingredient("cup", "แก้วพลาสติก"), ingredient("flat", "ฝาเรียบ"), ingredient("dome", "ฝาโดม")],
    recipeLines: LINES,
    productSettings: [],
  };

  it("ครบแล้ว = ไม่มีรายการเตือน", () => {
    expect(usageReadiness(base)).toEqual([]);
  });

  it("จับได้ทุกเรื่องที่ทำให้ตัวเลขผิด", () => {
    const items = usageReadiness({
      ...base,
      products: [...base.products, { id: "tea", name: "ชา", stationId: null, modifierGroups: [] }],
      stations: [{ id: "bar", name: "บาร์", side: null }],
      ingredients: base.ingredients.map((i) => (i.id === "cup" ? { ...i, purchaseUnit: "ลัง", usagePerPurchase: 1000 } : i.id === "milk" ? { ...i, isActive: false } : i)),
      recipeLines: LINES.filter((l) => l.modifierOptionId !== "blend"),
      productSettings: [{ productId: "latte", packagingCost: 3, targetFoodCostPct: null }],
    });
    expect(Object.fromEntries(items.map((i) => [i.key, i.names]))).toEqual({
      noRecipe: ["ชา"],
      stationSide: ["ลาเต้", "ชา"],
      optionPackaging: ["ลาเต้ (ปั่น)"],
      packagingCostTwice: ["ลาเต้"],
      largePack: ["แก้วพลาสติก (ลังละ 1,000 ใบ)"],
      inactiveIngredient: ["นม"],
    });
  });
});

describe("migration จดการใช้ — จดอย่างเดียว ขายไม่ล้ม", () => {
  const sql = readFileSync("supabase/migrations/20270103120000_ingredient_usage_recording.sql", "utf8");
  const code = sql.replace(/--.*$/gm, "");

  it("ปิดเป็นค่าเริ่มต้น และไม่แตะยอดคลัง", () => {
    expect(code).toContain("recipe_stock_mode text not null default 'off'");
    expect(code).toContain("check (recipe_stock_mode in ('off', 'record'))");
    expect(code).not.toMatch(/ingredient_stock|ingredient_movements/);
  });

  it("trigger ห่อ exception แล้วลง log · ฟังก์ชันภายในเรียกจากเว็บไม่ได้", () => {
    expect(code.match(/exception when others then\s+raise warning/g)).toHaveLength(2);
    for (const fn of ["ingredient_usage_reverse(uuid, numeric, text)", "costing_recipe_lines(uuid, uuid, uuid[])", "ingredient_usage_order_item_after()"]) {
      expect(code).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`);
    }
    expect(code).toContain("revoke all on public.ingredient_usage from anon, authenticated;");
  });

  it("แอ็กชันของหน้าผ่านด่านและทิ้ง log ทุกตัว", () => {
    const actions = readFileSync("src/app/(dashboard)/costing/usage-actions.ts", "utf8");
    const exported = actions.match(/export async function \w+/g) ?? [];
    expect(exported).toHaveLength(2);
    expect(actions.match(/await getInventoryAccess\(\)/g)).toHaveLength(2);
    expect(actions.match(/await logUsage\(/g)).toHaveLength(2);
  });
});

describe("ของเสียเป็นบาท", () => {
  const empty: WasteReport = {
    ownOwner: { count: 0, cost: 0 }, ownStaff: { count: 0, cost: 0 }, ownForgotten: 0, cancelledMade: 0, cancelledPaid: 0,
    countWaste: 0, shortUnknown: 0, billPending: 0, deducting: true, ownQty: {}, shortTop: [],
  };
  it("แยกบรรทัดตามสาเหตุ รวมครั้งเดียว และบิลที่ยังไม่ลงไม่ใช่ของเสีย", () => {
    const { lines, total } = wasteLines({ ...empty, ownOwner: { count: 1, cost: 10 }, ownStaff: { count: 12, cost: 120.5 }, ownForgotten: 8, cancelledMade: 20, shortUnknown: 30, billPending: 500 });
    expect(lines.map((l) => [l.key, l.cost])).toEqual([["ownStaff", 120.5], ["ownOwner", 10], ["ownForgotten", 8], ["cancelledMade", 20], ["shortUnknown", 30]]);
    expect(total).toBe(188.5);
  });
  it("สามบรรทัดหลักขึ้นเสมอ และบอกว่าของขาดยังคิดไม่ได้ถ้ายังไม่ตัดยอด", () => {
    const { lines, total } = wasteLines({ ...empty, deducting: false });
    expect(lines.map((l) => l.key)).toEqual(["ownStaff", "ownOwner", "cancelledMade", "shortUnknown"]);
    expect(lines[3].hint).toContain("เริ่มคิดเมื่อเปิดตัดยอด");
    expect(total).toBe(0);
  });
});

describe("ต้นทุนเฉลี่ยเมื่อซื้อหลายทาง", () => {
  const cup = { purchasePrice: 134.5, usagePerPurchase: 50, yieldPct: 100 };
  it("มีต้นทุนเฉลี่ยใช้ค่าเฉลี่ย ไม่มีใช้ราคาซื้อล่าสุด", () => {
    expect(ingredientUnitCost(cup)).toBeCloseTo(2.69);
    expect(ingredientUnitCost({ ...cup, avgUnitCost: 1.995 })).toBeCloseTo(1.995);
    expect(ingredientUnitCost({ ...cup, yieldPct: 95, avgUnitCost: 1.9 })).toBeCloseTo(2);
    expect(ingredientUnitCost({ ...cup, avgUnitCost: 0 })).toBeCloseTo(2.69);
  });
});
