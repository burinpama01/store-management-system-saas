import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changeSize, changeBillUnit, chooseTarget, emptyBillLine, linesFromScan, pickKnownSize, toPurchaseLine, type FormIngredient } from "@/modules/purchasing/bill-draft";
import { buildBillMemory, knownSizes, rememberedPack, type RememberedLine } from "@/modules/purchasing/bill-match";
import type { ScannedBillDraft } from "@/modules/purchasing/bill-scan";
import { packFromSize, parseSize, sizeUnitsFor, sizeWarning, unitWithSize, unitWithoutSize } from "@/modules/purchasing/bill-units";

const milk: FormIngredient = { id: "m", name: "นม", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000 };
const milkOddName: FormIngredient = { ...milk, id: "m2", purchaseUnit: "แกลลอน", usagePerPurchase: 2000 };
const beans: FormIngredient = { id: "b", name: "เมล็ดคั่วเข้ม", purchaseUnit: "ถุง", usageUnit: "กรัม", usagePerPurchase: 500 };
const cup: FormIngredient = { id: "c", name: "แก้วพลาสติก", purchaseUnit: "แถว", usageUnit: "ใบ", usagePerPurchase: 50 };
const all = new Map([milk, milkOddName, beans, cup].map((i) => [i.id, i]));
const empty = buildBillMemory([]);

describe("แปลงขนาดบนขวด", () => {
  it.each([
    [2, "ลิตร", milk, 2],
    [830, "มล.", milk, 0.83],
    [0.83, "ลิตร", milk, 0.83],
    [355, "มล.", milk, 0.355],
    [2, "ลิตร", milkOddName, 1],
    [1, "กก.", beans, 2],
    [250, "กรัม", beans, 0.5],
    [1.1, "กก.", beans, 2.2],
  ] as const)("%s %s ของ $name", (size, unit, ingredient, pack) => {
    expect(packFromSize(size, unit, ingredient)).toBe(pack);
  });
  it("มล. กับลิตร และกรัมกับ กก. ได้ผลเท่ากัน", () => {
    for (const ml of [1, 33, 180, 333, 750, 946, 1999]) expect(packFromSize(ml, "มล.", milk)).toBe(packFromSize(ml / 1000, "ลิตร", milk));
    for (const g of [1, 7, 454, 999]) expect(packFromSize(g, "กรัม", beans)).toBe(packFromSize(g / 1000, "กก.", beans));
  });
  it("ข้ามชนิดและของนับชิ้นแปลงไม่ได้", () => {
    expect(packFromSize(500, "มล.", beans)).toBeNull();
    expect(packFromSize(500, "กรัม", milk)).toBeNull();
    expect(packFromSize(1, "ลิตร", cup)).toBeNull();
    expect(packFromSize(0, "มล.", milk)).toBeNull();
    expect(sizeUnitsFor(milk)).toEqual(["มล.", "ลิตร"]);
    expect(sizeUnitsFor(beans)).toEqual(["กรัม", "กก."]);
    expect(sizeUnitsFor(cup)).toEqual([]);
  });
  it("หน่วยใช้เป็นช้อนแต่หน่วยซื้อเป็นลิตร คิดจากหน่วยซื้อ", () => {
    expect(packFromSize(750, "มล.", { purchaseUnit: "ลิตร", usageUnit: "ช็อต", usagePerPurchase: 33 })).toBe(0.75);
  });
  it.each([
    ["นมจืด 830 มล.", 830, "มล."],
    ["MEIJI MILK 2L", 2, "ลิตร"],
    ["นมข้น 1.5 ลิตร", 1.5, "ลิตร"],
    ["ผงโกโก้ 500g", 500, "กรัม"],
    ["น้ำตาล 1กก.", 1, "กก."],
    ["แพ็ก 6x180ml", 180, "มล."],
  ])("อ่านขนาดจาก %s", (text, size, unit) => {
    expect(parseSize(text)).toEqual({ size, unit });
  });
  it.each(["แก้ว 16 ออนซ์", "นม 2 ลัง", "ไข่ 30 ฟอง", "", "7up 1 lid"])("ไม่เดาขนาดจาก %s", (text) => expect(parseSize(text)).toBeNull());
  it("ชื่อหน่วยกับขนาด", () => {
    expect(unitWithSize("ขวด", 2, "ลิตร")).toBe("ขวด 2 ลิตร");
    expect(unitWithSize("ขวด 2 ลิตร", 830, "มล.")).toBe("ขวด 830 มล.");
    expect(unitWithSize("", 830, "มล.")).toBe("ชิ้น 830 มล.");
    expect(unitWithoutSize("ขวด 2 ลิตร")).toBe("ขวด");
    expect(unitWithoutSize("ลัง 12")).toBe("ลัง 12");
  });
  it("เตือนตัวเลขผิดหน่วย", () => {
    expect(sizeWarning(2000, "ลิตร")).toContain("มล.");
    expect(sizeWarning(2, "มล.")).toContain("ลิตร");
    expect(sizeWarning(830, "มล.")).toBeNull();
    expect(sizeWarning(2, "ลิตร")).toBeNull();
    expect(sizeWarning(NaN, "ลิตร")).toBeNull();
  });
  it("แอปกับเว็บใช้ไฟล์เดียวกันทุกตัวอักษร", () => {
    expect(readFileSync("mobile/pos-native/src/domain/bill-units.ts", "utf8")).toBe(readFileSync("src/modules/purchasing/bill-units.ts", "utf8"));
  });
});

