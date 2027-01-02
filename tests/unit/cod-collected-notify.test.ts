import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const notifyOwnerSafely = vi.fn();
const logSystemEvent = vi.fn();
vi.mock("@/modules/notifications/dispatcher", () => ({ notifyOwnerSafely: (...a: unknown[]) => notifyOwnerSafely(...a) }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: (...a: unknown[]) => logSystemEvent(...a) }));
vi.mock("@/modules/online-orders/repository", () => ({ claimOnlineOrderNotification: vi.fn(), getOnlineOrderById: vi.fn() }));

import { notifyCodCollected } from "@/modules/online-orders/notify";
import { NOTIFICATION_TYPES, STAFF_PUSH_NOTIFICATION_TYPES, isPushRecipientRole } from "@/modules/notifications/types";
import { DEFAULT_NOTIFICATION_TEMPLATES, NOTIFICATION_TEMPLATE_VARS } from "@/modules/notifications/templates";
import { ORDER_ALERT_TYPES } from "@/shared/notifications/alert-sound";

const read = (path: string) => readFileSync(path, "utf8");
const order = { id: "o1", organizationId: "org1", storeId: "s1", orderCode: "ON-1234", total: 350, riderName: "สมชาย" };

describe("แจ้งเตือนไรเดอร์รับเงินเก็บปลายทาง (cod_collected)", () => {
  beforeEach(() => {
    notifyOwnerSafely.mockReset();
    logSystemEvent.mockReset();
  });

  it("เงินสด: บอกยอด/คนส่ง/ว่าเงินค้างที่คนส่ง + log", () => {
    notifyCodCollected(order, "cash", "u1");
    expect(notifyOwnerSafely).toHaveBeenCalledTimes(1);
    const payload = notifyOwnerSafely.mock.calls[0][0];
    expect(payload.type).toBe("cod_collected");
    expect(payload.storeId).toBe("s1");
    expect(payload.title).toBe("ไรเดอร์รับเงินแล้ว ฿350.00");
    expect(payload.message).toContain("สมชาย เก็บปลายทาง ON-1234");
    expect(payload.message).toContain("ค้างที่คนส่ง");
    expect(payload.metadata).toMatchObject({ onlineOrderId: "o1", orderNumber: "ON-1234", amount: "฿350.00", rider: "สมชาย", codMethod: "cash" });
    expect(logSystemEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "codCollectedNotify", actorUserId: "u1", storeId: "s1" }));
  });

  it("โอน/Beam = ปิดบิลแล้ว · ไม่มีชื่อคนส่ง ใช้คำว่า คนส่ง", () => {
    notifyCodCollected({ ...order, riderName: null }, "beam", "u1");
    const payload = notifyOwnerSafely.mock.calls[0][0];
    expect(payload.message).toBe("คนส่ง เก็บปลายทาง ON-1234 · Beam QR (ปิดบิลแล้ว)");
    notifyCodCollected(order, "bank_transfer", "u1");
    expect(notifyOwnerSafely.mock.calls[1][0].message).toContain("โอน (ปิดบิลแล้ว)");
  });

  it("หัวข้ออยู่ในหน้าตั้งค่า + ข้อความตั้งต้น + ป้ายศูนย์แจ้งเตือน + migration เปิดทั้ง settings/templates", () => {
    expect(NOTIFICATION_TYPES).toContain("cod_collected");
    expect(DEFAULT_NOTIFICATION_TEMPLATES.cod_collected.title).toContain("{amount}");
    expect(NOTIFICATION_TEMPLATE_VARS.cod_collected).toEqual(["store", "rider", "orderNumber", "amount", "method"]);
    expect(read("src/app/(dashboard)/settings/notifications/page.tsx")).toContain('  cod_collected: "');
    expect(read("src/app/(dashboard)/notifications/NotificationCenter.tsx")).toContain("  cod_collected: { label:");
    const sql = read("supabase/migrations/20261225120000_cod_collected_notification.sql");
    for (const type of NOTIFICATION_TYPES.filter((t) => t !== "ingredient_stock")) expect(sql.split(`'${type}'`).length - 1).toBe(2);
    expect(sql.split("'kitchen_order'").length - 1).toBe(2);
  });

  it("ยอดเงินถึงผู้บริหารเท่านั้น และไม่ใช่เสียงออเดอร์ดังวน", () => {
    expect(STAFF_PUSH_NOTIFICATION_TYPES.has("cod_collected")).toBe(false);
    expect(isPushRecipientRole("cod_collected", "cashier")).toBe(false);
    expect(isPushRecipientRole("cod_collected", "manager")).toBe(true);
    expect(ORDER_ALERT_TYPES.has("cod_collected" as never)).toBe(false);
    expect(read("src/modules/notifications/push.ts")).not.toMatch(/ORDER_PUSH_TYPES[^\]]*"cod_collected"/);
  });

  it("แจ้งหลังเปลี่ยนสถานะสำเร็จจริงเท่านั้น (CAS กันซ้ำ) ครอบคลุมทุกวิธีรับเงินทั้งหน้าคนส่งและหน้าร้าน", () => {
    const src = read("src/modules/online-orders/transition-service.ts");
    const moved = src.indexOf("const moved = await transitionOnlineOrder(");
    const notify = src.indexOf("notifyCodCollected(order, codMethod, g.user.id)");
    expect(moved).toBeGreaterThan(0);
    expect(notify).toBeGreaterThan(moved);
    expect(src.slice(moved, notify)).toContain('if (!moved) return { ok: false, error: "สถานะเปลี่ยนไปแล้ว — โหลดใหม่" };');
    expect(src).toContain('if (to === "completed" && codMethod) notifyCodCollected(');
  });

  it("POS: รอบถาม 15 วิคืนเงินสดค้างที่คนส่ง → แถบสีเขียวที่แตะแล้วเปิดตั๋วรับเงินคืน", () => {
    const repo = read("src/modules/online-orders/repository.ts");
    expect(repo).toMatch(/export async function listCodCashHeld[\s\S]*\.eq\("cod_collected_method", "cash"\)[\s\S]*\.is\("cod_settled_at", null\)/);
    const actions = read("src/app/(dashboard)/website/orders/actions.ts");
    // เงินสดค้างล้ม ห้ามพาแถบออเดอร์ใหม่ล้มตาม (catch แยก + log)
    expect(actions).toMatch(/listAwaitingOnlineOrders\(ctx\.storeId\),\s*listCodCashHeld\(ctx\.storeId\)\.catch\(/);
    expect(actions).toContain('action: "listCodCashHeld"');
    const tickets = read("src/app/pos/OnlineOrderTickets.tsx");
    expect(tickets).toContain("setCashHeld(res.cashHeld ?? []);");
    expect(tickets).toContain('data-testid="cod-cash-held-alert"');
    const pos = read("src/app/pos/PosTerminal.tsx");
    expect(pos).toContain("<CodCashHeldBanner items={visibleCashHeld} belowAlert={unackOnline.length > 0} onOpen={openCashHeldOrder} />");
    expect(pos).toContain("const COD_CASH_ACK_SNOOZE_MS = 10 * 60_000;");
  });
});
