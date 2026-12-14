// @vitest-environment jsdom
// แผน Print Hub Reduction and Direct Print v1 — R3e แจ้งพิมพ์ไม่ออกในเครื่องทันที + ปุ่มพิมพ์ใหม่ (ไม่โพล)
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  POS_CHANNEL,
  __resetPosLauncherForTests,
  assertDirectPrinted,
  DIRECT_PRINT_SEE_ALERT_MESSAGE,
  DirectPrintFailedError,
  describePrintError,
  isDirectPrintFailedError,
  printDirect,
} from "@/modules/printing/launcher-direct-print";
import {
  LOCAL_PRINT_ALERT_LIMIT,
  __resetLocalPrintAlertsForTests,
  dismissLocalPrintAlert,
  getLocalPrintAlerts,
  pushLocalPrintAlert,
  retryLocalPrintAlert,
  subscribeLocalPrintAlerts,
} from "@/modules/printing/local-print-alerts";
import { printServerBuiltStationTickets } from "@/modules/printing/station-print-client";
import { printReceiptWithFallback } from "@/modules/printing/receipt-printer";

vi.mock("@/modules/printing/receipt-printer-bytes", () => ({
  buildReceiptPrinterBytes: vi.fn(async () => new Uint8Array([0x1b, 0x40])),
}));
const printReceiptAuto = vi.fn(async () => "browser");
vi.mock("@/modules/printing/print-router", () => ({ printReceiptAuto: (...args: unknown[]) => printReceiptAuto(...(args as [])) }));

type Listener = (event: { data: unknown }) => void;
type Outcome = "printed" | "failed" | "unknown";

/** โปรแกรมปลอม — ตอบผลพิมพ์ตามคิว outcomes (หมดแล้ว = printed) */
function installFakeLauncher(outcomes: Outcome[]) {
  const listeners: Listener[] = [];
  const jobs: Record<string, unknown>[] = [];
  const emit = (data: unknown) => setTimeout(() => listeners.forEach((l) => l({ data })), 0);
  (window as unknown as { chrome: unknown }).chrome = {
    webview: {
      addEventListener: (_t: string, l: Listener) => listeners.push(l),
      postMessage: (message: Record<string, unknown>) => {
        if (message.type === "hello.request") emit({ channel: POS_CHANNEL, type: "hello", version: "1.3.0", capabilities: ["print.direct", "print.usb"] });
        if (message.type === "print.job") {
          jobs.push(message);
          const outcome = outcomes.shift() ?? "printed";
          emit({
            channel: POS_CHANNEL,
            type: "print.result",
            jobId: message.jobId,
            outcome,
            error: outcome === "printed" ? null : outcome === "failed" ? "เชื่อมต่อเครื่องพิมพ์ไม่ได้" : "ส่งไม่ครบ",
            attempts: outcome === "failed" ? 3 : 1,
            elapsedMs: 100,
          });
        }
      },
    },
  };
  return jobs;
}

const fetchMock = vi.fn();
beforeEach(() => {
  __resetPosLauncherForTests();
  __resetLocalPrintAlertsForTests();
  fetchMock.mockReset();
  printReceiptAuto.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  delete (window as unknown as { chrome?: unknown }).chrome;
  vi.unstubAllGlobals();
});

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

/** fetch ปลอม: /direct-claim ตอบตามคิว, ที่เหลือ ok — เก็บ body ของทุกคำขอไว้ตรวจ */
function routeFetch(claims: unknown[]) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ url, body });
    if (url === "/api/print/direct-claim") return json(claims.shift() ?? { mode: "direct", claim: "taken", status: "printed" });
    return json({ ok: true });
  });
  return calls;
}

