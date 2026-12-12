// @vitest-environment jsdom
// แผน Print Hub Reduction and Direct Print v1 — R3b ครัวสำรอง + หน้าขายรวมพิมพ์ตรง
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
function builder(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let limitN = Infinity;
  const rows = () => (tables[table] ??= []);
  const run = () => rows().filter((r) => filters.every((f) => f(r))).slice(0, limitN);
  const api = {
    select: () => api,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), api),
    not: (k: string) => (filters.push((r) => r[k] !== null && r[k] !== undefined), api),
    limit: (n: number) => ((limitN = n), api),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (resolve: (v: { data: Row[]; error: null }) => unknown) => resolve({ data: run(), error: null }),
  };
  return api;
}
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({ from: (t: string) => builder(t) }),
}));
vi.mock("@/modules/printing/receipt-printer-bytes", () => ({
  buildReceiptPrinterBytes: vi.fn(async () => new Uint8Array([0x1b, 0x40])),
}));
const launcher = vi.hoisted(() => ({
  available: true,
  outcomes: [] as Array<"printed" | "failed" | "unknown">,
  printed: [] as Array<{ host: string; bytesBase64: string; kind: string }>,
}));
vi.mock("@/modules/printing/launcher-direct-print", () => ({
  isDirectPrintAvailable: async () => launcher.available,
  printDirect: async (req: { host: string; bytesBase64: string; kind: string }) => {
    launcher.printed.push(req);
    const outcome = launcher.outcomes.shift() ?? "printed";
    return { outcome, error: outcome === "printed" ? null : "ไม่ตอบ", attempts: 1, elapsedMs: 900 };
  },
}));

import {
  clearKitchenFailoverCache,
  isKitchenFailoverEnabled,
  resolveKitchenFailoverPrinter,
} from "@/modules/printing/direct-print-repository";
import { KITCHEN_BACKUP_BANNER, prependKitchenBackupBanner, shouldUseKitchenFailover } from "@/modules/printing/kitchen-failover";
import {
  describeStationPrintResult,
  enqueueStationTickets,
  printServerBuiltStationTickets,
  stationPrintNeedsAttention,
} from "@/modules/printing/station-print-client";
import { printUnifiedLocal } from "@/modules/unified-pos/local-print-client";

const STORE = "22222222-2222-4222-8222-222222222222";
const ORG = "33333333-3333-4333-8333-333333333333";
const KEY = "station_ticket:44444444-4444-4444-8444-444444444444:55555555-5555-4555-8555-555555555555";
const job = { sourceKey: KEY, printerId: "p1", stationId: "s1", stationName: "ครัว", receipt: { orderNumber: "261211-0001" } } as never;
const STATION = { id: "p1", host: "192.168.1.21", port: 9100 };
const FRONT = { id: "p0", host: "192.168.1.10", port: 9100 };

function stubFetch(claim: Record<string, unknown>) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    if (url === "/api/print/direct-claim") return new Response(JSON.stringify(claim), { status: 200 });
    return new Response("{}", { status: 200 });
  }));
  return calls;
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  clearKitchenFailoverCache();
  launcher.available = true;
  launcher.outcomes = [];
  launcher.printed = [];
});
afterEach(() => vi.unstubAllGlobals());

