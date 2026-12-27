// @vitest-environment jsdom
// ออเดอร์ออนไลน์: เครื่องหนึ่งกดรับ/ยกเลิก → เครื่องอื่นหยุดเสียง+แถบเอง · ยังมีใบอื่น/ถามไม่สำเร็จ = ร้องต่อ
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  list: vi.fn(),
  pending: vi.fn(),
  full: vi.fn(),
  ring: vi.fn(),
  onEvent: null as null | ((payload: unknown) => void),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/server/integrations/supabase/client", () => ({ getSupabaseBrowserClient: () => ({}) }));
vi.mock("@/shared/realtime/realtime-client", () => ({
  managedRealtimeSubscription: (o: { onEvent: (payload: unknown) => void }) => {
    m.onEvent = o.onEvent;
    return () => undefined;
  },
}));
vi.mock("@/app/(dashboard)/notifications/actions", () => ({ listNewNotificationsAction: m.list }));
vi.mock("@/app/(dashboard)/notifications/NotificationCenter", () => ({ metaFor: () => ({ label: "ออเดอร์", emoji: "🌐" }) }));
vi.mock("@/shared/notifications/alert-sound", async (original) => ({
  ...(await original<object>()),
  usePosLongAlert: (active: boolean) => (active ? "web" : "pending"),
  useRepeatingAlert: m.ring,
}));
vi.mock("@/app/(dashboard)/website/orders/actions", () => ({ pendingOnlineOrdersAction: m.pending, listOnlineOrdersAction: m.full }));
vi.mock("@/app/(dashboard)/delivery/print-kitchen", () => ({ printKitchenForOrder: vi.fn() }));
vi.mock("@/app/(dashboard)/website/orders/RiderPicker", () => ({ RiderPicker: () => null }));
vi.mock("@/app/(dashboard)/website/orders/CodControls", () => ({ CodBeamQrPanel: () => null, CodCollectPicker: () => null, CodFailButton: () => null }));

import { NotificationGlobalNotifier } from "@/app/(dashboard)/NotificationGlobalNotifier";
import { useOnlineOrderTickets } from "@/app/pos/OnlineOrderTickets";
import { ONLINE_ORDER_AWAITING_EVENT, ONLINE_ORDER_REFRESH_EVENT } from "@/app/pos/online-order-events";
import { AWAITING_ONLINE_ORDERS_LIMIT, dropAlertsNotAwaiting } from "@/shared/notifications/online-order-alert";