describe("บรรทัดบิลกับขนาด", () => {
  const line = { ...emptyBillLine(), target: "i:m", rawName: "นม", qty: "1", lineTotal: "100", billUnit: "ขวด", packSize: "" };
  it("ขวด 2 ลิตร 100 บาท = 2 ลิตร ตกลิตรละ 50 และจำชื่อหน่วยพร้อมขนาด", () => {
    const sized = changeSize(line, "2000", "มล.", all);
    expect(toPurchaseLine(sized, all)).toMatchObject({ qty: 2, unitPrice: 50, packSize: 2, billQty: 1, billUnit: "ขวด 2000 มล.", unitLabel: "ลิตร" });
    expect(toPurchaseLine(changeSize({ ...line, qty: "3" }, "0.83", "ลิตร", all), all)).toMatchObject({ qty: 2.49, packSize: 0.83 });
  });
  it("ลบขนาดแล้วต้องใส่ใหม่ ไม่ใช้ค่าเก่า และกรอกเป็นหน่วยซื้อตรง ๆ ได้", () => {
    expect(changeSize(changeSize(line, "2", "ลิตร", all), "", "ลิตร", all).packSize).toBe("");
    expect(changeSize(changeSize(line, "2", "ลิตร", all), "1.5", "", all)).toMatchObject({ packSize: "1.5", size: "", sizeUnit: "" });
  });
  it("พิมพ์ชื่อหน่วยหลังใส่ขนาด ขนาดไม่หาย", () => {
    expect(changeBillUnit(changeSize({ ...line, billUnit: "" }, "830", "มล.", all), "กล่อง", null, all, empty)).toMatchObject({ billUnit: "กล่อง", packSize: "0.83", size: "830", sizeUnit: "มล." });
  });
  it("เลือกวัตถุดิบแล้วเติมขนาดจากชื่อบนบิล", () => {
    expect(chooseTarget({ ...line, target: "", rawName: "นมจืด 830 มล.", billUnit: "ขวด" }, "i:m", null, all, empty)).toMatchObject({ packSize: "0.83", size: "830", sizeUnit: "มล.", billUnit: "ขวด" });
    expect(chooseTarget({ ...line, target: "", rawName: "เมล็ด 500 มล.", billUnit: "ถุง" }, "i:b", null, all, empty)).toMatchObject({ packSize: "1" });
  });

  const remembered: RememberedLine[] = [
    { supplierName: "แม็คโคร", rawName: "นม", ingredientId: "m", categoryId: null, packSize: 2, billUnit: "ขวด 2 ลิตร" },
    { supplierName: "โลตัส", rawName: "นม ฟาร์ม", ingredientId: "m", categoryId: null, packSize: 0.83, billUnit: "ขวด 830 มล." },
    { supplierName: "ร้านส่ง", rawName: "นม", ingredientId: "m", categoryId: null, packSize: 2, billUnit: "ขวด 2 ลิตร" },
    { supplierName: "ร้านส่ง", rawName: "นม", ingredientId: "m", categoryId: null, packSize: 1, billUnit: "ลิตร" },
  ];
  it("เลือกขนาดที่เคยซื้อได้ ไม่ซ้ำกัน", () => {
    const sizes = knownSizes(remembered, "m");
    expect(sizes).toEqual([{ billUnit: "ขวด 2 ลิตร", packSize: 2 }, { billUnit: "ขวด 830 มล.", packSize: 0.83 }]);
    expect(toPurchaseLine(pickKnownSize(line, sizes[1]), all)).toMatchObject({ packSize: 0.83, billUnit: "ขวด 830 มล." });
  });
  it("จำต่อผู้ขาย: บิลบอกแค่ขวดใช้ขนาดเดิม บอกขนาดใหม่ไม่ใช้ของเดิม", () => {
    const memory = buildBillMemory(remembered);
    expect(rememberedPack(memory, "แม็คโคร", "นม", "m", "ขวด")?.packSize).toBe(2);
    expect(rememberedPack(memory, "แม็คโคร", "นม", "m", "ขวด 1 ลิตร")).toBeNull();
    expect(rememberedPack(memory, "แม็คโคร", "นม", "m", "กล่อง")).toBeNull();
  });
  it("บิลรวมใบเดียว: แก้ว นม และน้ำยาล้างจาน แยกถูกทุกบรรทัด และบรรทัดที่จับคู่ไม่ได้ยังอยู่", () => {
    const scanned = (rawName: string, unit: string | null, lineTotal: number, match: ScannedBillDraft["lines"][number]["match"]) => ({ rawName, qty: 1, unit, unitPrice: lineTotal, lineTotal, match, issue: false });
    const draft = {
      supplierLabel: null,
      lines: [
        scanned("แก้ว 16oz", "แถว", 65, { kind: "ingredient", id: "c", via: "name" }),
        scanned("นมจืด 2 ลิตร", "ขวด", 100, { kind: "ingredient", id: "m", via: "name" }),
        scanned("น้ำยาล้างจาน", null, 35, { kind: "category", id: "cat", via: "history" }),
        scanned("อ่านไม่ออก", null, 20, { kind: "none" }),
      ],
    } as unknown as ScannedBillDraft;
    const lines = linesFromScan(draft, all, empty);
    expect(lines.map((l) => [l.target, l.packSize])).toEqual([["i:c", "1"], ["i:m", "2"], ["c:cat", "1"], ["", "1"]]);
    expect(toPurchaseLine(lines[1], all)).toMatchObject({ qty: 2, billUnit: "ขวด 2 ลิตร" });
  });
  it("ชั่งขาย: บิลเป็นกรัม หน่วยซื้อเป็นถุง 500 กรัม", () => {
    const draft = { supplierLabel: null, lines: [{ rawName: "เมล็ดกาแฟ", qty: 750, unit: "กรัม", unitPrice: null, lineTotal: 300, match: { kind: "ingredient", id: "b", via: "name" }, issue: false }] } as unknown as ScannedBillDraft;
    expect(toPurchaseLine(linesFromScan(draft, all, empty)[0], all)).toMatchObject({ billQty: 750, qty: 1.5 });
  });
});
