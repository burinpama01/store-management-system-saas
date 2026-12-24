import { describe, expect, it } from "vitest";
import { soldUnitCost, typicalOptions, typicalPlate, type CostOptionGroup } from "@/modules/costing/typical-options";
import type { RecipeLine } from "@/modules/costing/types";

const opt = (id: string, priceAdjustment = 0, isDefault = false, isActive = true) => ({ id, name: id, priceAdjustment, isDefault, isActive });
const group = (name: string, options: CostOptionGroup["options"], isRequired = true, minSelections = isRequired ? 1 : 0): CostOptionGroup => ({
  name,
  options,
  isRequired,
  minSelections,
});
const line = (ingredientId: string, quantity: number, modifierOptionId: string | null = null, variantId: string | null = null): RecipeLine => ({
  id: `${ingredientId}-${modifierOptionId}-${variantId}`,
  productId: "p",
  variantId,
  modifierOptionId,
  ingredientId,
  quantity,
});
const baht = (price: number) => ({ purchasePrice: price, usagePerPurchase: 1, yieldPct: 100 });
const ingredients = new Map([
  ["sauce", baht(10)],
  ["chicken", baht(20)],
  ["pork", baht(35)],
  ["egg", baht(5)],
]);

describe("typicalOptions", () => {
  it("ใช้ตัวเลือกเริ่มต้นก่อน แม้บวกราคามากกว่า", () => {
    expect(typicalOptions([group("เนื้อ", [opt("chicken"), opt("pork", 10, true)])]).map((o) => o.id)).toEqual(["pork"]);
  });
  it("ไม่ได้ตั้งค่าเริ่มต้น → ตัวที่บวกราคาน้อยสุด ลำดับบนสุด", () => {
    expect(typicalOptions([group("นม", [opt("oat", 5), opt("fresh"), opt("skim")])]).map((o) => o.id)).toEqual(["fresh"]);
  });
  it("ข้ามกลุ่มที่ไม่บังคับและตัวเลือกที่ปิดอยู่ และเลือกครบตามขั้นต่ำ", () => {
    const groups = [
      group("ท็อปปิ้ง", [opt("whip", 10, true)], false),
      group("เนื้อ", [opt("off", 0, true, false), opt("chicken")]),
      group("ผัก", [opt("a"), opt("b"), opt("c")], false, 2),
    ];
    expect(typicalOptions(groups).map((o) => o.id)).toEqual(["chicken", "a", "b"]);
  });
});

describe("typicalPlate", () => {
  const steak = {
    id: "p",
    basePrice: 89,
    modifierGroups: [group("เนื้อ", [opt("ไก่", 0, true), opt("หมู", 10)]), group("เพิ่ม", [opt("ไข่", 10)], false)],
  };
  const lines = [line("sauce", 1), line("chicken", 1, "ไก่"), line("pork", 1, "หมู"), line("egg", 1, "ไข่")];

  it("รวมวัตถุดิบของตัวเลือกมาตรฐาน และบอกช่วงต้นทุนของตัวเลือกบังคับ", () => {
    expect(typicalPlate(steak, lines, ingredients)).toEqual({
      optionIds: ["ไก่"],
      price: 89,
      ingredientCost: 30,
      labels: ["ไก่"],
      range: { min: 30, max: 45 },
    });
  });
  it("เมนูที่ไม่มีสูตรหลักแต่มีสูตรใต้ตัวเลือกบังคับ ไม่ว่างอีกต่อไป", () => {
    expect(typicalPlate(steak, lines.slice(1), ingredients).ingredientCost).toBe(20);
  });
  it("ราคารวมราคาบวกของตัวเลือกมาตรฐาน", () => {
    const iced = { id: "p", basePrice: 40, modifierGroups: [group("ประเภท", [opt("เย็น", 5), opt("ปั่น", 15)])] };
    expect(typicalPlate(iced, [line("sauce", 1)], ingredients)).toMatchObject({ price: 45, labels: ["เย็น"], ingredientCost: 10, range: null });
  });
  it("กลุ่มที่ต้องเลือก 2 อย่าง: ช่วงต้นทุนรวม 2 ตัวถูกสุด/แพงสุด ไม่นับตัวที่ปิดอยู่", () => {
    const pick2 = { id: "p", basePrice: 50, modifierGroups: [group("หน้า", [opt("a"), opt("b"), opt("c"), opt("off", 0, true, false)], true, 2)] };
    const toppings = [line("egg", 1, "a"), line("chicken", 1, "b"), line("pork", 1, "c"), line("pork", 9, "off")];
    expect(typicalPlate(pick2, toppings, ingredients)).toMatchObject({ optionIds: ["a", "b"], ingredientCost: 25, range: { min: 25, max: 55 } });
  });
  it("ไม่มีตัวเลือก = เหมือนสูตรหลักเดิม และบรรทัดของ variant ไม่ถูกนับ", () => {
    const plain = { id: "p", basePrice: 50, modifierGroups: [] };
    expect(typicalPlate(plain, [line("sauce", 1), line("pork", 1, null, "v")], ingredients)).toMatchObject({ price: 50, ingredientCost: 10, range: null });
  });
  it("ไม่มีสูตร หรือมีแค่สูตรของตัวเลือกไม่บังคับ → null", () => {
    expect(typicalPlate(steak, [], ingredients).ingredientCost).toBeNull();
    expect(typicalPlate(steak, [line("egg", 1, "ไข่")], ingredients).ingredientCost).toBeNull();
  });
});

describe("soldUnitCost", () => {
  it("รู้ต้นทุนครบทุกบรรทัด → เฉลี่ยจากที่ขายจริง", () => {
    expect(soldUnitCost({ qty: 4, revenue: 200, cost: 60, costedRevenue: 200 }, 10)).toBe(15);
  });
  it("รู้ไม่ครบ ไม่มีบันทึก หรือเป็น 0 → ใช้ค่ามาตรฐาน", () => {
    expect(soldUnitCost({ qty: 4, revenue: 200, cost: 30, costedRevenue: 100 }, 10)).toBe(10);
    expect(soldUnitCost({ qty: 4, revenue: 200, cost: null, costedRevenue: 0 }, 10)).toBe(10);
    expect(soldUnitCost({ qty: 4, revenue: 200, cost: 0, costedRevenue: 200 }, null)).toBeNull();
  });
});
