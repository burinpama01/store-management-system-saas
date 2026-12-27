import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: { message: string } | null };
const m = vi.hoisted(() => ({ calls: [] as { table: string; ops: [string, ...unknown[]][] }[], results: {} as Record<string, unknown>, log: vi.fn(), can: vi.fn() }));
vi.mock("@/server/integrations/supabase/server", () => {
  const from = (table: string) => {
    const call = { table, ops: [] as [string, ...unknown[]][] };
    m.calls.push(call);
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(m.results[table] ?? { data: null, error: null }).then(ok) };
    for (const op of ["select", "update", "eq", "in", "order", "limit", "maybeSingle"]) q[op] = (...args: unknown[]) => { call.ops.push([op, ...args]); return q; };
    return q;
  };
  return { createSupabaseServiceClient: async () => ({ from }), createSupabaseServerClient: async () => ({ from }) };
});
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/auth/guards", () => ({ requirePermission: m.can }));
vi.mock("@/modules/auth/session", () => ({
  getCurrentUser: async () => ({ id: "u1" }),
  getUserStores: async () => ({ organizations: [], stores: [], memberships: [] }),
  resolveCurrentStore: async () => ({ storeId: "s1" }),
}));

import { listNewNotificationsAction } from "@/app/(dashboard)/notifications/actions";
import { listAwaitingOnlineOrders, listResolvedOnlineOrderIds, transitionOnlineOrder } from "@/modules/online-orders/repository";

const A = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5a";
const B = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5b";
const set = (table: string, result: Result) => { m.results[table] = { data: null, error: null, ...result }; };
const on = (table: string) => m.calls.filter((c) => c.table === table);

beforeEach(() => { m.calls.length = 0; m.results = {}; vi.clearAllMocks(); });

describe("ปิดแจ้งเตือนเมื่อออเดอร์พ้นสถานะรอรับ", () => {
  const move = (from: "paid" | "cod_pending" | "accepted", to: "accepted" | "refund_pending" | "preparing" | "delivery_failed") =>
    transitionOnlineOrder({ storeId: "s1", id: A, from, to, userId: "u1" });

  it.each([["paid", "accepted"], ["cod_pending", "accepted"], ["paid", "refund_pending"], ["cod_pending", "delivery_failed"]] as const)("%s → %s ปิดเฉพาะใบนี้ของร้านนี้", async (from, to) => {
    set("online_orders", { data: { id: A } });
    expect(await move(from, to)).toBe(true);
    const [ack] = on("notifications");
    expect(ack.ops[0]).toEqual(["update", expect.objectContaining({ status: "acknowledged", acknowledged_by: "u1" })]);
    expect(ack.ops).toContainEqual(["eq", "store_id", "s1"]);
    expect(ack.ops).toContainEqual(["eq", "type", "new_online_order"]);
    expect(ack.ops).toContainEqual(["eq", "metadata->>onlineOrderId", A]);
  });

  it("แพ้การแย่งรับ หรือไม่ใช่การรับออเดอร์ → ไม่แตะแจ้งเตือน", async () => {
    expect(await move("paid", "accepted")).toBe(false);
    set("online_orders", { data: { id: A } });
    await move("accepted", "preparing");
    expect(on("notifications")).toHaveLength(0);
  });

  it("ปิดแจ้งเตือนไม่สำเร็จ → รับออเดอร์ยังสำเร็จ และมี log", async () => {
    set("online_orders", { data: { id: A } });
    set("notifications", { error: { message: "boom" } });
    expect(await move("paid", "accepted")).toBe(true);
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: "acknowledgeOnlineOrderNotification", level: "warn" }));
  });
});

describe("ถามสถานะ", () => {
  it("อ่านรายการรอรับไม่สำเร็จต้อง throw ไม่ใช่คืนว่าง (ไม่งั้นทุกเครื่องเงียบ)", async () => {
    set("online_orders", { error: { message: "db" } });
    await expect(listAwaitingOnlineOrders("s1")).rejects.toThrow();
    await expect(listResolvedOnlineOrderIds("s1", [A])).rejects.toThrow();
  });

  it("คืนเฉพาะใบที่พ้นสถานะรอรับ · ไม่มีเตือนค้าง = ไม่ query เพิ่ม", async () => {
    set("notifications", { data: [] });
    set("online_orders", { data: [{ id: A, status: "accepted" }, { id: B, status: "paid" }] });
    expect(await listNewNotificationsAction([A, B, "bad-id"])).toEqual({ notifications: [], resolvedOnlineOrderIds: [A], error: null });
    expect(on("online_orders")[0].ops).toContainEqual(["in", "id", [A, B]]);
    expect(on("online_orders")[0].ops).toContainEqual(["eq", "store_id", "s1"]);
    m.calls.length = 0;
    await listNewNotificationsAction();
    expect(on("online_orders")).toHaveLength(0);
  });

  it("เช็กสถานะล้ม → แจ้งเตือนอื่นยังมา และไม่มีใบไหนถูกนับว่ารับแล้ว", async () => {
    set("notifications", { data: [] });
    set("online_orders", { error: { message: "db" } });
    expect(await listNewNotificationsAction([A])).toEqual({ notifications: [], resolvedOnlineOrderIds: [], error: null });
    expect(m.log).toHaveBeenCalled();
  });
});
