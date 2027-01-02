// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  createRestockOrderAction: vi.fn(),
  receiveRestockOrderAction: vi.fn(),
  changeRestockOrderAction: vi.fn(),
  saveRestockConfigAction: vi.fn(),
  saveRestockSettingsAction: vi.fn(),
  saveBuySettingsAction: vi.fn(),
  applySuggestedMinimumsAction: vi.fn(),
}));
vi.mock("@/app/(dashboard)/costing/restock-actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/costing/restock" }));
import { RestockManager } from "@/app/(dashboard)/costing/restock/RestockManager";
import type { BuySettingsSheet } from "@/modules/inventory/buy-list";
import type { RestockItem, RestockSheet } from "@/modules/inventory/restock-types";

const CUP = "11111111-1111-4111-8111-111111111111";
const LID = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
const units = { purchaseUnit: "แถว", usageUnit: "ใบ", usagePerPurchase: 50 };
const cup: RestockItem = {
  ...units,
  ingredientId: CUP,
  name: "แก้ว",
  source: "supplier",
  supplierName: "ร้านส่ง",
  leadDays: 7,
  safetyDays: 2,
  minQty: 200,
  targetQty: 400,
  lotQty: 50,
  backupNearby: false,
  backupLotQty: 50,
  backupNote: null,
  level: 150,
  low: "low",
  countedAt: null,
  dailyUse: 20,
  suggestedMin: 200,
  incomingQty: 0,
  action: "buy",
  buyQty: 250,
  short: null,
};
const sheet = (over: Partial<RestockSheet> = {}): RestockSheet => ({
  inventoryEnabled: true,
  canConfigure: true,
  settings: { enabled: false, summaryTime: "08:00", defaultSource: "supplier" },
  items: [cup, { ...cup, ingredientId: LID, name: "ฝา", minQty: null, suggestedMin: 180, level: 900, low: null, action: null, buyQty: null }],
  orders: [
    { ...units, orderId: ORDER, ingredientId: LID, name: "ฝา", source: "supplier", supplierName: null, qty: 1000, receivedQty: 400, orderedOn: "2026-12-25", expectedOn: "2027-01-01", note: null, overdueDays: 1 },
  ],
  ...over,
});
const BAR = "44444444-4444-4444-8444-444444444444";
const KITCHEN = "55555555-5555-4555-8555-555555555555";
const buySheet = (over: Partial<BuySettingsSheet> = {}): BuySettingsSheet => ({
  enabled: false,
  sharedSide: "bar",
  barTemplateId: null,
  kitchenTemplateId: null,
  autoBarTemplateId: BAR,
  autoKitchenTemplateId: null,
  opsEnabled: true,
  templates: [
    { id: BAR, name: "เปิดบาร์", area: "บาร์น้ำ" },
    { id: KITCHEN, name: "เปิดครัว", area: "" },
  ],
  ...over,
});
const view = (over: Partial<RestockSheet> = {}, canEdit = true, buy = buySheet()) => render(<RestockManager sheet={sheet(over)} configs={{}} buy={buy} canEdit={canEdit} />);
const click = (name: string, index = 0) => fireEvent.click(screen.getAllByRole("button", { name })[index]);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => Object.values(actions).forEach((fn) => fn.mockReset().mockResolvedValue({ error: null })));
afterEach(cleanup);

