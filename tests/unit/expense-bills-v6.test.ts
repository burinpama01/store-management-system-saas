import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  billCostFactor,
  changeBillUnit,
  checkBillLines,
  chooseTarget,
  countRepeatedLines,
  emptyBillLine,
  isPriceJump,
  linesFromScan,
  mergeScannedLines,
  newPurchasePrices,
  suggestLine,
  toPurchaseLine,
  type FormIngredient,
} from "@/modules/purchasing/bill-draft";
import { buildBillMemory, dedupeRemembered, isDifferentSupplier, matchLine, normalizeUnit, type RememberedLine } from "@/modules/purchasing/bill-match";
import type { ScannedBillDraft } from "@/modules/purchasing/bill-scan";
import { photoRequired, validateBill } from "@/modules/purchasing/validate";
import type { PurchaseBillInput } from "@/modules/purchasing/types";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const MILK = "11111111-1111-4111-8111-111111111111";
const OAT = "22222222-2222-4222-8222-222222222222";
const ings = new Map<string, FormIngredient>([
  [MILK, { id: MILK, name: "นม", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000 }],
  [OAT, { id: OAT, name: "นมโอ๊ต", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000 }],
]);
const ids = new Set(ings.keys());
const past = (over: Partial<RememberedLine>): RememberedLine => ({
  supplierName: "แม็คโคร", rawName: "MILK A", ingredientId: MILK, categoryId: null, packSize: 12, billUnit: "ลัง", ...over,
});
const match = (name: string, supplier: string | null, lines: RememberedLine[]) =>
  matchLine(name, supplier, buildBillMemory(lines), [...ings.values()], ids, new Set());

describe("v6 จำชื่อแยกตามผู้ขาย", () => {
  it("ผู้ขายเดิมชื่อเดิม = เติมให้ · ผู้ขายอื่น = เสนอเท่านั้น", () => {
    expect(match("milk a", "แม็คโคร", [past({})])).toEqual({ kind: "ingredient", id: MILK, via: "history" });
    expect(match("milk a", "โลตัส", [past({})])).toEqual({ kind: "ingredient", id: MILK, via: "other_supplier" });
    expect(match("milk a", null, [past({})])).toMatchObject({ via: "other_supplier" });
  });
  it("ชื่อเดียวกันจากคนละผู้ขาย เป็นคนละวัตถุดิบได้", () => {
    const lines = [past({ supplierName: "โลตัส", ingredientId: OAT }), past({})];
    expect(match("milk a", "แม็คโคร", lines)).toMatchObject({ id: MILK, via: "history" });
    expect(match("milk a", "โลตัส", lines)).toMatchObject({ id: OAT, via: "history" });
  });
  it("วัตถุดิบเดียวใช้หลายชื่อได้ และค่าที่แก้ล่าสุดชนะ", () => {
    expect(match("นมจืด 2L", "โลตัส", [past({ supplierName: "โลตัส", rawName: "นมจืด 2L" }), past({})])).toMatchObject({ id: MILK });
    expect(match("milk a", "แม็คโคร", [past({ ingredientId: OAT }), past({})])).toMatchObject({ id: OAT });
    expect(dedupeRemembered([past({ packSize: 6 }), past({ packSize: 12 })])).toEqual([past({ packSize: 6 })]);
  });
});

it("v6 บิลซ้ำ: ไม่เตือนเมื่อรู้แน่ว่าคนละผู้ขาย แต่ไม่รู้ชื่อยังเตือน", () => {
  expect(isDifferentSupplier("แม็คโคร", "โลตัส")).toBe(true);
  expect(isDifferentSupplier("แม็ค โคร", "แม็คโคร")).toBe(false);
  expect(isDifferentSupplier(null, "โลตัส")).toBe(false);
  expect(read("src/modules/purchasing/repository.ts")).toContain("(byAmount.data ?? []).some(sameSupplier)");
});