const A = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5a";
const B = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5b";
const row = (order: string, message: string, status = "new") => ({
  id: `n-${order}`, type: "new_online_order", title: null, message, status,
  created_at: new Date(Date.now() + 1000).toISOString(), metadata: { onlineOrderId: order },
});
const emit = (eventType: string, r: unknown) => act(async () => { m.onEvent?.({ eventType, new: r, old: null }); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const ringing = () => m.ring.mock.calls.at(-1)?.[0];
const answer = (...resolved: string[]) => ({ notifications: [], resolvedOnlineOrderIds: resolved, error: null });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  m.list.mockReset().mockResolvedValue(answer());
  m.pending.mockReset().mockResolvedValue({ orders: [], cashHeld: [], error: null });
  m.full.mockReset().mockResolvedValue({ orders: [], error: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("ตัวแจ้งเตือนกลาง", () => {
  const start = async () => {
    render(<NotificationGlobalNotifier storeId="s1" />);
    await emit("INSERT", row(A, "ใบ A"));
    expect(ringing()).toBe(true);
  };

  it("realtime: แจ้งเตือนถูกปิดเพราะเครื่องอื่นรับ → เช็กสถานะแล้วหยุดทันที", async () => {
    await start();
    m.list.mockResolvedValue(answer(A));
    await emit("UPDATE", row(A, "ใบ A", "acknowledged"));
    await wait(300);
    expect(m.list).toHaveBeenCalledExactlyOnceWith([A]);
    expect(screen.queryByText("ใบ A")).toBeNull();
    expect(ringing()).toBe(false);
  });

  it("กด 'รับทราบ' ในศูนย์แจ้งเตือนแต่ยังไม่มีใครรับออเดอร์ → ร้องต่อ", async () => {
    await start();
    await emit("UPDATE", row(A, "ใบ A", "acknowledged"));
    await wait(300);
    expect(ringing()).toBe(true);
  });

  it("realtime ล่ม → รอบถามเดิม 25 วิ หยุดให้ และใบที่ยังรอร้องต่อ", async () => {
    await start();
    await emit("INSERT", row(B, "ใบ B"));
    m.list.mockResolvedValue(answer(A));
    await wait(25_000);
    expect(m.list).toHaveBeenCalledExactlyOnceWith([A, B]);
    expect(screen.queryByText("ใบ A")).toBeNull();
    expect(screen.getByText("ใบ B")).toBeTruthy();
    expect(ringing()).toBe(true);
  });

  it("เน็ตหลุด/ถามไม่สำเร็จ → ไม่เงียบ", async () => {
    await start();
    m.list.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ...answer(A), error: "ล้ม" });
    await wait(50_000);
    expect(m.list).toHaveBeenCalledTimes(2);
    expect(ringing()).toBe(true);
  });

  it("ใช้รายการรอรับจากหน้า POS · ใบที่เด้งหลังเริ่มถามไม่ถูกตัด", async () => {
    await start();
    const send = (startedAt: number) => act(async () => {
      window.dispatchEvent(new CustomEvent(ONLINE_ORDER_AWAITING_EVENT, { detail: { awaitingIds: [], startedAt } }));
    });
    await send(Date.now() - 1);
    expect(ringing()).toBe(true);
    await send(Date.now() + 1);
    expect(ringing()).toBe(false);
  });

  it("รายการรอรับเต็มจำนวน = อาจถูกตัด ห้ามสรุปว่ารับแล้ว", () => {
    const items = [{ type: "new_online_order", onlineOrderId: A, shownAt: 1 }];
    const awaitingIds = Array.from({ length: AWAITING_ONLINE_ORDERS_LIMIT }, (_, i) => `x${i}`);
    expect(dropAlertsNotAwaiting(items, { awaitingIds, startedAt: 9 })).toBe(items);
    expect(dropAlertsNotAwaiting([{ ...items[0], type: "new_qr_order" }], { awaitingIds: [], startedAt: 9 })).toHaveLength(1);
  });
});

describe("รายการรอรับบนหน้า POS", () => {
  const one = { orders: [{ id: A, orderCode: "W1" }], cashHeld: [], error: null };

  it("ได้ event จากเครื่องอื่น → อัปเดตทันที · คำตอบเก่าที่มาช้าไม่ทับ", async () => {
    m.pending.mockResolvedValue(one);
    const { result } = renderHook(() => useOnlineOrderTickets(true));
    await wait(0);
    expect(result.current.awaiting).toHaveLength(1);
    let late: (v: unknown) => void = () => undefined;
    m.pending.mockReturnValueOnce(new Promise((resolve) => { late = resolve; })).mockResolvedValue({ ...one, orders: [] });
    await wait(15_000);
    await act(async () => { window.dispatchEvent(new Event(ONLINE_ORDER_REFRESH_EVENT)); });
    expect(result.current.awaiting).toHaveLength(0);
    await act(async () => { late(one); });
    expect(result.current.awaiting).toHaveLength(0);
  });

  it("ถามไม่สำเร็จ → รายการเดิมอยู่ครบ และไม่บอกตัวแจ้งเตือนให้หยุด", async () => {
    m.pending.mockResolvedValue(one);
    const { result } = renderHook(() => useOnlineOrderTickets(true));
    await wait(0);
    const heard = vi.fn();
    window.addEventListener(ONLINE_ORDER_AWAITING_EVENT, heard);
    m.pending.mockResolvedValueOnce({ orders: [], cashHeld: [], error: "ล้ม" }).mockRejectedValue(new Error("offline"));
    await wait(30_000);
    window.removeEventListener(ONLINE_ORDER_AWAITING_EVENT, heard);
    expect(result.current.awaiting).toHaveLength(1);
    expect(heard).not.toHaveBeenCalled();
  });
});

it("ทั้งเส้นบนหน้า POS: เครื่องอื่นรับ → แถบ/เสียงทั้งสองตัวหยุดใน 300 มิลลิวินาที แม้รอบถามของตัวแจ้งเตือนล้ม", async () => {
  const waiting = { orders: [{ id: A, orderCode: "W1" }], cashHeld: [], error: null };
  m.pending.mockResolvedValue(waiting);
  const seen: number[] = [];
  function Pos() {
    seen.push(useOnlineOrderTickets(true).awaiting.length);
    return <NotificationGlobalNotifier storeId="s1" />;
  }
  render(<Pos />);
  await emit("INSERT", row(A, "ใบ A"));
  await wait(1);
  expect([ringing(), seen.at(-1)]).toEqual([true, 1]);
  m.pending.mockResolvedValue({ ...waiting, orders: [] });
  m.list.mockRejectedValue(new Error("offline"));
  await emit("UPDATE", row(A, "ใบ A", "acknowledged"));
  await wait(300);
  expect([ringing(), seen.at(-1)]).toEqual([false, 0]);
  expect(screen.queryByText("ใบ A")).toBeNull();
});
