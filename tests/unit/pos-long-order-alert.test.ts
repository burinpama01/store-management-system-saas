// @vitest-environment jsdom
// เสียงยาวของ JDC ใช้กับออเดอร์ออนไลน์ + ออเดอร์ QR (เจ้าของกำหนด 2026-12-19):
// ในโปรแกรม StoreOS POS บน Windows ให้โปรแกรมเล่นเอง ที่อื่นหน้าเว็บดังเสียงเดิม
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LONG_ALERT_CAPABILITY,
  LONG_ALERT_HEARTBEAT_MS,
  POS_CHANNEL,
  __resetPosLauncherForTests,
  holdPosLongAlert,
} from "@/modules/printing/launcher-direct-print";
import { usePosLongAlert } from "@/shared/notifications/alert-sound";

type Listener = (event: { data: unknown }) => void;

function installProgram(capabilities: string[]) {
  const listeners: Listener[] = [];
  const posted: Record<string, unknown>[] = [];
  (window as unknown as { chrome: unknown }).chrome = {
    webview: {
      addEventListener: (_t: string, l: Listener) => listeners.push(l),
      postMessage: (message: Record<string, unknown>) => {
        posted.push(message);
        if (message.channel === POS_CHANNEL && message.type === "hello.request") {
          setTimeout(() => listeners.forEach((l) => l({ data: { channel: POS_CHANNEL, type: "hello", version: "1.4.0", capabilities } })), 0);
        }
      },
    },
  };
  return posted;
}
const alerts = (posted: Record<string, unknown>[]) => posted.filter((m) => String(m.type).startsWith("alert.long")).map((m) => m.type);
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("long order alert in the StoreOS POS Windows program", () => {
  beforeEach(() => __resetPosLauncherForTests());
  afterEach(() => {
    delete (window as unknown as { chrome?: unknown }).chrome;
    __resetPosLauncherForTests();
    vi.useRealTimers();
  });

  it("a normal browser keeps the web sound", async () => {
    expect(await holdPosLongAlert()).toBeNull();
    const { result } = renderHook(({ on }) => usePosLongAlert(on), { initialProps: { on: true } });
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(result.current).toBe("web");
  });

  it("an older program without the capability keeps the web sound and is not sent alert messages", async () => {
    const posted = installProgram(["print.direct"]);
    const { result } = renderHook(({ on }) => usePosLongAlert(on), { initialProps: { on: true } });
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(result.current).toBe("web");
    expect(alerts(posted)).toEqual([]);
  });

  it("the program plays it: start while waiting, heartbeat, stop when acknowledged", async () => {
    vi.useFakeTimers();
    const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(5); });
    const posted = installProgram(["print.direct", LONG_ALERT_CAPABILITY]);
    const { result, rerender } = renderHook(({ on }) => usePosLongAlert(on), { initialProps: { on: false } });
    await flush();
    expect(result.current).toBe("pending");
    expect(alerts(posted)).toEqual([]);

    rerender({ on: true });
    await flush();
    expect(result.current).toBe("native");
    expect(alerts(posted)).toEqual(["alert.long.start"]);

    await act(async () => { await vi.advanceTimersByTimeAsync(LONG_ALERT_HEARTBEAT_MS); });
    expect(alerts(posted)).toEqual(["alert.long.start", "alert.long.start"]);

    rerender({ on: false });
    expect(result.current).toBe("pending");
    expect(alerts(posted).at(-1)).toBe("alert.long.stop");
    await act(async () => { await vi.advanceTimersByTimeAsync(LONG_ALERT_HEARTBEAT_MS * 2); });
    expect(alerts(posted).at(-1)).toBe("alert.long.stop"); // heartbeat หยุดด้วย
  });

  it("online tickets and the QR dialog share one player: one stopping does not silence the other", async () => {
    const posted = installProgram([LONG_ALERT_CAPABILITY]);
    const online = await holdPosLongAlert();
    const qr = await holdPosLongAlert();
    expect(online && qr).toBeTruthy();
    online!();
    online!(); // ปล่อยซ้ำไม่มีผล
    expect(alerts(posted)).not.toContain("alert.long.stop");
    qr!();
    expect(alerts(posted).filter((t) => t === "alert.long.stop")).toHaveLength(1);
  });

  it("heartbeat is well inside the program's 60 second silence cut-off and matches the C# protocol", () => {
    expect(LONG_ALERT_HEARTBEAT_MS).toBeLessThanOrEqual(30_000);
    expect(read("windows/StoreOS.PosLauncher/OnlineOrderAlert.cs")).toContain("TimeSpan.FromSeconds(60)");
    const protocol = read("windows/StoreOS.Printing/PosBridgeProtocol.cs");
    expect(protocol).toContain(`CapabilityLongAlert = "${LONG_ALERT_CAPABILITY}"`);
    expect(protocol).toContain('LongAlertStart = "alert.long.start"');
    expect(protocol).toContain('LongAlertStop = "alert.long.stop"');
  });

  it("only online + QR orders use it on the POS page, the QR dialog and the notifier", () => {
    expect(read("src/app/pos/PosTerminal.tsx")).toContain('useRepeatingAlert(onlineAlertActive && onlineAlertMode === "web", "order"');
    const dialog = read("src/app/(dashboard)/QrOrderGlobalNotifier.tsx");
    // บุฟเฟต์ (โต๊ะอยู่ในรอบบุฟเฟต์) ยังใช้เสียงเดิม
    expect(dialog).toContain("const hasQrOrder = orders.some((order) => !order.buffet);");
    expect(dialog).toContain('useRepeatingAlert(Boolean(currentOrder) && (!hasQrOrder || longAlertMode === "web"), "order"');
    expect(dialog).toContain('.from("tables").select("current_session_id")');
    expect(read("src/modules/qr-ordering/pending-qr-orders.ts")).toContain("buffet: row.table_id ? buffetTables.has(row.table_id) : false");
    expect(read("src/app/api/qr/pending/route.ts")).toContain("listPendingQrOrders(");
    const notifier = read("src/app/(dashboard)/NotificationGlobalNotifier.tsx");
    expect(notifier).toContain("usePosLongAlert(toasts.some((toast) => usesLongAlert(toast.type)))");
  });
});
