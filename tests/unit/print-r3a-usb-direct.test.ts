// @vitest-environment jsdom
// แผน Print Hub Reduction and Direct Print v1 — R3a พิมพ์ USB ผ่านคิวเครื่องพิมพ์ของ Windows ในโปรแกรม StoreOS POS 1.3.0+
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  POS_CHANNEL,
  __resetPosLauncherForTests,
  isDirectTargetAvailable,
  listLauncherUsbPrinters,
  printDirect,
} from "@/modules/printing/launcher-direct-print";
import { directTargetForPrinter, directTargetForPrinterRow, toDirectPrinterRef } from "@/modules/printing/direct-print-target";
import { enqueueReceiptPrintJob } from "@/modules/printing/network-print-client";

vi.mock("@/modules/printing/receipt-printer-bytes", () => ({
  buildReceiptPrinterBytes: vi.fn(async () => new Uint8Array([0x1b, 0x40])),
}));

type Listener = (event: { data: unknown }) => void;

function installFakeLauncher(capabilities: string[]) {
  const listeners: Listener[] = [];
  const posted: Record<string, unknown>[] = [];
  const emit = (data: unknown) => setTimeout(() => listeners.forEach((l) => l({ data })), 0);
  (window as unknown as { chrome: unknown }).chrome = {
    webview: {
      addEventListener: (_t: string, l: Listener) => listeners.push(l),
      postMessage: (message: Record<string, unknown>) => {
        posted.push(message);
        if (message.type === "hello.request") emit({ channel: POS_CHANNEL, type: "hello", version: "1.3.0", capabilities });
        if (message.type === "print.job") {
          emit({ channel: POS_CHANNEL, type: "print.result", jobId: message.jobId, outcome: "printed", error: null, attempts: 1, elapsedMs: 300, device: "USB: XP-58" });
        }
        if (message.type === "printers.usb") {
          emit({
            channel: POS_CHANNEL,
            type: "printers.usb",
            requestId: message.requestId,
            auto: "XP-58",
            printers: [
              { name: "XP-58", port: "USB001", offline: false, candidate: true },
              { name: "Microsoft Print to PDF", port: "PORTPROMPT:", offline: false, candidate: false },
            ],
          });
        }
      },
    },
  };
  return posted;
}

const usbPrinter = { id: "u1", type: "usb", hubUsbEnabled: true, hubUsbName: "XP-58", hubUsbBindingPolicy: "auto_single", paperWidth: "58mm" } as never;

beforeEach(() => __resetPosLauncherForTests());
afterEach(() => {
  delete (window as unknown as { chrome?: unknown }).chrome;
});

describe("R3a — ปลายทางพิมพ์ตรงของเครื่องพิมพ์", () => {
  it("IP / USB (ตรวจจับเอง vs ร้านเลือกเอง) / เบราว์เซอร์", () => {
    expect(directTargetForPrinter({ type: "ip", ipAddress: "192.168.1.20", port: 9101 })).toEqual({ kind: "ip", host: "192.168.1.20", port: 9101 });
    expect(directTargetForPrinter({ type: "usb", hubUsbEnabled: true })).toEqual({ kind: "usb", usb: { name: null, auto: true } });
    expect(directTargetForPrinter({ type: "usb", hubUsbEnabled: true, hubUsbName: "XP-80", hubUsbBindingPolicy: "manual" })).toEqual({
      kind: "usb",
      usb: { name: "XP-80", auto: false },
    });
    // USB แบบ WebUSB เดิม (ไม่ได้เปิด spooler) ไม่ใช่ปลายทางพิมพ์ตรง
    expect(directTargetForPrinter({ type: "usb", hubUsbEnabled: false })).toBeNull();
    expect(directTargetForPrinter({ type: "browser" })).toBeNull();
  });

  it("แถวฐานข้อมูล → อ้างอิงเครื่องพิมพ์ที่ส่งให้จอ (IP คงรูปเดิม {id, host, port})", () => {
    const ip = directTargetForPrinterRow({ type: "ip", ip_address: "192.168.1.10", port: null });
    expect(toDirectPrinterRef("p0", ip!)).toEqual({ id: "p0", host: "192.168.1.10", port: 9100 });
    const usb = directTargetForPrinterRow({ type: "usb", hub_usb_enabled: true, hub_usb_name: null, hub_usb_binding_policy: "auto_single" });
    expect(toDirectPrinterRef("u1", usb!)).toEqual({ id: "u1", usb: { name: null, auto: true } });
  });
});