describe("R3e — ที่เก็บการ์ดในหน่วยความจำ", () => {
  it("ขึ้นการ์ด → แจ้งผู้ฟัง → พิมพ์ใหม่ออก = เอาการ์ดออก", async () => {
    routeFetch([]);
    const listener = vi.fn();
    subscribeLocalPrintAlerts(listener);
    const retry = vi.fn(async () => ({ outcome: "printed" as const, error: null }));
    const id = pushLocalPrintAlert({ kind: "receipt", label: "A001", outcome: "failed", error: "x", retry });
    expect(getLocalPrintAlerts()).toHaveLength(1);
    expect(listener).toHaveBeenCalled();
    await expect(retryLocalPrintAlert(id)).resolves.toBe("printed");
    expect(retry).toHaveBeenCalledTimes(1);
    expect(getLocalPrintAlerts()).toHaveLength(0);
  });

  it("พิมพ์ใหม่ยังไม่ออก = คงการ์ด นับครั้ง และอัปเดตผลล่าสุด (failed → unknown)", async () => {
    routeFetch([]);
    const id = pushLocalPrintAlert({
      kind: "kitchen",
      outcome: "failed",
      retry: async () => ({ outcome: "unknown", error: "ส่งไม่ครบ" }),
    });
    await retryLocalPrintAlert(id);
    const [alert] = getLocalPrintAlerts();
    expect(alert).toMatchObject({ outcome: "unknown", error: "ส่งไม่ครบ", retryCount: 1, retrying: false, label: "ตั๋วครัว" });
  });

  it("กดรัวระหว่างกำลังพิมพ์ไม่พิมพ์ซ้ำ", async () => {
    routeFetch([]);
    let release: (v: { outcome: "printed"; error: null }) => void = () => undefined;
    const retry = vi.fn(() => new Promise<{ outcome: "printed"; error: null }>((r) => (release = r)));
    const id = pushLocalPrintAlert({ kind: "receipt", outcome: "failed", retry });
    const first = retryLocalPrintAlert(id);
    await expect(retryLocalPrintAlert(id)).resolves.toBe("missing");
    release({ outcome: "printed", error: null });
    await first;
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("เก็บไม่เกินขีดจำกัด (งานเก่าสุดหลุด) และปิดการ์ด/ยืนยันว่าออกแล้วไม่พิมพ์", () => {
    routeFetch([]);
    const retry = vi.fn(async () => ({ outcome: "printed" as const, error: null }));
    for (let i = 0; i < LOCAL_PRINT_ALERT_LIMIT + 2; i++) pushLocalPrintAlert({ kind: "receipt", label: `B${i}`, outcome: "failed", retry });
    const list = getLocalPrintAlerts();
    expect(list).toHaveLength(LOCAL_PRINT_ALERT_LIMIT);
    expect(list[0].label).toBe("B2");
    dismissLocalPrintAlert(list[0].id, "confirmed");
    expect(getLocalPrintAlerts()).toHaveLength(LOCAL_PRINT_ALERT_LIMIT - 1);
    expect(retry).not.toHaveBeenCalled();
  });

  it("บันทึก log ไป /api/print/local-alert ตอนขึ้นการ์ด/พิมพ์ใหม่/ปิด", async () => {
    const calls = routeFetch([]);
    const id = pushLocalPrintAlert({ kind: "receipt", label: "C1", outcome: "failed", error: "e", retry: async () => ({ outcome: "printed", error: null }) });
    await retryLocalPrintAlert(id);
    const id2 = pushLocalPrintAlert({ kind: "table", outcome: "unknown", retry: async () => ({ outcome: "printed", error: null }) });
    dismissLocalPrintAlert(id2, "confirmed");
    const events = calls.filter((c) => c.url === "/api/print/local-alert").map((c) => [c.body.event, c.body.result ?? null]);
    expect(events).toEqual([
      ["shown", null],
      ["retry", "printed"],
      ["shown", null],
      ["dismissed", "confirmed"],
    ]);
  });
});

describe("R3e — ใบเสร็จพิมพ์ตรงไม่ออก", () => {
  it("printDirect ใบเสร็จไม่ออก → ขึ้นการ์ด; กดพิมพ์ใหม่ยิงงานเดิมอีกรอบโดยไม่ซ้อนการ์ด", async () => {
    routeFetch([]);
    const jobs = installFakeLauncher(["failed", "failed", "printed"]);
    const res = await printDirect({ host: "192.168.1.9", port: 9100, bytesBase64: "AAA=", kind: "receipt", label: "A009" });
    expect(res.outcome).toBe("failed");
    expect(getLocalPrintAlerts()).toHaveLength(1);
    const id = getLocalPrintAlerts()[0].id;
    await retryLocalPrintAlert(id);
    expect(getLocalPrintAlerts()).toHaveLength(1);
    expect(getLocalPrintAlerts()[0].retryCount).toBe(1);
    await retryLocalPrintAlert(id);
    expect(getLocalPrintAlerts()).toHaveLength(0);
    expect(jobs).toHaveLength(3);
    expect(jobs.every((job) => job.bytesBase64 === "AAA=" && job.host === "192.168.1.9")).toBe(true);
  });

  it("ไม่ได้เปิดในโปรแกรม StoreOS POS (ไม่มี webview) ไม่ขึ้นการ์ด — กดพิมพ์ใหม่ไปก็ไม่มีทางออก", async () => {
    routeFetch([]);
    const res = await printDirect({ host: "192.168.1.9", bytesBase64: "AAA=", kind: "receipt" });
    expect(res.outcome).toBe("failed");
    expect(getLocalPrintAlerts()).toHaveLength(0);
  });

  it("ข้อความใต้ปุ่มพิมพ์ชี้ไปที่การ์ดเมื่อพิมพ์ตรงไม่ออก", () => {
    expect(describePrintError(new DirectPrintFailedError("failed", "x"), "f")).toBe(DIRECT_PRINT_SEE_ALERT_MESSAGE);
    expect(describePrintError(new Error("อื่น"), "f")).toBe("อื่น");
    expect(readFileSync("src/app/pos/PosTerminal.tsx", "utf8")).not.toContain("browser print fallback");
  });

  it("ทดสอบพิมพ์ / ตั๋วครัว / alertOnFail=false ไม่ขึ้นการ์ดจาก printDirect", async () => {
    routeFetch([]);
    installFakeLauncher(["failed", "failed", "failed"]);
    await printDirect({ host: "h", bytesBase64: "A", kind: "test" });
    await printDirect({ host: "h", bytesBase64: "A", kind: "kitchen" });
    await printDirect({ host: "h", bytesBase64: "A", kind: "receipt", alertOnFail: false });
    expect(getLocalPrintAlerts()).toHaveLength(0);
  });

  it("assertDirectPrinted โยน DirectPrintFailedError พร้อมผล", () => {
    const fail = (() => {
      try {
        assertDirectPrinted({ outcome: "unknown", error: "ส่งไม่ครบ", attempts: 1, elapsedMs: 1 });
      } catch (error) {
        return error;
      }
    })();
    expect(isDirectPrintFailedError(fail)).toBe(true);
    expect((fail as { outcome: string }).outcome).toBe("unknown");
  });

  it("หน้าขายหลัก: พิมพ์ตรงไม่ออกไม่ส่งต่อไปพิมพ์ทางเบราว์เซอร์ (กันใบซ้ำ/หน้าพิมพ์เด้ง)", async () => {
    routeFetch([]);
    installFakeLauncher(["unknown"]);
    const printer = { id: "p1", name: "หน้าร้าน", type: "ip", ipAddress: "192.168.1.9", port: 9100, isDefault: true, paperWidth: "80mm" } as never;
    await expect(
      printReceiptWithFallback({ printers: [printer], escpos: {} as never, browser: { orderNumber: "A010", items: [] } as never }),
    ).rejects.toSatisfy(isDirectPrintFailedError);
    expect(printReceiptAuto).not.toHaveBeenCalled();
    expect(getLocalPrintAlerts()).toHaveLength(1);
  });
});

describe("R3e — ตั๋วครัวพิมพ์ตรงไม่ออก", () => {
  const ticket = { sourceKey: "station_ticket:o1:s1", stationName: "บาร์", label: "บาร์ A011", payloadB64: "QkFS" };
  const mine = { mode: "direct", claim: "mine", printer: { id: "k1", host: "192.168.1.30", port: 9100 } };

  it("failed → การ์ด; พิมพ์ใหม่ = จองใหม่ก่อนแล้วพิมพ์", async () => {
    const calls = routeFetch([mine, mine]);
    const jobs = installFakeLauncher(["failed", "printed"]);
    const res = await printServerBuiltStationTickets([ticket]);
    expect(res.failed).toHaveLength(1);
    const [alert] = getLocalPrintAlerts();
    expect(alert).toMatchObject({ kind: "kitchen", outcome: "failed", label: "บาร์ A011" });
    await retryLocalPrintAlert(alert.id);
    expect(getLocalPrintAlerts()).toHaveLength(0);
    expect(calls.filter((c) => c.url === "/api/print/direct-claim")).toHaveLength(2);
    expect(jobs).toHaveLength(2);
  });

  it("failed แล้วจออื่นพิมพ์ไปแล้ว → พิมพ์ใหม่ไม่ยิงซ้ำ ปิดการ์ด", async () => {
    routeFetch([mine, { mode: "direct", claim: "taken", status: "printed" }]);
    const jobs = installFakeLauncher(["failed"]);
    await printServerBuiltStationTickets([ticket]);
    await retryLocalPrintAlert(getLocalPrintAlerts()[0].id);
    expect(getLocalPrintAlerts()).toHaveLength(0);
    expect(jobs).toHaveLength(1);
  });

  it("unknown → พิมพ์ใหม่ยิงเครื่องเดิมตรง ๆ (ไม่จองใหม่) และแจ้ง server แบบ manualRetry", async () => {
    const calls = routeFetch([mine]);
    const jobs = installFakeLauncher(["unknown", "printed"]);
    const res = await printServerBuiltStationTickets([ticket]);
    expect(res.uncertain).toHaveLength(1);
    const [alert] = getLocalPrintAlerts();
    expect(alert.outcome).toBe("unknown");
    await retryLocalPrintAlert(alert.id);
    expect(getLocalPrintAlerts()).toHaveLength(0);
    expect(calls.filter((c) => c.url === "/api/print/direct-claim")).toHaveLength(1);
    expect(jobs[1]).toMatchObject({ host: "192.168.1.30", bytesBase64: "QkFS" });
    expect(calls.some((c) => c.url === "/api/print/direct-result" && c.body.manualRetry === true && c.body.outcome === "printed")).toBe(true);
  });

  it("จออื่นจองไว้ (taken) ไม่ขึ้นการ์ดในจอนี้", async () => {
    routeFetch([{ mode: "direct", claim: "taken", status: "unknown" }]);
    installFakeLauncher([]);
    const res = await printServerBuiltStationTickets([ticket]);
    expect(res.uncertain).toHaveLength(1);
    expect(getLocalPrintAlerts()).toHaveLength(0);
  });
});

describe("R3e — ติดตั้งการ์ดและ log ฝั่ง server", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("การ์ดอยู่ในชุดตัวเด้งกลาง (dashboard + /pos) และไม่โพล", () => {
    expect(read("src/shared/notifications/StoreAlertNotifiers.tsx")).toContain("<LocalPrintAlert />");
    const component = read("src/modules/printing/LocalPrintAlert.tsx");
    expect(component).toContain("useSyncExternalStore");
    expect(component).not.toMatch(/setInterval|fetch\(/);
  });

  it("route log ตรวจสิทธิ์ + จำกัดค่า และ direct-result บันทึก manualRetry โดยไม่แตะการจอง", () => {
    const route = read("src/app/api/print/local-alert/route.ts");
    expect(route).toContain("getOptionalResolvedCurrentPermissions");
    expect(route).toContain("local_alert_${event}");
    const result = read("src/app/api/print/direct-result/route.ts");
    const manualBlock = result.slice(result.indexOf("body.manualRetry === true"), result.indexOf("await finishDirectStationTicket"));
    expect(manualBlock).toContain("station_manual_retry_");
    expect(manualBlock).toContain("return NextResponse.json({ ok: true })");
  });
});
