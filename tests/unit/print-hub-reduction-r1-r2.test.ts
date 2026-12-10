// แผน Print Hub Reduction and Direct Print v1 — R1 (หยุดโพล) + R2 (พิมพ์ตรงเป็นค่าเริ่มต้น)
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isHubInUse } from "@/modules/printing/hub-usage";
import {
  DirectPrintModeError,
  enqueueReceiptPrintJob,
  isDirectPrintModeError,
} from "@/modules/printing/network-print-client";

vi.mock("@/modules/printing/receipt-printer-bytes", () => ({
  buildReceiptPrinterBytes: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));
vi.mock("@/modules/printing/launcher-direct-print", () => ({
  isDirectPrintAvailable: vi.fn(async () => false),
  isDirectPrintablePrinter: vi.fn(() => false),
  printDirect: vi.fn(),
  assertDirectPrinted: vi.fn(),
}));


describe("R1 — isHubInUse", () => {
  it("โหมด hub = ตรวจคิวต่อ แม้ Hub ออฟไลน์นาน (งานเคลมค้างต้องกลายเป็น unknown ให้คนตัดสิน)", () => {
    expect(isHubInUse({ printMode: "hub" })).toBe(true);
  });

  it("โหมดพิมพ์ตรง = ไม่ใช้ Hub", () => {
    expect(isHubInUse({ printMode: "direct" })).toBe(false);
  });

  it("queue-health ตอบเร็วด้วย hubInUse=false ก่อนเรียก getHubStatus", () => {
    const route = readFileSync("src/app/api/print/queue-health/route.ts", "utf8");
    expect(route.indexOf("getStoreHubInUse(")).toBeGreaterThan(-1);
    expect(route.indexOf("getStoreHubInUse(")).toBeLessThan(route.indexOf("getHubStatus(ctx.storeId)"));
  });

  it("หน้าตั้งค่า Print Hub ไม่ถามสถานะตอนแท็บถูกซ่อน", () => {
    const manager = readFileSync("src/app/(dashboard)/settings/print-hub/PrintHubManager.tsx", "utf8");
    expect(manager).toContain('document.visibilityState === "visible"');
  });
});

describe("R2 — พิมพ์ตรงเป็นค่าเริ่มต้น", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("migration ตั้ง default + ย้ายร้าน hub ทั้งหมด", () => {
    const sql = readFileSync("supabase/migrations/20261222120000_print_mode_direct_default.sql", "utf8");
    expect(sql).toMatch(/alter column print_mode set default 'direct'/);
    expect(sql).toMatch(/set print_mode = 'direct'\s+where print_mode = 'hub'/);
  });

  it("server ปฏิเสธเพราะโหมดพิมพ์ตรง → DirectPrintModeError (ให้เครื่องนี้พิมพ์เอง)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({ error: "ร้านนี้พิมพ์ตรง", printMode: "direct" }),
      }),
    );
    const error = await enqueueReceiptPrintJob("printer-1", { orderNumber: "A1" } as never).catch((e: unknown) => e);
    expect(isDirectPrintModeError(error)).toBe(true);
    expect(error).toBeInstanceOf(DirectPrintModeError);
  });

  it("409 อื่นที่ไม่ใช่โหมดพิมพ์ตรง ยังเป็น error ปกติ", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: "อื่น ๆ" }) }),
    );
    const error = await enqueueReceiptPrintJob("printer-1", { orderNumber: "A1" } as never).catch((e: unknown) => e);
    expect(isDirectPrintModeError(error)).toBe(false);
  });

  it("ตั้งโหมดพิมพ์ตรงไม่บังคับมีเครื่องพิมพ์ IP แล้ว", () => {
    const action = readFileSync("src/app/(dashboard)/settings/receipt/print-mode-actions.ts", "utf8");
    expect(action).not.toContain("hasIpPrinter");
  });
});

describe("R2 — รอบแก้หลังรีวิว", () => {
  it("หน้าขายรวม: ร้านโหมดพิมพ์ตรงไม่สร้างงานเข้าคิว Hub (settle + reprint)", () => {
    const src = readFileSync("src/modules/unified-pos/print-intent.ts", "utf8");
    const settle = src.slice(src.indexOf("export async function resolveSettlementPrintIntent"));
    expect(settle.indexOf('getStorePrintMode(storeId)) === "direct"')).toBeGreaterThan(-1);
    expect(settle.indexOf('getStorePrintMode(storeId)) === "direct"')).toBeLessThan(settle.indexOf("enqueuePrintJob("));
    const reprint = src.slice(src.indexOf("export async function reprintUnifiedPosReceipt"));
    expect(reprint.indexOf('getStorePrintMode(storeId)) === "direct"')).toBeLessThan(reprint.indexOf("enqueuePrintJob("));
  });

  it("หน้าตั้งค่า Print Hub: ปุ่มทดสอบบอกให้เปลี่ยนโหมดก่อนเมื่อร้านพิมพ์ตรง", () => {
    expect(readFileSync("src/app/(dashboard)/settings/print-hub/page.tsx", "utf8")).toContain('hubDisabled={printMode === "direct"}');
  });
});

describe("R2 — ตั๋วครัว QR บนจอที่ไม่ใช่โปรแกรม StoreOS POS", () => {
  it("ตัวแจ้งเตือน QR ไม่เตือน leftToLauncher (โปรแกรมบนเครื่องแคชเชียร์เห็นออเดอร์ QR เอง)", () => {
    const src = readFileSync("src/app/(dashboard)/QrOrderGlobalNotifier.tsx", "utf8");
    expect(src).toContain("describeStationPrintResult({ ...res, leftToLauncher: 0 })");
  });
});
