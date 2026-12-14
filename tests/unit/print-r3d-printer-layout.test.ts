// @vitest-environment jsdom
// แผน Print Hub Reduction and Direct Print v1 — R3d บรรทัดว่างก่อนตัด + จำนวนสำเนาตั๋วครัวต่อเครื่องพิมพ์
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyTicketLayout,
  applyTicketLayoutBase64,
  normalizeFeedLines,
  normalizeTicketCopies,
  withExtraFeed,
} from "@/modules/printing/printer-layout";
import { toDirectPrinterRef } from "@/modules/printing/direct-print-target";
import { buildSettlementReceiptPayload } from "@/modules/unified-pos/print-intent";

const CUT = [0x1d, 0x56, 0x41, 0x03];
const job = new Uint8Array([0x1b, 0x40, 0x41, 0x0a, ...CUT]);

describe("R3d — ใส่บรรทัดว่าง/สำเนา", () => {
  it("แทรก ESC d n หน้าคำสั่งตัดท้ายงาน", () => {
    expect(Array.from(withExtraFeed(job, 4))).toEqual([0x1b, 0x40, 0x41, 0x0a, 0x1b, 0x64, 4, ...CUT]);
  });

  it("4 ไบต์ท้ายคล้ายคำสั่งตัดแต่พารามิเตอร์ไม่ใช่ 3 = ไม่แทรกกลาง (ต่อท้ายแทน)", () => {
    const odd = new Uint8Array([0x55, 0x1d, 0x56, 0x41, 0x7f]);
    expect(Array.from(withExtraFeed(odd, 1))).toEqual([0x55, 0x1d, 0x56, 0x41, 0x7f, 0x1b, 0x64, 1]);
  });

  it("ไม่มีคำสั่งตัดท้าย = ต่อท้าย / 0 หรือค่าเพี้ยน = คืนตัวเดิม", () => {
    expect(Array.from(withExtraFeed(new Uint8Array([1, 2]), 2))).toEqual([1, 2, 0x1b, 0x64, 2]);
    expect(withExtraFeed(job, 0)).toBe(job);
    expect(withExtraFeed(job, "abc")).toBe(job);
  });

  it("ไม่แตะลำดับ 1D 56 41 กลางงาน (ไบต์รูปภาพอาจมีปน)", () => {
    const raster = new Uint8Array([0x1d, 0x56, 0x41, 0x00, 0x55, ...CUT]);
    const out = Array.from(withExtraFeed(raster, 1));
    expect(out.slice(0, 5)).toEqual([0x1d, 0x56, 0x41, 0x00, 0x55]);
    expect(out.slice(5)).toEqual([0x1b, 0x64, 1, ...CUT]);
  });

  it("จำกัดช่วงค่า", () => {
    expect(normalizeFeedLines(99)).toBe(10);
    expect(normalizeFeedLines(-3)).toBe(0);
    expect(normalizeTicketCopies(0)).toBe(1);
    expect(normalizeTicketCopies(9)).toBe(5);
    expect(normalizeTicketCopies(null)).toBe(1);
  });

  it("ตั๋วครัว: บรรทัดว่างใส่ทุกสำเนา", () => {
    const out = applyTicketLayout(job, { feedLines: 2, ticketCopies: 3 });
    const one = withExtraFeed(job, 2);
    expect(out.length).toBe(one.length * 3);
    expect(Array.from(out.subarray(one.length, one.length * 2))).toEqual(Array.from(one));
  });

  it("base64: ไม่ได้ตั้งค่า = สตริงเดิม / ตั้งค่า = ยาวขึ้น", () => {
    const b64 = Buffer.from(job).toString("base64");
    expect(applyTicketLayoutBase64(b64, { id: "p" } as never)).toBe(b64);
    expect(applyTicketLayoutBase64(b64, null)).toBe(b64);
    const doubled = Buffer.from(applyTicketLayoutBase64(b64, { ticketCopies: 2 }), "base64");
    expect(doubled.length).toBe(job.length * 2);
  });
});