describe("v6 หน่วยบนบิล × ขนาดบรรจุ", () => {
  const memory = buildBillMemory([past({})]);
  it("หน่วยไม่ตรงและไม่เคยจำ → ต้องกรอกเอง ไม่เดาเป็น 1", () => {
    const l = chooseTarget({ ...emptyBillLine(), rawName: "ของใหม่", billUnit: "ลัง", qty: "1", lineTotal: "600" }, `i:${MILK}`, "แม็คโคร", ings, memory);
    expect(l.packSize).toBe("");
    expect(checkBillLines([l])).toContain("1 ลัง เท่ากับกี่หน่วยซื้อ");
  });
  it("ครั้งที่สองจำขนาดบรรจุของผู้ขายเดิม แต่ไม่ยืมของผู้ขายอื่น", () => {
    const typed = { ...emptyBillLine(), rawName: "MILK A" };
    expect(suggestLine(typed, "แม็คโคร", ings, new Set(), memory)).toMatchObject({ target: `i:${MILK}`, packSize: "12", billUnit: "ลัง", needsConfirm: false });
    expect(suggestLine({ ...typed, billUnit: "ลัง" }, "โลตัส", ings, new Set(), memory)).toMatchObject({ packSize: "", needsConfirm: true });
  });
  it("เปลี่ยนหน่วยบนบิลแล้วขนาดบรรจุเดิมต้องไม่ค้าง", () => {
    const l = suggestLine({ ...emptyBillLine(), rawName: "MILK A" }, "แม็คโคร", ings, new Set(), memory);
    expect(changeBillUnit(l, "แพ็ค", "แม็คโคร", ings, memory).packSize).toBe("");
    expect(changeBillUnit(l, "ลิตร", "แม็คโคร", ings, buildBillMemory([])).packSize).toBe("1");
  });
  it("1 ลัง 12 ลิตร 600 บาท → 12 ลิตร ลิตรละ 50", () => {
    const l = { ...emptyBillLine(), target: `i:${MILK}`, rawName: "MILK A", qty: "1", billUnit: "ลัง", packSize: "12", lineTotal: "600" };
    expect(toPurchaseLine(l, ings)).toMatchObject({ qty: 12, unitPrice: 50, lineTotal: 600, billQty: 1, billUnit: "ลัง", packSize: 12, unitLabel: "ลิตร" });
  });
  it("หน่วยเขียนต่างกันถือเป็นหน่วยเดียว", () => {
    expect(normalizeUnit("ก.ก.")).toBe(normalizeUnit("กิโลกรัม"));
    expect(normalizeUnit("L")).toBe(normalizeUnit("ลิตร"));
    expect(normalizeUnit("ลัง")).not.toBe(normalizeUnit("ขวด"));
  });
  it("ชื่อที่ระบบเสนอต้องกดยืนยันก่อนส่ง", () => {
    const l = { ...emptyBillLine(), target: `i:${MILK}`, qty: "1", lineTotal: "50", needsConfirm: true };
    expect(checkBillLines([l])).toContain("ถูกต้อง");
    expect(checkBillLines([{ ...l, needsConfirm: false }])).toBeNull();
  });
});

describe("v6 บิลหลายรูป", () => {
  const draft = (names: Array<[string, number]>): ScannedBillDraft =>
    ({
      supplierLabel: "แม็คโคร",
      lines: names.map(([rawName, lineTotal]) => ({ rawName, qty: 1, unit: null, unitPrice: null, lineTotal, match: { kind: "ingredient", id: MILK, via: "name" }, issue: false })),
    }) as unknown as ScannedBillDraft;
  it("ต่อบรรทัด ไม่เขียนทับ และไฮไลต์บรรทัดซ้ำโดยไม่ลบ", () => {
    const first = linesFromScan(draft([["a", 10], ["b", 20]]), ings, new Map());
    const second = linesFromScan(draft([["b", 20], ["c", 30]]), ings, new Map());
    const merged = mergeScannedLines(first, second);
    expect(merged.map((l) => l.rawName)).toEqual(["a", "b", "b", "c"]);
    expect(merged.map((l) => Boolean(l.issue))).toEqual([false, false, true, false]);
    expect(countRepeatedLines(first, second)).toBe(1);
    expect(mergeScannedLines([emptyBillLine()], first)).toEqual(first);
    expect(first[0].needsConfirm).toBe(true);
  });
});

describe("v6 ต้นทุนหลังส่วนลด/VAT", () => {
  const base = { subtotal: 600, discount: 40, vatAmount: 56 };
  it("เฉลี่ยตามยอดบรรทัด · ใบกำกับของร้านจด VAT ไม่นับ VAT เป็นต้นทุน", () => {
    const line = [{ ingredientId: MILK, qty: 12, lineTotal: 600 }];
    expect(newPurchasePrices(line, billCostFactor({ ...base, evidenceKind: "receipt" }, true)).get(MILK)).toBe(51.33);
    expect(newPurchasePrices(line, billCostFactor({ ...base, evidenceKind: "tax_invoice" }, false)).get(MILK)).toBe(51.33);
    expect(newPurchasePrices(line, billCostFactor({ ...base, evidenceKind: "tax_invoice" }, true)).get(MILK)).toBe(46.67);
  });
  it("เตือนเมื่อต่างเกิน 30% ทั้งขึ้นและลง ไม่เตือนถ้ายังไม่เคยมีราคา", () => {
    expect([isPriceJump(50, 66), isPriceJump(50, 34), isPriceJump(50, 65), isPriceJump(0, 99)]).toEqual([true, true, false, false]);
  });
});

