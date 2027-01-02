import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), access: vi.fn(), cash: vi.fn(), duplicates: vi.fn(), prices: vi.fn(), log: vi.fn(), revalidate: vi.fn(), inventory: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidate }));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: m.rpc }), createSupabaseServiceClient: async () => ({ rpc: m.rpc }) }));
vi.mock("@/modules/purchasing/access", () => ({ getPurchaseSubmitAccess: m.access, purchaseDenyMessage: vi.fn() }));
vi.mock("@/modules/inventory/access", () => ({ getInventoryAccess: m.inventory }));
vi.mock("@/modules/hr/advanced/repository", () => ({ getCashOnHand: m.cash }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/purchasing/repository", async (original) => ({ ...(await original<object>()), findPossibleDuplicates: m.duplicates, loadPriceContext: m.prices }));

import { submitBuyListAction } from "@/app/(dashboard)/costing/purchase-actions";
import { saveBuySettingsAction } from "@/app/(dashboard)/costing/restock-actions";
import { buildBuyBill, buyGroups, validateBuySettings, waitingText, type BuyItem, type BuySheet, type BuySubmit } from "@/modules/inventory/buy-list";

const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
const milk: BuyItem = { itemId: id(1), ingredientId: id(2), name: "นม", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000, kind: "main", side: "bar", templateId: id(8), qty: 4000, note: null, waitingDays: 0, returned: false };
const ice: BuyItem = { ...milk, itemId: id(3), ingredientId: id(4), name: "น้ำแข็ง", purchaseUnit: "ถุง", usageUnit: "กรัม" };
const sheet = (over: Partial<BuySheet> = {}): BuySheet => ({ enabled: true, items: [milk, ice], bought: [], ...over });
const input = (over: Partial<BuySubmit> = {}): BuySubmit => ({
  requestId: id(9), pay: "cash", handwritten: false, shop: " ตลาดเช้า ", imageIds: [], confirmedWarnings: [],
  lines: [{ itemId: id(1), qty: 2, unit: "purchase", baht: 90 }], ...over,
});
const problem = (over: Partial<BuySubmit>, at = sheet()) => (buildBuyBill(at, input(over), "2027-01-02") as { error?: string }).error;

describe("ติ๊กรายการ → บิลซื้อ", () => {
  it("ของหลายอย่างเป็นบิลเดียว · กรอกหน่วยเล็กแปลงเป็นหน่วยซื้อ · ชื่อและหน่วยมาจากระบบ", () => {
    const built = buildBuyBill(sheet(), input({ lines: [{ itemId: id(1), qty: 830, unit: "usage", baht: 41.5 }, { itemId: id(3), qty: 3, unit: "purchase", baht: 30 }] }), "2027-01-02");
    expect(built).toMatchObject({
      settled: false,
      bill: {
        billDate: "2027-01-02", total: 71.5, paymentStatus: "paid", paymentMethod: "cash", evidenceKind: "receipt",
        lines: [{ ingredientId: id(2), rawName: "นม", qty: 0.83, unitPrice: 50, lineTotal: 41.5, billUnit: "ลิตร", packSize: 1 }, { ingredientId: id(4), qty: 3, unitPrice: 10, lineTotal: 30 }],
      },
    });
  });
  it("ต้องใส่จำนวนและเงินจริงทุกอย่าง · เกิน 100 บาทต้องมีรูป", () => {
    expect(problem({ lines: [] })).toContain("อย่างน้อย 1");
    expect(problem({ lines: [{ itemId: id(1), qty: 0, unit: "purchase", baht: 1 }] })).toContain("นม: ใส่จำนวน");
    expect(problem({ lines: [{ itemId: id(1), qty: Number.NaN, unit: "purchase", baht: 1 }] })).toContain("จำนวน");
    expect(problem({ lines: [{ itemId: id(1), qty: 1, unit: "purchase", baht: 0 }] })).toContain("นม: ใส่เงิน");
    expect(problem({ lines: [{ itemId: id(1), qty: 1, unit: "ขวด" as never, baht: 1 }] })).toContain("จำนวน");
    expect(problem({ lines: [input().lines[0], input().lines[0]] })).toBe("ข้อมูลที่ส่งไม่ถูกต้อง");
    const over = { lines: [{ itemId: id(1), qty: 2, unit: "purchase" as const, baht: 100.01 }] };
    expect(problem(over)).toContain("รูปใบเสร็จ");
    expect(problem({ ...over, imageIds: [id(7)] })).toBeUndefined();
    expect(problem({ lines: [{ ...over.lines[0], baht: 100 }] })).toBeUndefined();
    expect(problem({ pay: "credit" as never })).toBe("ข้อมูลที่ส่งไม่ถูกต้อง");
  });
  it("ของที่ไม่อยู่ในรายการแล้วบันทึกไม่ได้ · ปิดสวิตช์แล้วบันทึกไม่ได้ · กดซ้ำหลังเน็ตหลุดรู้ว่าบันทึกไปแล้ว", () => {
    expect(problem({}, sheet({ items: [ice] }))).toContain("ไม่ต้องซื้อแล้ว");
    expect(problem({}, sheet({ enabled: false }))).toContain("ยังไม่ได้เปิด");
    expect(buildBuyBill(sheet({ items: [ice], bought: [{ ...milk, approved: false, boughtBy: "u", boughtAt: "" }] }), input(), "2027-01-02")).toMatchObject({ settled: true });
  });
  it("จัดกลุ่มตามเช็กลิสต์ · ชุดที่ไม่มีวันนี้ไม่หาย · บอกวันที่ค้าง", () => {
    const groups = buyGroups(sheet({ items: [milk, { ...ice, templateId: id(7) }, { ...ice, itemId: id(5), templateId: null }] }), [id(8)]);
    expect(groups.get(id(8))?.items.map((row) => row.name)).toEqual(["นม"]);
    expect(groups.get(null)?.items).toHaveLength(2);
    expect([0, 1, 3].map((waitingDays) => waitingText({ waitingDays }))).toEqual([null, "ค้างจากเมื่อวาน", "ค้าง 3 วัน"]);
  });
});

describe("บันทึกว่าซื้อแล้ว", () => {
  const rpcs = (submit: unknown, at: BuySheet = sheet()) => m.rpc.mockImplementation(async (name: string) => (name === "ingredient_buy_sheet" ? { data: at, error: null } : submit));
  const submitted = () => m.rpc.mock.calls.filter(([name]) => name === "ingredient_buy_submit").map(([, args]) => args);
  beforeEach(() => {
    vi.resetAllMocks();
    m.log.mockResolvedValue(undefined);
    m.access.mockResolvedValue({ user: { id: "staff" }, ctx: { storeId: "s", organizationId: "o", storeTimezone: "Asia/Bangkok" }, decision: { allowed: true, expenseMode: true, stockOn: true } });
    m.cash.mockResolvedValue({ sessionOpen: true, amount: 500 });
    m.duplicates.mockResolvedValue({ data: [], error: null });
    m.prices.mockResolvedValue({ prices: new Map(), vatRegistered: false, error: null });
    rpcs({ data: { billId: "b", status: "pending", negativeResets: 0, repeated: false }, error: null });
  });

  it("ของพนักงานรออนุมัติ ส่งเลขคำขอและรายการที่ติ๊ก พร้อม log", async () => {
    expect(await submitBuyListAction(input())).toMatchObject({ error: null, status: "pending" });
    expect(submitted()).toMatchObject([{ p_store_id: "s", p_item_ids: [id(1)], p_request_id: id(9), p_bill: { total: 90, supplierName: "ตลาดเช้า" } }]);
    expect(m.log.mock.calls[0][0]).toMatchObject({ action: "postPurchaseBill", context: { buyList: [id(1)], status: "pending" } });
    expect(m.revalidate).toHaveBeenCalledWith("/ops");
  });
  it("ไม่มีสิทธิ์ เงินสดไม่พอ หรือมีข้อควรตรวจ = ยังไม่บันทึก · ยืนยันแล้วจึงบันทึก", async () => {
    m.access.mockResolvedValueOnce({ user: { id: "x" }, ctx: { storeId: "s" }, decision: { allowed: false, message: "ไม่มีสิทธิ์" } });
    expect(await submitBuyListAction(input())).toEqual({ error: "ไม่มีสิทธิ์" });
    m.cash.mockResolvedValueOnce({ sessionOpen: true, amount: 20 });
    expect((await submitBuyListAction(input())).error).toContain("เงินสดในลิ้นชักไม่พอ");
    m.duplicates.mockResolvedValue({ data: ["อาจซ้ำกับบิลวันนี้"], error: null });
    expect(await submitBuyListAction(input())).toEqual({ error: null, warnings: ["อาจซ้ำกับบิลวันนี้"] });
    expect(submitted()).toHaveLength(0);
    expect(await submitBuyListAction(input({ confirmedWarnings: ["อาจซ้ำกับบิลวันนี้"] }))).toMatchObject({ status: "pending" });
    expect(submitted()).toHaveLength(1);
  });
  it("กดซ้ำหลังเน็ตหลุด: ไม่เตือนว่าซ้ำกับบิลของตัวเอง ได้คำตอบเดิม · คนอื่นซื้อไปแล้วบอกตรง ๆ", async () => {
    const done = sheet({ items: [ice], bought: [{ ...milk, approved: false, boughtBy: "staff", boughtAt: "" }] });
    m.duplicates.mockResolvedValue({ data: ["อาจซ้ำ"], error: null });
    rpcs({ data: { billId: "b", status: "pending", repeated: true }, error: null }, done);
    expect(await submitBuyListAction(input())).toEqual({ error: null, status: "pending" });
    rpcs({ data: null, error: { message: "buy_taken" } }, done);
    expect((await submitBuyListAction(input())).error).toContain("มีคนบันทึก");
    rpcs({ data: null, error: { message: "bill over 100 requires a photo" } });
    m.duplicates.mockResolvedValue({ data: [], error: null });
    expect((await submitBuyListAction(input())).error).toContain("รูป");
  });
});

describe("ตั้งค่ารายการออกไปซื้อ", () => {
  const settings = { enabled: true, sharedSide: "bar" as const, barTemplateId: null, kitchenTemplateId: id(8) };
  it("เจ้าของ/แอดมินเท่านั้น และตรวจข้อมูลก่อน", async () => {
    vi.resetAllMocks();
    m.log.mockResolvedValue(undefined);
    m.rpc.mockResolvedValue({ data: null, error: null });
    const access = (canToggle: boolean) => m.inventory.mockResolvedValue({ user: { id: "u" }, ctx: { storeId: "s", organizationId: "o" }, decision: { allowed: true, canToggle, canManageSuppliers: true } });
    access(false);
    expect((await saveBuySettingsAction(settings)).error).toContain("เจ้าของหรือแอดมิน");
    expect(m.rpc).not.toHaveBeenCalled();
    access(true);
    expect(await saveBuySettingsAction(settings)).toEqual({ error: null });
    expect(m.rpc).toHaveBeenCalledWith("ingredient_buy_configure", { p_store_id: "s", p_enabled: true, p_shared_side: "bar", p_bar_template: null, p_kitchen_template: id(8) });
    m.rpc.mockResolvedValue({ data: null, error: { message: "buy_ops_disabled" } });
    expect((await saveBuySettingsAction(settings)).error).toContain("งานหน้าร้าน");
    for (const bad of [{ sharedSide: "all" }, { barTemplateId: "x" }, { enabled: "yes" }]) expect(validateBuySettings({ ...settings, ...bad } as never)).toHaveProperty("error");
  });
});