describe("R3b — ครัวสำรอง: ตั้งค่า", () => {
  it("อัตโนมัติ = เปิดเมื่อสถานีที่ผูกเครื่องพิมพ์ ≤ 1 / ร้านเลือกเองชนะเสมอ", () => {
    expect(isKitchenFailoverEnabled(null, 0)).toBe(true);
    expect(isKitchenFailoverEnabled(null, 1)).toBe(true);
    expect(isKitchenFailoverEnabled(null, 2)).toBe(false);
    expect(isKitchenFailoverEnabled(true, 3)).toBe(true);
    expect(isKitchenFailoverEnabled(false, 1)).toBe(false);
  });

  it("เครื่องสำรอง = เครื่องหลัก IP ที่ไม่ใช่เครื่องของสถานี", async () => {
    tables.receipt_settings = [{ store_id: STORE, kitchen_failover: null }];
    tables.kitchen_stations = [{ id: "s1", store_id: STORE, printer_id: "p1" }];
    tables.printers = [{ id: "p0", store_id: STORE, organization_id: ORG, is_default: true, type: "ip", ip_address: "192.168.1.10", port: 9100 }];
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toEqual(FRONT);
    // เครื่องหลักคือเครื่องเดียวกับของสถานี = ไม่มีที่สำรอง
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p0" })).toBeNull();
  });

  it("หลายสถานี (อัตโนมัติ) / ปิดเอง / เครื่องหลักไม่ใช่ IP = ไม่มีเครื่องสำรอง", async () => {
    tables.receipt_settings = [{ store_id: STORE, kitchen_failover: null }];
    tables.kitchen_stations = [
      { id: "s1", store_id: STORE, printer_id: "p1" },
      { id: "s2", store_id: STORE, printer_id: "p2" },
    ];
    tables.printers = [{ id: "p0", store_id: STORE, organization_id: ORG, is_default: true, type: "ip", ip_address: "192.168.1.10", port: 9100 }];
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toBeNull();
    clearKitchenFailoverCache(STORE);
    tables.kitchen_stations = [{ id: "s1", store_id: STORE, printer_id: "p1" }];
    tables.receipt_settings = [{ store_id: STORE, kitchen_failover: false }];
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toBeNull();
    clearKitchenFailoverCache(STORE);
    tables.receipt_settings = [{ store_id: STORE, kitchen_failover: true }];
    tables.printers = [{ id: "p0", store_id: STORE, organization_id: ORG, is_default: true, type: "bluetooth", ip_address: null, port: null }];
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toBeNull();
  });

  it("ป้าย KITCHEN BACKUP นำหน้า ไบต์ตั๋วเดิมไม่ถูกแตะ", () => {
    const original = btoa(String.fromCharCode(0x1b, 0x40, 0x41));
    const merged = atob(prependKitchenBackupBanner(original));
    expect(merged).toContain(KITCHEN_BACKUP_BANNER.trim());
    expect(merged.endsWith(String.fromCharCode(0x1b, 0x40, 0x41))).toBe(true);
  });

  it("ส่งเครื่องสำรองเฉพาะผล failed (unknown อาจออกกระดาษแล้ว — ห้าม)", () => {
    expect(shouldUseKitchenFailover("failed", true)).toBe(true);
    expect(shouldUseKitchenFailover("unknown", true)).toBe(false);
    expect(shouldUseKitchenFailover("printed", true)).toBe(false);
    expect(shouldUseKitchenFailover("failed", false)).toBe(false);
  });

  it("หน้าตั้งค่ามีตัวเลือกครัวสำรอง 3 แบบ + migration เพิ่มคอลัมน์ว่างได้", () => {
    const form = readFileSync("src/app/(dashboard)/settings/receipt/ReceiptSettingsForm.tsx", "utf8");
    expect(form).toContain('name="kitchenFailover"');
    const sql = readFileSync("supabase/migrations/20261223120000_kitchen_failover.sql", "utf8");
    expect(sql).toMatch(/add column if not exists kitchen_failover boolean;/);
  });
});

describe("R3b — ครัวสำรอง: แคช", () => {
  it("ค่าตั้งแคช 60 วิ (ไม่ query ทุกตั๋ว) และล้างแคชแล้วได้ค่าใหม่", async () => {
    tables.receipt_settings = [{ store_id: STORE, kitchen_failover: true }];
    tables.kitchen_stations = [{ id: "s1", store_id: STORE, printer_id: "p1" }];
    tables.printers = [{ id: "p0", store_id: STORE, organization_id: ORG, is_default: true, type: "ip", ip_address: "192.168.1.10", port: 9100 }];
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toEqual(FRONT);
    tables.receipt_settings = [{ store_id: STORE, kitchen_failover: false }];
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toEqual(FRONT);
    clearKitchenFailoverCache(STORE);
    expect(await resolveKitchenFailoverPrinter({ storeId: STORE, organizationId: ORG, stationPrinterId: "p1" })).toBeNull();
  });
});