describe("v6 กติการูป", () => {
  const bill: PurchaseBillInput = {
    supplierId: null, supplierName: null, billNo: null, billDate: "2026-12-24", evidenceKind: "handwritten", discount: 0, vatAmount: 0, total: 100,
    paymentStatus: "paid", paymentMethod: "cash", dueDate: null, note: null, source: "manual", imageIds: [],
    lines: [{ ingredientId: MILK, expenseCategoryId: null, rawName: "นม", qty: 2, unitLabel: "ลิตร", unitPrice: 50, lineTotal: 100 }],
  };
  it("โหมดแนบบิล: ไม่เกิน 100 ไม่ต้องมีรูป เกินแล้วต้องมีทุกชนิด · ปิดโหมด = กติกาเดิม", () => {
    expect(validateBill(bill, { expenseMode: true })).toHaveProperty("value");
    expect(validateBill(bill)).toHaveProperty("error");
    expect(photoRequired({ expenseMode: true, kind: "receipt", total: 100.01 })).toBe(true);
    expect(photoRequired({ expenseMode: false, kind: "receipt", total: 5000 })).toBe(false);
  });
  it("จำนวนต้องตรงกับ จำนวนบนบิล × ขนาดบรรจุ", () => {
    const line = { ...bill.lines[0], billQty: 1, packSize: 12 };
    expect(validateBill({ ...bill, lines: [line] }, { expenseMode: true })).toHaveProperty("error");
    expect(validateBill({ ...bill, lines: [{ ...line, qty: 12 }] }, { expenseMode: true })).toHaveProperty("value");
  });
});

describe("v6 ทางเข้าเดียว + การต่อสาย", () => {
  const actions = read("src/app/(dashboard)/costing/purchase-actions.ts");
  const accounting = read("src/app/(dashboard)/accounting/actions.ts");
  const sql = read("supabase/migrations/20270102120000_expense_bills_v6.sql");
  it("รายจ่ายวัตถุดิบลงตรงไม่ได้ทั้งหน้าเว็บและผู้ช่วย AI และลบรายการของบิลไม่ได้", () => {
    expect(accounting.indexOf("ingredientExpenseBlock(ctx")).toBeLessThan(accounting.indexOf("await createTransaction({"));
    expect(read("src/modules/ai-assistant/tools/accounting-tools-server.ts")).toContain("ingredientExpenseBlock(");
    expect(accounting.indexOf("await isPurchaseBillTransaction(id)")).toBeLessThan(accounting.indexOf("await deleteTransaction(id"));
  });
  it("ตรวจบิลซ้ำ/ราคากระโดดก่อนบันทึก และข้อความไม่เปิดเผยราคาเดิม", () => {
    // ทั้งบิลที่กรอกเองและบิลจากรายการออกไปซื้อผ่าน postBill ทางเดียว
    const post = actions.slice(actions.indexOf("async function postBill("), actions.indexOf("const MAX_BULK_APPROVE"));
    expect(post.indexOf("await reviewBill(")).toBeGreaterThan(-1);
    expect(post.indexOf("await reviewBill(")).toBeLessThan(post.indexOf("await post(bill)"));
    expect(post.match(/return postBill\(|await postBill\(/g)).toHaveLength(2);
    expect(actions).not.toMatch(/ต่างจากเดิมเกิน 30%[^`]*\$\{/);
  });
  it("migration: ปิดเป็นค่าเริ่มต้น สต็อกขึ้นกับสวิตช์เดิม และ void ไม่แตะสต็อกของบิลที่ไม่ได้รับเข้า", () => {
    expect(sql).toContain("expense_bills_enabled boolean not null default false");
    expect(sql).toContain("if v_stock_on then");
    expect(sql).toContain("and v_b.stock_applied");
    expect(sql).not.toMatch(/update public\.stores set inventory_enabled/);
    for (const fn of ["purchase_apply_stock(uuid, uuid)", "purchase_record_payment("]) {
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${fn.replace(/[()]/g, "\\$&")}[^;]*authenticated`));
    }
  });
});