describe("R3d — อ้างอิงเครื่องพิมพ์ที่ server ส่งให้จอ", () => {
  it("ส่งค่าเฉพาะที่ตั้งไว้จริง (ค่าเริ่มต้นไม่ติดไปด้วย)", () => {
    const ip = { kind: "ip" as const, host: "192.168.1.5", port: 9100 };
    expect(toDirectPrinterRef("p1", ip)).toEqual({ id: "p1", host: "192.168.1.5", port: 9100 });
    expect(toDirectPrinterRef("p1", ip, { feedLines: null, ticketCopies: 1 })).toEqual({ id: "p1", host: "192.168.1.5", port: 9100 });
    expect(toDirectPrinterRef("p1", ip, { feedLines: 3, ticketCopies: 2 })).toEqual({
      id: "p1",
      host: "192.168.1.5",
      port: 9100,
      feedLines: 3,
      ticketCopies: 2,
    });
  });
});

describe("R3d — ใบเสร็จหน้าขายรวม (server สร้างไบต์)", () => {
  const settings = {
    store_name: "ร้าน",
    address: null,
    phone: null,
    header_text: null,
    footer_text: null,
    paper_width: "58mm",
    print_copies: 2,
  } as never;
  const base = {
    settings,
    orderRows: [{ id: "o1", order_number: "A1", total: 10, subtotal: 10, discount: 0, table_number: null, loyalty_points_earned: 0 }] as never,
    itemRows: [] as never,
    paymentRows: [] as never,
    printedAt: "2026-12-12T00:00:00.000Z",
  };

  it("บรรทัดว่างเพิ่มใส่ทุกสำเนาของใบเสร็จ", () => {
    const plain = Buffer.from(buildSettlementReceiptPayload(base).payload!, "base64");
    const fed = Buffer.from(buildSettlementReceiptPayload({ ...base, feedLines: 3 }).payload!, "base64");
    expect(fed.length).toBe(plain.length + 2 * 3); // ESC d n = 3 ไบต์ × 2 สำเนา
  });
});

describe("R3d — ต่อสายครบ", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("migration มีช่วงค่าและวิธีถอยกลับ", () => {
    const sql = read("supabase/migrations/20261224120000_printer_feed_ticket_copies.sql");
    expect(sql).toContain("feed_lines between 0 and 10");
    expect(sql).toContain("ticket_copies between 1 and 5");
    expect(sql).toContain("drop column feed_lines");
  });

  it("เครื่องพิมพ์ใบเสร็จหน้าขายรวมไม่ส่งสำเนาตั๋วครัว (กันคูณสำเนาใบเสร็จ)", () => {
    const src = read("src/modules/unified-pos/print-intent.ts");
    const fn = src.slice(src.indexOf("function selectDirectReceiptPrinter"), src.indexOf("async function buildDirectLocalPrint"));
    expect(fn).toContain("{ feedLines: printer.feed_lines }");
    expect(fn).not.toContain("ticketCopies");
  });

  it("ตั๋วครัวใส่ค่าที่จุดเดียว (printToRef) และ server ส่งค่าใน direct-claim/ครัวสำรอง/หน้าขายรวม", () => {
    expect(read("src/modules/printing/station-print-client.ts")).toContain("applyTicketLayoutBase64(ticketBase64, ref)");
    expect(read("src/app/api/print/direct-claim/route.ts")).toContain("toDirectPrinterRef(printer.id, target, printer)");
    expect(read("src/modules/printing/direct-print-repository.ts")).toContain("feed_lines, ticket_copies");
    expect(read("src/modules/unified-pos/print-intent.ts")).toContain("feedLines: printer.feedLines");
  });

  it("ใบเสร็จจากเบราว์เซอร์/โปรแกรมส่งบรรทัดว่างของเครื่องพิมพ์", () => {
    expect(read("src/modules/printing/network-print-client.ts")).toContain("feedLines: options.printer?.feedLines");
    for (const a of ["ip", "escpos", "bluetooth", "usb"]) {
      expect(read(`src/modules/printing/adapters/${a}.ts`)).toContain("feedLines: printer.feedLines");
    }
  });

  it("บันทึกตั้งค่าตรวจสิทธิ์ + ล้างแคชครัวสำรอง + log", () => {
    const actions = read("src/app/(dashboard)/settings/receipt/actions.ts");
    const block = actions.slice(actions.indexOf("export async function savePrinterLayoutAction"));
    expect(block).toContain('requirePermission("settings.manage_printer")');
    expect(block).toContain("clearKitchenFailoverCache");
    expect(block).toContain("printer_layout_saved");
  });
});