describe("หน้าต้องสั่ง", () => {
  it("กรอกเป็นหน่วยซื้อ ส่งเป็นหน่วยใช้ · กดซ้ำหลังพลาดใช้เลขคำขอเดิม", async () => {
    actions.createRestockOrderAction.mockResolvedValueOnce({ error: "ลองใหม่" });
    view();
    click("สั่งแล้ว");
    expect(screen.getByLabelText<HTMLInputElement>("จำนวน (แถว)").value).toBe("5");
    type("จำนวน (แถว)", "20");
    type("วันที่ของจะถึง", "2027-01-20");
    click("บันทึก");
    await screen.findByText("ลองใหม่");
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "บันทึก" }).disabled).toBe(false));
    click("บันทึก");
    await screen.findByText("บันทึกว่าสั่ง แก้ว แล้ว");
    const [first, second] = actions.createRestockOrderAction.mock.calls.map(([input]) => input);
    expect(first).toMatchObject({ ingredientId: CUP, qty: 1000, expectedOn: "2027-01-20", source: "supplier" });
    expect(second.requestId).toBe(first.requestId);
  });

  it("รับบางส่วน: เติมยอดที่ยังขาดให้ และพาไปลงบิลซื้อ", async () => {
    view();
    expect(screen.getByText("เลยกำหนด 1 วัน")).toBeTruthy();
    click("รับแล้ว");
    expect(screen.getByLabelText<HTMLInputElement>("จำนวนที่ได้จริง (แถว)").value).toBe("12");
    type("จำนวนที่ได้จริง (แถว)", "2");
    click("บันทึก");
    const link = await screen.findByRole("link", { name: "ลงบิลซื้อ" });
    expect(link.getAttribute("href")).toBe("/costing/purchases");
    expect(actions.receiveRestockOrderAction.mock.calls[0][0]).toMatchObject({ orderId: ORDER, qty: 100 });
  });

  it("ปิดยอดที่เหลือต้องยืนยันก่อน", async () => {
    view();
    click("ปิดยอดที่เหลือ");
    expect(actions.changeRestockOrderAction).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "ปิดยอด" }));
    await waitFor(() => expect(actions.changeRestockOrderAction).toHaveBeenCalledWith({ orderId: ORDER, action: "stop", expectedOn: null }));
  });

  it("ใช้ขั้นต่ำที่แนะนำเฉพาะรายการที่ยังไม่ตั้ง", async () => {
    view();
    click("ใช้ขั้นต่ำที่แนะนำกับ 1 รายการที่ยังไม่ตั้ง");
    await waitFor(() => expect(actions.applySuggestedMinimumsAction).toHaveBeenCalledWith([{ ingredientId: LID, minQty: 180 }]));
  });

  it("วิธีสั่ง: ช่องว่างส่งเป็นค่ากลาง", async () => {
    view();
    click("วิธีสั่ง", 0);
    type(/รอกี่วัน/, "10");
    type("สั่งครั้งละ (แถว)", "20");
    click("บันทึก");
    await waitFor(() =>
      expect(actions.saveRestockConfigAction).toHaveBeenCalledWith(CUP, {
        buySource: null,
        leadDays: 10,
        orderLotQty: 1000,
        restockTargetQty: null,
        backupNearby: false,
        backupLotQty: null,
        backupNote: "",
        buySide: null,
      }),
    );
  });

  it("ผู้จัดการเห็นสถานะแต่เปิดการเตือนเองไม่ได้ · คลังปิดอยู่ไม่มีปุ่มสั่ง", () => {
    view({ canConfigure: false, inventoryEnabled: false });
    expect(screen.queryByLabelText("เปิดการแจ้งเตือนของสาขานี้")).toBeNull();
    expect(screen.getAllByText(/เจ้าของหรือแอดมินเปลี่ยนได้/)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "สั่งแล้ว" })).toBeNull();
    expect(screen.queryByRole("button", { name: "รับแล้ว" })).toBeNull();
    expect(screen.getByText(/ยังไม่ได้เปิดคลังวัตถุดิบ/)).toBeTruthy();
  });

  it("เปิดการเตือนและเลือกไม่ส่งสรุปเช้า", async () => {
    view();
    fireEvent.click(screen.getByLabelText("เปิดการแจ้งเตือนของสาขานี้"));
    type(/เวลาส่งสรุปเช้า/, "");
    click("บันทึกการแจ้งเตือน");
    await waitFor(() => expect(actions.saveRestockSettingsAction).toHaveBeenCalledWith({ enabled: true, summaryTime: null, defaultSource: "supplier" }));
  });

  it("ของขาดก่อนของมา: ปุ่มซื้อเสริมตั้งต้นเป็นซื้อใกล้ร้าน", () => {
    view({ items: [{ ...cup, action: null, backupNearby: true, backupNote: "แปะสติกเกอร์", short: { orderId: ORDER, expectedOn: "2027-01-09", days: 3, qty: 100 } }], orders: [] });
    const row = screen.getByText(/ขาดราว 3 วัน/).closest("li")!;
    expect(row.textContent).toContain("แปะสติกเกอร์");
    fireEvent.click(within(row).getByRole("button", { name: "ซื้อเสริม" }));
    expect(screen.getByLabelText<HTMLSelectElement>("ได้ของจาก").value).toBe("nearby");
    expect(screen.getByLabelText<HTMLInputElement>("จำนวน (แถว)").value).toBe("2");
  });

  it("ใครออกไปซื้อ: ถามเฉพาะของที่ซื้อใกล้ร้านหรือมีทางสำรอง", async () => {
    view();
    click("วิธีสั่ง", 0);
    expect(screen.queryByLabelText("ใครออกไปซื้อ")).toBeNull();
    type("ทางหลัก", "nearby");
    type("ใครออกไปซื้อ", "kitchen");
    click("บันทึก");
    await waitFor(() => expect(actions.saveRestockConfigAction.mock.calls[0][1]).toMatchObject({ buySource: "nearby", buySide: "kitchen" }));
  });

  it("รายการออกไปซื้อ: เปิดเอง เลือกเช็กลิสต์ได้ · ยังไม่เปิดระบบงานหน้าร้านเปิดไม่ได้", async () => {
    view();
    expect(screen.getByLabelText<HTMLSelectElement>(/ฝั่งบาร์ ขึ้นในเช็กลิสต์/).options[0].text).toBe("เลือกให้เอง (เปิดบาร์)");
    fireEvent.click(screen.getByLabelText("เปิดรายการออกไปซื้อของสาขานี้"));
    type(/ฝั่งครัว ขึ้นในเช็กลิสต์/, KITCHEN);
    click("บันทึกรายการออกไปซื้อ");
    await waitFor(() => expect(actions.saveBuySettingsAction).toHaveBeenCalledWith({ enabled: true, sharedSide: "bar", barTemplateId: null, kitchenTemplateId: KITCHEN }));
    await screen.findByText("เปิดรายการออกไปซื้อแล้ว");
    cleanup();
    view({}, true, buySheet({ opsEnabled: false }));
    expect(screen.getByLabelText<HTMLInputElement>("เปิดรายการออกไปซื้อของสาขานี้").disabled).toBe(true);
    cleanup();
    view({ canConfigure: false });
    expect(screen.queryByLabelText("เปิดรายการออกไปซื้อของสาขานี้")).toBeNull();
  });
});