describe("R3a — ช่อง storeos.pos", () => {
  it("งาน USB ส่ง target usb + ชื่อ + นโยบาย ไม่ส่ง host", async () => {
    const posted = installFakeLauncher(["print.direct", "print.usb"]);
    const result = await printDirect({ printerId: "u1", usb: { name: "XP-58", auto: false }, bytesBase64: "G0A=", kind: "receipt" });
    expect(result.outcome).toBe("printed");
    const job = posted.find((m) => m.type === "print.job")!;
    expect(job).toMatchObject({ target: "usb", usbName: "XP-58", usbAuto: false });
    expect(job).not.toHaveProperty("host");
  });

  it("USB ต้องโปรแกรมที่ประกาศ print.usb (1.3.0+) — รุ่น 1.2 ยังพิมพ์ IP ได้", async () => {
    installFakeLauncher(["print.direct"]);
    expect(await isDirectTargetAvailable({ kind: "usb", usb: { name: null, auto: true } })).toBe(false);
    expect(await isDirectTargetAvailable({ kind: "ip", host: "192.168.1.20", port: 9100 })).toBe(true);
  });

  it("ใบเสร็จเครื่องพิมพ์ USB ในโปรแกรม 1.3.0 = พิมพ์ตรง ไม่เรียก /api/print/enqueue", async () => {
    const posted = installFakeLauncher(["print.direct", "print.usb"]);
    const fetcher = vi.fn();
    const res = await enqueueReceiptPrintJob("u1", { orderNumber: "0001" } as never, { printer: usbPrinter, fetcher });
    expect(res.direct).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(posted.find((m) => m.type === "print.job")).toMatchObject({ target: "usb", usbName: "XP-58", usbAuto: true });
  });

  it("รายชื่อเครื่องพิมพ์ใน Windows สำหรับหน้าตั้งค่า", async () => {
    installFakeLauncher(["print.direct", "print.usb"]);
    const listed = await listLauncherUsbPrinters();
    expect(listed?.auto).toBe("XP-58");
    expect(listed?.printers.map((p) => p.candidate)).toEqual([true, false]);
  });

  it("โปรแกรมรุ่นเก่า = ไม่มีรายชื่อ (null)", async () => {
    installFakeLauncher(["print.direct"]);
    expect(await listLauncherUsbPrinters()).toBeNull();
  });
});

describe("R3a — server/ทางเดินโค้ด", () => {
  it("direct-claim รับเครื่องพิมพ์ USB ของสถานี และส่ง ref (IP หรือ USB)", () => {
    const src = readFileSync("src/app/api/print/direct-claim/route.ts", "utf8");
    expect(src).toContain("directTargetForPrinter(printer)");
    expect(src).toContain("printer: toDirectPrinterRef(printer.id, target, printer)");
  });

  it("ตั๋วครัว USB ในโปรแกรมรุ่นเก่า = failed (ปล่อยการจอง) ไม่ยิงงาน", () => {
    const src = readFileSync("src/modules/printing/station-print-client.ts", "utf8");
    const fn = src.slice(src.indexOf("async function printToRef"), src.indexOf("/** ตั๋วที่พิมพ์ตรงได้"));
    expect(fn.indexOf("isDirectUsbAvailable()")).toBeLessThan(fn.indexOf("printDirect("));
    expect(fn).toContain('outcome: "failed", error: USB_NEEDS_UPDATE_MESSAGE');
  });

  it("หน้าขายรวม: อ่านคอลัมน์ USB ของเครื่องพิมพ์ (ไม่งั้นเครื่อง USB ถูกข้ามเงียบ)", () => {
    const src = readFileSync("src/modules/unified-pos/print-intent.ts", "utf8");
    expect(src).toContain('hub_bluetooth_port, hub_usb_enabled, hub_usb_name, hub_usb_binding_policy, feed_lines, ticket_copies")');
  });

  it("หน้าขายหลัก: เครื่องพิมพ์ USB ส่ง printer ไปให้เลือกทางตรง", () => {
    const src = readFileSync("src/modules/printing/receipt-printer.ts", "utf8");
    expect(src).toContain("{ printer: configuredPrinter }");
  });

  it("หน้าตั้งค่าเครื่องพิมพ์ร้านโหมดพิมพ์ตรงดึงรายชื่อ USB จากโปรแกรม", () => {
    const src = readFileSync("src/app/(dashboard)/settings/print-hub/PrintHubManager.tsx", "utf8");
    expect(src).toContain("listLauncherUsbPrinters()");
    expect(src).toContain("launcherMode={hubDisabled}");
  });
});
