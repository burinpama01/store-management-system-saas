import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ service: vi.fn(), notify: vi.fn(), log: vi.fn(), result: vi.fn() }));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServiceClient: m.service }));
vi.mock("@/modules/notifications/dispatcher", () => ({ notifyOwnerNow: m.notify }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));
import { acceptClosedBeamPayment, markLateBeamPayment, notifyLateBeamPayment } from "@/modules/payments/late-paid";

const row = { id: "g", status: "LATE_PAID", amount: "1250.50", organization_id: "org", store_id: "s", music_request_id: null, online_order_id: null, prepaid_pass_purchase_id: null, ad_order_id: null };
const input = { storeId: "s", gatewayPaymentId: "g", actorUserId: "u" };
let calls: Array<[string, ...unknown[]]> = [];
beforeEach(() => {
  vi.resetAllMocks();
  calls = [];
  const query: Record<string, unknown> = { maybeSingle: m.result };
  for (const name of ["select", "eq", "in", "is", "update"]) query[name] = (...args: unknown[]) => { calls.push([name, ...args]); return query; };
  m.service.mockResolvedValue({ from: (table: string) => { calls.push(["from", table]); return query; } });
  m.notify.mockResolvedValue(undefined);
  m.log.mockResolvedValue(undefined);
});

describe("เงิน Beam เข้าทีหลัง", () => {
  it("แจ้งร้านด้วยชนิด payment ที่มีอยู่แล้ว (ไม่ต้องเพิ่มชนิดในฐานข้อมูล)", async () => {
    m.result.mockResolvedValue({ data: row });
    await notifyLateBeamPayment("g");
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: "payment", organizationId: "org", storeId: "s", title: expect.stringContaining("฿1,250.50"), message: expect.stringContaining("คืนเงิน") }));
  });
  it("ไม่แจ้งซ้ำกับออเดอร์ออนไลน์/แพ็ก/ขอเพลง/โฆษณา หรือสถานะอื่น", async () => {
    for (const patch of [{ online_order_id: "o" }, { prepaid_pass_purchase_id: "p" }, { music_request_id: "m" }, { ad_order_id: "a" }, { order_id: "b" }, { pos_payment_id: "p" }, { status: "PAID" }]) {
      m.result.mockResolvedValueOnce({ data: { ...row, ...patch } });
      await notifyLateBeamPayment("g");
    }
    m.result.mockResolvedValueOnce({ data: null });
    await notifyLateBeamPayment("g");
    expect(m.notify).not.toHaveBeenCalled();
  });
  it("แจ้งล้มต้องไม่ทำให้ webhook ล้ม แต่ต้องมี log", async () => {
    m.result.mockResolvedValue({ data: row });
    m.notify.mockRejectedValue(new Error("push down"));
    await expect(notifyLateBeamPayment("g")).resolves.toBeUndefined();
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ source: "payments.late-paid", level: "warn" }));
  });
  it("คนที่เปลี่ยนสถานะได้จริงเท่านั้นที่แจ้ง — ถามซ้ำพร้อมกันแจ้งครั้งเดียว", async () => {
    m.result.mockResolvedValueOnce({ data: { id: "g", organization_id: "org" }, error: null }).mockResolvedValueOnce({ data: row }).mockResolvedValueOnce({ data: null, error: null });
    await markLateBeamPayment(input);
    await markLateBeamPayment(input);
    expect(m.notify).toHaveBeenCalledTimes(1);
    expect(calls).toContainEqual(["is", "order_id", null]);
    expect(calls).toContainEqual(["is", "pos_payment_id", null]);
    expect(calls).toContainEqual(["in", "status", ["CANCELLED", "EXPIRED", "FAILED"]]);
    expect(calls).toContainEqual(["eq", "store_id", "s"]);
    m.result.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    await expect(markLateBeamPayment(input)).rejects.toThrow();
  });
  it("ใช้เงินปิดบิลเดิมได้เฉพาะรายการของร้านที่ยังไม่ผูกบิล", async () => {
    m.result.mockResolvedValueOnce({ data: { id: "g", organization_id: "org" }, error: null });
    await acceptClosedBeamPayment(input);
    expect(calls).toContainEqual(["update", expect.objectContaining({ status: "PAID" })]);
    expect(calls).toContainEqual(["is", "order_id", null]);
    expect(calls).toContainEqual(["is", "pos_payment_id", null]);
    expect(calls).toContainEqual(["eq", "store_id", "s"]);
    expect(m.notify).not.toHaveBeenCalled();
    m.result.mockResolvedValueOnce({ data: null, error: null });
    await expect(acceptClosedBeamPayment(input)).rejects.toThrow("ห้ามรับเงินทางอื่น");
  });
  it("webhook แจ้งเฉพาะครั้งที่เปลี่ยนสถานะสำเร็จ (Beam ส่งซ้ำไม่แจ้งซ้ำ)", () => {
    const webhook = readFileSync("src/modules/payments/webhook-beam.ts", "utf8");
    expect(webhook).toContain('if (nextStatus === "LATE_PAID" && movedNow) await notifyLateBeamPayment(row.id);');
    expect(webhook).toMatch(/\.eq\("status", row\.status\)\s+\.select\("id"\)\s+\.maybeSingle\(\);\s+movedNow = Boolean\(moved\);/);
  });
  it("route beam-late ต้องมีสิทธิ์ POS ในร้านเดียวกัน", () => {
    const route = readFileSync("src/app/api/mobile/pos/[operation]/route.ts", "utf8");
    const block = route.slice(route.indexOf("operation==='beam-late'"), route.indexOf("operation==='beam-cancel'"));
    expect(block).toContain("ctx.storeId!==storeId||!resolved.can('pos.use')");
    expect(block).toContain("beamCancelSchema.safeParse(body)");
  });
});
