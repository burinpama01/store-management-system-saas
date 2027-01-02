// @vitest-environment jsdom
/** เหตุผลตอนยกเลิกบิล ลบบิลพัก และให้ส่วนลด — กติกา หน้าต่างถามเหตุผล และ server action */
import { readFileSync, readdirSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";
import type { Cart } from "@/modules/pos/types";

const STORE = "11111111-1111-4111-8111-111111111111";
const TICKET = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";

const m = vi.hoisted(() => ({
  voidOrder: vi.fn(), create: vi.fn(), setGiver: vi.fn(), getOrder: vi.fn(), close: vi.fn(),
  del: vi.fn(), finish: vi.fn(), getTicket: vi.fn(), save: vi.fn(),
  denied: [] as string[], requireDiscountReason: false,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: vi.fn(async () => undefined) }));
vi.mock("@/modules/notifications/service", async (orig) => ({ ...(await orig<object>()), notifyOwnerSafely: vi.fn() }));
vi.mock("@/modules/auth/session", async (orig) => {
  const store = { id: "11111111-1111-4111-8111-111111111111" };
  const ctx = { storeId: store.id, organizationId: "o", storeTimezone: "Asia/Bangkok" };
  return { ...(await orig<object>()), getCurrentUser: async () => ({ id: "cashier" }), getUserStores: async () => ({ organizations: [], stores: [store], memberships: [] }), resolveCurrentStore: async () => ctx };
});
vi.mock("@/modules/auth/guards", () => ({
  getResolvedCurrentPermissions: async () => ({
    user: { id: "cashier" },
    ctx: { storeId: "11111111-1111-4111-8111-111111111111", organizationId: "o", storeTimezone: "Asia/Bangkok" },
    resolved: { can: () => true },
  }),
  requireFeature: vi.fn(),
  requirePermission: async (key: string) => { if (m.denied.includes(key)) throw new Error("ไม่มีสิทธิ์"); },
}));
vi.mock("@/modules/pos/order-repository", async (orig) => ({
  ...(await orig<object>()), voidOrder: m.voidOrder, createWalkInOrderIds: m.create, setOrderDiscountGiver: m.setGiver, getOrder: m.getOrder, addPaymentAndClose: m.close,
}));
vi.mock("@/modules/pos/saved-ticket-repository", async (orig) => ({
  ...(await orig<object>()), deleteSavedTicket: m.del, finishSavedTicket: m.finish, getSavedTicket: m.getTicket, saveSavedTicket: m.save,
}));
vi.mock("@/modules/prepaid-passes/repository", async (orig) => ({ ...(await orig<object>()), findOrderIdByIdempotencyKey: vi.fn(async () => null), listPassSaleProducts: async () => [] }));
vi.mock("@/modules/stores/repository", async (orig) => ({ ...(await orig<object>()), getStore: async () => ({ data: { requireDiscountReason: m.requireDiscountReason }, error: null }) }));
vi.mock("@/modules/catalog/repository", async (orig) => ({
  ...(await orig<object>()),
  listProducts: async () => ({
    data: [{ id: "p1", storeId: "11111111-1111-4111-8111-111111111111", categoryId: "c", name: "ลาเต้", basePrice: 50, isActive: true, availableForPos: true, outOfStock: false, variants: [], modifierGroups: [], units: [] }],
    error: null,
  }),
}));

import { checkoutAndPayAction, deleteSavedTicketAction, finishSavedTicketAction, saveSavedTicketAction, voidOrderAction } from "@/app/pos/actions";
import { missingDiscountReason, normalizeReason, sameBillDiscount } from "@/modules/pos/cancel-reasons";
import { useReasonPrompt, type ReasonPromptOptions, type ReasonPromptResult } from "@/shared/components/ui";

const cart = (over: Partial<Cart> = {}): Cart => ({
  storeId: STORE, subtotal: 100, discount: 0, total: 100,
  items: [{ key: "k", productId: "p1", productName: "ลาเต้", categoryId: "c", variant: null, modifiers: [], quantity: 2, unitPrice: 50, totalPrice: 100 }],
  ...over,
});
const discounted = (over: Partial<Cart> = {}) => cart({ discount: 10, discountType: "amount", discountValue: 10, total: 90, ...over });

beforeEach(() => {
  for (const fn of [m.voidOrder, m.create, m.setGiver, m.getOrder, m.close, m.del, m.finish, m.getTicket, m.save]) fn.mockReset();
  m.denied = []; m.requireDiscountReason = false;
  m.voidOrder.mockResolvedValue({ error: null });
  m.del.mockResolvedValue({ error: null });
  m.finish.mockResolvedValue({ error: null });
  m.setGiver.mockResolvedValue({ error: null });
  m.getTicket.mockResolvedValue({ data: null, error: null });
  m.create.mockResolvedValue({ data: null, error: { userMessage: "หยุดหลังสร้างบิล" } });
});

describe("กติกาเหตุผล", () => {
  it("ว่าง ข้อความอัตโนมัติของเว็บเก่า และคำนำหน้าของระบบ ไม่ใช่เหตุผล", () => {
    for (const bad of ["", "   ", null, undefined, 5, "ยกเลิกจาก POS bill history", "void_order", "system:ปลอม", "SYSTEM: x"]) expect(normalizeReason(bad)).toBeNull();
    expect(normalizeReason("  ของ\n หมด ")).toBe("ของ หมด");
    expect(normalizeReason("ก".repeat(300))).toHaveLength(200);
  });
  it("ส่วนลดที่พนักงานให้ต้องมีเหตุผล แต่ GP ไม่ต้อง", () => {
    expect(missingDiscountReason(cart())).toBe(false);
    expect(missingDiscountReason(discounted())).toBe(true);
    expect(missingDiscountReason(discounted({ discountNote: "ลูกค้าประจำ" }))).toBe(false);
    expect(missingDiscountReason(discounted({ deliveryGp: { appId: "a", name: "LINE MAN" } }))).toBe(false);
    expect(missingDiscountReason(cart({ items: [{ ...cart().items[0], discount: 5 }] }))).toBe(true);
  });
  it("ลด % เดิมแม้ยอดบาทเปลี่ยนตามรายการ = ส่วนลดครั้งเดิม", () => {
    expect(sameBillDiscount({ discount: 10, discountType: "percentage", discountValue: 10 }, { discount: 15, discountType: "percentage", discountValue: 10 })).toBe(true);
    expect(sameBillDiscount({ discount: 10 }, { discount: 15 })).toBe(false);
    expect(sameBillDiscount({ discount: 0 }, { discount: 0 })).toBe(false);
  });
});

describe("ยกเลิกบิล", () => {
  it("ไม่มีเหตุผล = ไม่ยกเลิก", async () => {
    for (const reason of ["", "  ", "ยกเลิกจาก POS bill history"]) expect((await voidOrderAction(ORDER, reason)).error).toContain("เหตุผล");
    expect(m.voidOrder).not.toHaveBeenCalled();
  });
  it("มีเหตุผล = ส่งคนที่ล็อกอินและเหตุผลไปฐานข้อมูล · ไม่มีสิทธิ์ = ไม่ยกเลิก", async () => {
    expect((await voidOrderAction(ORDER, " กดผิด ")).error).toBeNull();
    expect(m.voidOrder).toHaveBeenCalledWith(ORDER, STORE, "cashier", "กดผิด");
    m.denied = ["pos.delete_bill"]; m.voidOrder.mockClear();
    expect((await voidOrderAction(ORDER, "กดผิด")).error).toBe("ไม่มีสิทธิ์");
    expect(m.voidOrder).not.toHaveBeenCalled();
  });
});

describe("บิลพัก", () => {
  it("ลบ: ส่งเหตุผลไปด้วย · เก็บเงินแล้ว: ใช้ทางปิดตั๋วที่ผูกกับบิล ไม่ใช่การลบ", async () => {
    await deleteSavedTicketAction(TICKET, { reason: "ลูกค้าไม่มารับ" });
    expect(m.del).toHaveBeenCalledWith(TICKET, STORE, { reason: "ลูกค้าไม่มารับ", closeTable: undefined });
    await finishSavedTicketAction(TICKET, ORDER);
    expect(m.finish).toHaveBeenCalledWith(TICKET, STORE, ORDER);
    expect(m.del).toHaveBeenCalledTimes(1);
    expect((await finishSavedTicketAction("x", ORDER)).error).toBeTruthy();
  });

  it("เก็บตั๋วพร้อมส่วนลด: ประทับคนที่ให้ ไม่เชื่อชื่อจากเครื่องขาย และคนเดิมอยู่ต่อเมื่อส่วนลดไม่เปลี่ยน", async () => {
    m.save.mockImplementation(async ({ ticket }) => ({ data: ticket, error: null }));
    const ticket = { id: TICKET, ticketNumber: "T1", label: "", createdAt: "", updatedAt: "", cart: discounted({ discountByUserId: "forged" }) };
    expect((await saveSavedTicketAction(ticket)).ticket?.cart.discountByUserId).toBe("cashier");
    m.getTicket.mockResolvedValue({ data: { cart: discounted({ discountByUserId: "manager" }) }, error: null });
    expect((await saveSavedTicketAction(ticket)).ticket?.cart.discountByUserId).toBe("manager");
    expect((await saveSavedTicketAction({ ...ticket, cart: discounted({ discount: 20, discountValue: 20, total: 80 }) })).ticket?.cart.discountByUserId).toBe("cashier");
    expect((await saveSavedTicketAction({ ...ticket, cart: cart() })).ticket?.cart.discountByUserId).toBeUndefined();
  });

  it("คนอื่นเก็บเงินจากตั๋วที่มีส่วนลด: บิลจำคนที่ให้ส่วนลด ไม่ใช่คนเก็บเงิน", async () => {
    m.getTicket.mockResolvedValue({ data: { cart: discounted({ discountByUserId: "manager" }) }, error: null });
    m.create.mockResolvedValue({ data: { id: ORDER, orderNumber: "A1" }, error: null });
    m.close.mockResolvedValue({ error: { userMessage: "หยุด" } });
    await checkoutAndPayAction(discounted(), { method: "bank_transfer", amount: 90 }, { ticketId: TICKET });
    expect(m.setGiver).toHaveBeenCalledWith(ORDER, STORE, "manager");
    m.setGiver.mockClear();
    await checkoutAndPayAction(discounted({ discount: 20, discountValue: 20, total: 80 }), { method: "bank_transfer", amount: 80 }, { ticketId: TICKET });
    expect(m.setGiver).not.toHaveBeenCalled();
  });
});

describe("บังคับเหตุผลส่วนลด (ค่าเริ่มต้นปิด)", () => {
  const pay = () => checkoutAndPayAction(discounted(), { method: "bank_transfer", amount: 90 });
  it("ปิด = ขายได้ตามเดิม · เปิด = ต้องมีเหตุผล · มีเหตุผลแล้วผ่าน", async () => {
    expect((await pay()).error).toBe("หยุดหลังสร้างบิล");
    m.requireDiscountReason = true; m.create.mockClear();
    expect((await pay()).error).toContain("เหตุผลของส่วนลด");
    expect(m.create).not.toHaveBeenCalled();
    expect((await checkoutAndPayAction(discounted({ discountNote: "วันเกิด" }), { method: "bank_transfer", amount: 90 })).error).toBe("หยุดหลังสร้างบิล");
  });
});

describe("หน้าต่างถามเหตุผล", () => {
  function Harness({ options, onDone }: { options: ReasonPromptOptions; onDone: (r: ReasonPromptResult | null) => void }) {
    const { askReason, reasonDialog } = useReasonPrompt();
    return (<><button type="button" onClick={async () => onDone(await askReason(options))}>เปิด</button>{reasonDialog}</>);
  }
  const open = (over: Partial<ReasonPromptOptions> = {}) => {
    const done = vi.fn();
    render(<Harness onDone={done} options={{ title: "ยกเลิกบิล", reasons: ["กดผิด", "ของหมด"], required: true, actions: [{ key: "void", label: "ยืนยันยกเลิก" }], ...over }} />);
    fireEvent.click(screen.getByText("เปิด"));
    return done;
  };
  const confirmButton = () => screen.getByRole("button", { name: "ยืนยันยกเลิก" }) as HTMLButtonElement;

  it("บังคับ: กดยืนยันไม่ได้จนแตะเหตุผลหนึ่งปุ่ม", async () => {
    const done = open();
    expect(confirmButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "กดผิด" }));
    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(confirmButton());
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith({ action: "void", reason: "กดผิด" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("อื่นๆ ต้องพิมพ์ก่อน", async () => {
    const done = open();
    fireEvent.click(screen.getByRole("button", { name: "อื่นๆ" }));
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("เหตุผลอื่น"), { target: { value: " ลูกค้าย้ายโต๊ะ " } });
    fireEvent.click(confirmButton());
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith({ action: "void", reason: "ลูกค้าย้ายโต๊ะ" }));
  });
  it("ไม่บังคับ: ข้ามเหตุผลได้ · กดไม่ทำ = ไม่เกิดอะไร", async () => {
    const done = open({ required: false });
    fireEvent.click(confirmButton());
    await vi.waitFor(() => expect(done).toHaveBeenLastCalledWith({ action: "void", reason: null }));
    fireEvent.click(screen.getByText("เปิด"));
    fireEvent.click(screen.getByRole("button", { name: "ไม่ทำ" }));
    await vi.waitFor(() => expect(done).toHaveBeenLastCalledWith(null));
  });
});

describe("แอป POS ที่ร้านใช้อยู่ (ยังไม่มีปุ่มเลือกเหตุผล)", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const migration = read(`supabase/migrations/${readdirSync("supabase/migrations").find((name) => name.startsWith("20270112120000"))}`);

  it("ข้อความที่แอปส่งตอนยกเลิกรายการ ตรงกับที่ฐานข้อมูลจดว่าไม่ได้เลือกเหตุผล", () => {
    const sent = /'table-void-item', \{[^}]*reason: '([^']+)'/.exec(read("mobile/pos-native/src/Tables.tsx"))?.[1];
    expect(sent).toBe("ยกเลิกจากแอป POS");
    expect(migration).toContain(`if v_reason = '${sent}' then`);
    expect(migration).toContain("ไม่ได้เลือกเหตุผล (แอป POS รุ่นเก่า)");
  });

  it("ส่วนลดจากแอปส่งข้อความคงที่ ร้านที่เปิดบังคับเหตุผลส่วนลดจึงยังขายผ่านแอปได้", () => {
    const note = /discountNote: '([^']+)'/.exec(read("src/modules/native-pos/sales.ts"))?.[1];
    expect(note).toBe("ส่วนลดท้ายบิลจากแอป");
    expect(missingDiscountReason(discounted({ discountNote: note }))).toBe(false);
  });
});
