import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storeDayWindowUtc } from "@/modules/reports/daily-summary-repository";
import { clockOutSummaryDate, normalizeDayStartHour, storeBusinessDate, storeDayRange, storeDayStartUtc } from "@/shared/utils/datetime";

const TZ = "Asia/Bangkok";
const read = (file: string) => readFileSync(file, "utf8");

describe("วันของร้านเมื่อเลือกเริ่มวันใหม่ 05:00 น.", () => {
  it.each([
    ["2026-12-22T17:00:00Z", 0, "2026-12-23"], // 00:00 น.
    ["2026-12-22T21:59:00Z", 5, "2026-12-22"], // 04:59 น. ยังเป็นเมื่อวาน
    ["2026-12-22T22:00:00Z", 5, "2026-12-23"], // 05:00 น.
    ["2026-12-31T19:00:00Z", 5, "2026-12-31"], // ตี 2 วันปีใหม่
  ])("%s เริ่ม %i → %s", (now, hour, date) => expect(storeBusinessDate(TZ, new Date(now), hour)).toBe(date));

  it("ช่วงของวันยาว 24 ชม. ต่อเนื่องกัน และตรงกับสรุปยอดประจำวัน", () => {
    const day = storeDayRange(TZ, new Date("2026-12-22T19:00:00Z"), 5);
    expect(day).toEqual({ date: "2026-12-22", from: "2026-12-21T22:00:00.000Z", toExclusive: "2026-12-22T22:00:00.000Z" });
    expect(storeDayWindowUtc("2026-12-22", TZ, 5)).toEqual({ startUtc: day.from, endUtc: day.toExclusive });
  });

  it("สรุปตอนออกงานใช้วันที่ของยอดขาย", () => {
    // เข้า 01:00 ออก 04:00 ของวันที่ 23 → ยอดของวันที่ 22
    expect(clockOutSummaryDate("2026-12-23", "2026-12-22T21:00:00Z", TZ, 5)).toBe("2026-12-22");
    // เข้าเย็นวันที่ 22 ออก 02:00 วันที่ 23 → วันที่ 22
    expect(clockOutSummaryDate("2026-12-22", "2026-12-22T19:00:00Z", TZ, 5)).toBe("2026-12-22");
    expect(clockOutSummaryDate("2026-12-22", "2026-12-22T19:00:00Z", TZ, 0)).toBe("2026-12-22");
  });

  it("วันที่ผิดรูปแบบต้อง error ไม่ใช่คืนค่าว่างเงียบ ๆ", () => {
    expect(() => storeDayStartUtc("bad", TZ, 5)).toThrow(RangeError);
  });

  it("ค่าผิดหรือยังไม่มีคอลัมน์ = เที่ยงคืน", () => {
    expect([undefined, null, -1, 10, 2.5, "5", 9].map(normalizeDayStartHour)).toEqual([0, 0, 0, 0, 0, 0, 9]);
  });
});

function client(tables: Record<string, unknown[]>) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    const result = { data: tables[table] ?? [], error: null, count: 0 };
    const builder: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok) };
    for (const method of ["select", "eq", "in", "gte", "lt", "order", "range"]) {
      builder[method] = (...args: unknown[]) => (calls.push({ table, method, args }), builder);
    }
    return builder;
  };
  vi.doMock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: async () => ({ from, rpc: async () => ({ data: [], error: null }) }) }));
  return calls;
}

describe("รายงานตามเวลาเริ่มวันของร้าน", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/server/integrations/supabase/server");
  });
  const order = (id: string, paid_at: string, total: number, store_id = "a") => ({
    id, store_id, paid_at, total, qr_order_source: false, order_number: id,
  });

  it("บิลตี 1 นับเป็นยอดของเมื่อวาน", async () => {
    vi.resetModules();
    const calls = client({
      orders: [
        order("ตี1ของ23", "2026-12-22T18:00:00Z", 100),
        order("ตี5ของ23", "2026-12-22T22:00:00Z", 30),
        order("เที่ยงของ22", "2026-12-22T05:00:00Z", 50),
      ],
    });
    const { getReportData } = await import("@/modules/reports/repository");
    const report = await getReportData("a", "2026-12-22", "2026-12-23", TZ, 5);
    expect(report.dailySales).toEqual([
      { date: "2026-12-22", orderCount: 2, revenue: 150 },
      { date: "2026-12-23", orderCount: 1, revenue: 30 },
    ]);
    expect(report.salesSummary.revenue).toBe(180);
    expect(calls).toContainEqual({ table: "orders", method: "gte", args: ["paid_at", "2026-12-21T22:00:00.000Z"] });
    expect(calls).toContainEqual({ table: "orders", method: "lt", args: ["paid_at", "2026-12-23T22:00:00.000Z"] });
  });

  it("เทียบสาขา: แต่ละสาขาใช้เวลาเริ่มวันของตัวเอง", async () => {
    vi.resetModules();
    client({
      stores: [
        { id: "a", name: "ปิดดึก", timezone: TZ, report_day_start_hour: 5 },
        { id: "b", name: "ปกติ", timezone: TZ, report_day_start_hour: 0 },
      ],
      orders: [order("1", "2026-12-22T18:00:00Z", 100, "a"), order("2", "2026-12-22T18:00:00Z", 70, "b")],
    });
    const { getBranchReportData } = await import("@/modules/reports/repository");
    const revenue = async (day: string) =>
      Object.fromEntries((await getBranchReportData("org", day, day)).map((row) => [row.storeId, row.revenue]));
    expect(await revenue("2026-12-22")).toEqual({ a: 100, b: 0 });
    expect(await revenue("2026-12-23")).toEqual({ a: 0, b: 70 });
  });
});

describe("ตั้งค่าและ migration", () => {
  const sql = read("supabase/migrations/20261231120000_report_day_start.sql");
  it("ค่าเริ่มต้นเที่ยงคืน จำกัด 0–9 และสิทธิ์ฟังก์ชันคงเดิม", () => {
    expect(sql).toContain("smallint not null default 0");
    expect(sql).toContain("check (report_day_start_hour between 0 and 9)");
    expect(sql).toContain("grant execute on function public.closing_summary_due_stores(timestamptz) to service_role;");
    expect(sql).toContain("revoke all on function public.closing_summary_due_stores(timestamptz) from public, anon, authenticated;");
    expect(sql).toContain("revoke all on function public.get_sales_insights(uuid, date, date) from public, anon;");
  });
  it("เปลี่ยนค่าแล้วมี log และไม่กระทบวันลงเวลา", () => {
    expect(read("src/app/(dashboard)/settings/store/actions.ts")).toContain('action: "updateReportDayStart"');
    expect(read("src/modules/auth/guards.ts")).not.toContain("reportDayStartHour");
  });
});
