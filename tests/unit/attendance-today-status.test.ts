/** FLOW-01/FLOW-04: สถานะ "วันนี้" ของหน้าลงเวลาและแอป */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, filters: [] as Array<[string, unknown]> }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const b: Record<string, unknown> = {};
    b.from = () => b;
    b.select = () => b;
    b.eq = (column: string, value: unknown) => {
      db.filters.push([column, value]);
      return b;
    };
    b.order = () => Promise.resolve({ data: db.rows, error: null });
    return b;
  },
}));

import { getTodayStatusRecord } from "@/modules/attendance/repository";

const row = (id: string, status: string, inAt: string, outAt: string | null) => ({
  id, status, store_id: "s", organization_id: "o", user_id: "u", employee_name: "A", date: "2026-12-22",
  clock_in_at: inAt, clock_out_at: outAt, created_at: "", updated_at: "",
});

describe("getTodayStatusRecord", () => {
  beforeEach(() => {
    db.rows = [];
    db.filters = [];
  });

  it("ออกงานแล้ว → ยังได้รายการของวันนี้พร้อมเวลาออก", async () => {
    db.rows = [row("a", "completed", "2026-12-22T02:00:00Z", "2026-12-22T10:00:00Z")];
    const r = await getTodayStatusRecord("u", "o", "2026-12-22");
    expect(r?.id).toBe("a");
    expect(r?.clockOutAt).toBe("2026-12-22T10:00:00Z");
    expect(db.filters).toEqual([["user_id", "u"], ["organization_id", "o"], ["date", "2026-12-22"]]);
  });

  it("กะที่เปิดอยู่มาก่อนกะที่ปิดแล้วเสมอ แม้กะที่ปิดจะเริ่มทีหลัง", async () => {
    db.rows = [
      row("closed", "backdated", "2026-12-22T09:00:00Z", "2026-12-22T10:00:00Z"),
      row("open", "active", "2026-12-22T02:00:00Z", null),
    ];
    expect((await getTodayStatusRecord("u", "o", "2026-12-22"))?.id).toBe("open");
  });

  it("ไม่มีรายการ หรือมีแค่แถวที่ถูกปิดเป็นขาดงาน → null (กดเข้างานได้)", async () => {
    expect(await getTodayStatusRecord("u", "o", "2026-12-22")).toBeNull();
    db.rows = [row("x", "abandoned", "2026-12-22T02:00:00Z", null)];
    expect(await getTodayStatusRecord("u", "o", "2026-12-22")).toBeNull();
  });
});