describe("R3b — ครัวสำรอง: พิมพ์", () => {
  it("เครื่องครัวและเครื่องสำรองล้มทั้งคู่ = failed ไม่นับเป็นครัวสำรอง", async () => {
    launcher.outcomes = ["failed", "failed"];
    stubFetch({ mode: "direct", claim: "mine", printer: STATION, fallbackPrinter: FRONT });
    const result = await enqueueStationTickets([job]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].error).toContain("เครื่องสำรอง");
    expect(result.failoverStations ?? []).toHaveLength(0);
  });

  it("หน้าขายรวม + ครัวสำรอง: ไบต์จาก server ก็ส่งเครื่องสำรองได้", async () => {
    launcher.outcomes = ["failed", "printed"];
    stubFetch({ mode: "direct", claim: "mine", printer: STATION, fallbackPrinter: FRONT });
    const result = await printServerBuiltStationTickets([{ sourceKey: KEY, stationName: "ครัว", label: "ครัว 1", payloadB64: btoa("x") }]);
    expect(result.failoverStations).toEqual(["ครัว"]);
    expect(launcher.printed.map((p) => p.host)).toEqual([STATION.host, FRONT.host]);
  });

  it("ร้านเปลี่ยนกลับเป็นโหมด hub ระหว่างทาง = หยุดถามตั้งแต่ตั๋วแรก", async () => {
    const calls = stubFetch({ mode: "hub" });
    const tickets = ["ครัว", "บาร์", "ของหวาน"].map((name) => ({ sourceKey: KEY, stationName: name, label: name, payloadB64: btoa("x") }));
    const result = await printServerBuiltStationTickets(tickets);
    expect(calls).toHaveLength(1);
    expect(result.failed).toHaveLength(3);
  });

  it("เครื่องครัวเชื่อมต่อไม่ได้ → พิมพ์ที่เครื่องหน้าร้านพร้อมป้าย + เตือนพนักงาน + รายงาน failover", async () => {
    launcher.outcomes = ["failed", "printed"];
    const calls = stubFetch({ mode: "direct", claim: "mine", printer: STATION, fallbackPrinter: FRONT });
    const result = await enqueueStationTickets([job]);
    expect(launcher.printed.map((p) => p.host)).toEqual([STATION.host, FRONT.host]);
    expect(atob(launcher.printed[1].bytesBase64)).toContain("KITCHEN BACKUP");
    expect(result.printedDirect).toBe(1);
    expect(result.failoverStations).toEqual(["ครัว"]);
    expect(stationPrintNeedsAttention(result)).toBe(true);
    expect(describeStationPrintResult(result)).toContain("ตั๋วออกที่เครื่องหน้าร้านแทน");
    expect(calls.at(-1)?.body).toMatchObject({ sourceKey: KEY, outcome: "printed", failover: true });
  });

  it("ผล unknown ไม่ส่งเครื่องสำรอง (กันตั๋วซ้ำสองที่)", async () => {
    launcher.outcomes = ["unknown"];
    stubFetch({ mode: "direct", claim: "mine", printer: STATION, fallbackPrinter: FRONT });
    const result = await enqueueStationTickets([job]);
    expect(launcher.printed).toHaveLength(1);
    expect(result.uncertain).toEqual([{ stationName: "ครัว" }]);
  });

  it("ไม่มีเครื่องสำรอง = พฤติกรรมเดิม แจ้งล้มเหลว", async () => {
    launcher.outcomes = ["failed"];
    const calls = stubFetch({ mode: "direct", claim: "mine", printer: STATION });
    const result = await enqueueStationTickets([job]);
    expect(launcher.printed).toHaveLength(1);
    expect(result.failed).toHaveLength(1);
    expect(calls.filter((c) => c.url === "/api/print/direct-result").at(-1)?.body).toMatchObject({ outcome: "failed", failover: false });
    // R3e: ไม่ออก = ขึ้นการ์ดพิมพ์ใหม่ในเครื่อง (บันทึก log ด้วย)
    expect(calls.some((c) => c.url === "/api/print/local-alert" && c.body.event === "shown")).toBe(true);
  });
});

describe("R3 — หน้าขายรวม (unified POS) พิมพ์ตรง", () => {
  const ticket = { sourceKey: KEY, stationName: "ครัว", label: "ครัว 0001", payloadB64: btoa("x") };

  it("เครื่องที่ไม่ใช่โปรแกรม StoreOS POS = ไม่พิมพ์ และต้องเตือน", async () => {
    launcher.available = false;
    const res = await printServerBuiltStationTickets([ticket]);
    expect(res.leftToLauncher).toBe(1);
    const outcome = await printUnifiedLocal({ receipt: { payloadB64: btoa("r"), printer: FRONT }, stations: [] }, "ref");
    expect(outcome.needsAttention).toBe(true);
    expect(launcher.printed).toHaveLength(0);
  });

  it("โปรแกรม StoreOS POS: พิมพ์ใบเสร็จ + จองแล้วพิมพ์ตั๋วครัวด้วยคีย์เดียวกับหน้าขายหลัก", async () => {
    const calls = stubFetch({ mode: "direct", claim: "mine", printer: STATION });
    const outcome = await printUnifiedLocal({ receipt: { payloadB64: btoa("r"), printer: FRONT }, stations: [ticket] }, "ref");
    expect(launcher.printed.map((p) => p.kind)).toEqual(["receipt", "kitchen"]);
    expect(calls[0]).toMatchObject({ url: "/api/print/direct-claim", body: { sourceKey: KEY } });
    expect(outcome.needsAttention).toBe(false);
    expect(outcome.message).toContain("พิมพ์ใบเสร็จแล้ว");
  });

  it("server: โหมดพิมพ์ตรงคืนไบต์ให้พิมพ์เอง ไม่ enqueue และไม่พิมพ์ซ้ำตอน replay", () => {
    const src = readFileSync("src/modules/unified-pos/print-intent.ts", "utf8");
    const helper = src.slice(src.indexOf("async function buildDirectLocalPrint"), src.indexOf("export async function resolveSettlementPrintIntent"));
    expect(helper).not.toContain("enqueuePrintJob(");
    expect(helper.indexOf("if (replayed)")).toBeLessThan(helper.indexOf("buildSettlementReceiptPayload("));
    expect(helper).toContain("buildStationTicketSourceKey(order.id, station.id)");
    // ตั๋วเกินขนาดต้องแจ้งพนักงาน ไม่ข้ามเงียบ
    expect(helper).toContain("oversizedStations.push(group.station.name)");
    expect(helper).toMatch(/ยาวเกินกว่าจะพิมพ์ได้/);
  });
});
