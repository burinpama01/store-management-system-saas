/** เน็ตหลุดหลังกดรับเงินแล้วกดซ้ำ — server ต้องตรวจบิลเดิมก่อน ไม่สร้าง/เก็บเงินซ้ำ */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCart } from "@/modules/pos/cart";

const m = vi.hoisted(() => ({ find: vi.fn(), getOrder: vi.fn(), create: vi.fn(), close: vi.fn(), log: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("@/modules/auth/guards", () => ({
  getResolvedCurrentPermissions: async () => ({
    user: { id: "u" },
    ctx: { storeId: "s", organizationId: "o", storeTimezone: "Asia/Bangkok" },
    resolved: { can: () => true },
  }),
  requireFeature: vi.fn(),
  requirePermission: vi.fn(),
}));
vi.mock("@/modules/prepaid-passes/repository", async (orig) => ({ ...(await orig<object>()), findOrderIdByIdempotencyKey: m.find }));
vi.mock("@/modules/pos/order-repository", async (orig) => ({
  ...(await orig<object>()),
  getOrder: m.getOrder,
  createWalkInOrderIds: m.create,
  addPaymentAndClose: m.close,
}));

import { checkoutAndPayAction, collectPaymentAction } from "@/app/pos/actions";

const pay = { method: "cash" as const, amount: 40, receivedAmount: 40, changeAmount: 0 };
const bill = (status: string, storeId = "s") => ({ data: { id: "o1", orderNumber: "A1", storeId, status, total: 40 }, error: null });
const run = (idempotencyKey: string, resumeKey: string | null) => checkoutAndPayAction(emptyCart("s"), pay, { idempotencyKey, resumeKey });

describe("กดรับเงินซ้ำหลังเน็ตหลุด", () => {
  beforeEach(() => {
    Object.values(m).forEach((fn) => fn.mockReset());
    m.find.mockResolvedValue("o1");
  });

  it("บิลเดิมจ่ายแล้ว → คืนบิลเดิมและบันทึก log", async () => {
    m.getOrder.mockResolvedValue(bill("paid"));
    expect(await run("k", "k")).toMatchObject({ orderId: "o1", alreadyPaid: true, error: null });
    expect(m.find).toHaveBeenCalledWith("s", "k");
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: "resumePaidOrder" }));
  });

  it("บิลเดิมยังไม่จ่าย → ให้รับเงินบิลเดิม", async () => {
    m.getOrder.mockResolvedValue(bill("pending_payment"));
    expect(await run("k", "k")).toMatchObject({ orderId: "o1", failedStage: "payment" });
  });

  it("บิลเดิมถูกยกเลิก → ครั้งต่อไปใช้รหัสใหม่", async () => {
    m.getOrder.mockResolvedValue(bill("voided"));
    expect(await run("k", "k")).toMatchObject({ orderId: null, staleKey: true });
  });

  it.each(["paid", "pending_payment"])("แก้รายการหลังเน็ตหลุด (บิลเดิม %s) → เตือนก่อน ไม่คืนบิลเดิมและไม่เปิดบิลที่สอง", async (status) => {
    m.getOrder.mockResolvedValue(bill(status));
    const res = await run("new", "k");
    expect(res).toMatchObject({ orderId: null, staleKey: true });
    expect(res.alreadyPaid).toBeUndefined();
    expect(res.error).toContain("A1");
  });

  it("บิลของร้านอื่นต้องไม่ถูกคืน", async () => {
    m.getOrder.mockResolvedValue(bill("paid", "other"));
    m.create.mockResolvedValue({ data: null, error: null });
    expect((await run("k", "k")).alreadyPaid).toBeUndefined();
  });

  it("collectPaymentAction: จ่ายแล้วคืนบิลเดิม", async () => {
    m.getOrder.mockResolvedValue(bill("paid"));
    expect(await collectPaymentAction("o1", pay, { resume: true })).toMatchObject({ alreadyPaid: true, error: null });
  });

  it("ไม่แตะการสร้างบิล/เก็บเงินเมื่อพบบิลเดิม", async () => {
    m.getOrder.mockResolvedValue(bill("paid"));
    await run("k", "k");
    await run("new", "k");
    expect(m.create).not.toHaveBeenCalled();
    expect(m.close).not.toHaveBeenCalled();
  });
});
