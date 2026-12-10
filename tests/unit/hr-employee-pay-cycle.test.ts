import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cycleLabel,
  defaultPayDayFor,
  isInPeriod,
  membersOfPeriod,
  nextCycleEffectiveFrom,
  periodsInUse,
  recentUserPeriods,
  userPeriodContaining,
  type PayCycleEntry,
} from "@/modules/hr/advanced/employee-pay-cycle";
import { periodContaining, recentPeriods } from "@/modules/hr/advanced/pay-cycle";

const store = { startDay: 6, payDay: 5 };

describe("userPeriodContaining", () => {
  it("ไม่มีประวัติ = งวดของร้านเหมือนเดิม", () => {
    for (const d of ["2026-12-08", "2026-12-05", "2027-02-28", "2027-01-06"]) {
      const p = userPeriodContaining([], store, d);
      const base = periodContaining(d, 6, 5);
      expect([p.start, p.end, p.payDate]).toEqual([base.start, base.end, base.payDate]);
      expect(p.bridge).toBe(false);
      expect(p.custom).toBe(false);
    }
  });

  it("รอบรายคน 9–8 จ่ายวันที่ 8", () => {
    const h: PayCycleEntry[] = [{ effectiveFrom: "2000-01-01", startDay: 9, payDay: 8 }];
    const p = userPeriodContaining(h, store, "2026-12-08");
    expect([p.start, p.end, p.payDate, p.custom]).toEqual(["2026-11-09", "2026-12-08", "2026-12-08", true]);
  });

  it("เปลี่ยน 6–5 → 9–8 ระหว่างงวด: งวดเดิมจบตามรอบเดิม แล้วมีงวดเชื่อม 6–8 ม.ค.", () => {
    const h: PayCycleEntry[] = [{ effectiveFrom: "2027-01-06", startDay: 9, payDay: 8 }];
    const cur = userPeriodContaining(h, store, "2026-12-20");
    expect([cur.start, cur.end, cur.bridge]).toEqual(["2026-12-06", "2027-01-05", false]);
    const bridge = userPeriodContaining(h, store, "2027-01-07");
    expect([bridge.start, bridge.end, bridge.payDate, bridge.bridge]).toEqual(["2027-01-06", "2027-01-08", "2027-01-08", true]);
    const next = userPeriodContaining(h, store, "2027-01-09");
    expect([next.start, next.end, next.bridge]).toEqual(["2027-01-09", "2027-02-08", false]);
    // เดินย้อนจากงวดถัดไปต้องเจองวดเชื่อมแล้วงวดเดิม ไม่ซ้อน/ไม่เว้น
    const back = recentUserPeriods(h, store, "2027-01-20", 3).map((p) => `${p.start}..${p.end}`);
    expect(back).toEqual(["2027-01-09..2027-02-08", "2027-01-06..2027-01-08", "2026-12-06..2027-01-05"]);
  });

  it("ข้ามปี/กุมภาพันธ์: รอบ 28 ไม่ทำวันหาย", () => {
    const h: PayCycleEntry[] = [{ effectiveFrom: "2000-01-01", startDay: 28, payDay: null }];
    const p = userPeriodContaining(h, store, "2027-02-27");
    expect([p.start, p.end]).toEqual(["2027-01-28", "2027-02-27"]);
    expect(p.payDate).toBe("2027-02-27"); // ค่าเริ่มต้น = วันจบรอบ
  });

  it("กลับไปใช้รอบร้าน (startDay null)", () => {
    const h: PayCycleEntry[] = [
      { effectiveFrom: "2000-01-01", startDay: 9, payDay: 8 },
      { effectiveFrom: "2027-01-09", startDay: null, payDay: null },
    ];
    const bridge = userPeriodContaining(h, store, "2027-01-10");
    expect([bridge.start, bridge.end, bridge.bridge, bridge.custom]).toEqual(["2027-01-09", "2027-02-05", true, false]);
    expect(userPeriodContaining(h, store, "2027-02-06").start).toBe("2027-02-06");
  });
});

describe("กลุ่มรอบ", () => {
  const hist = new Map<string, PayCycleEntry[]>([["B", [{ effectiveFrom: "2000-01-01", startDay: 9, payDay: 8 }]]]);

  it("สมาชิกของงวดแยกตามรอบ ไม่ซ้ำไม่ตกหล่น", () => {
    const users = ["A", "B", "C"];
    const pA = userPeriodContaining(hist.get("A"), store, "2026-12-20");
    const pB = userPeriodContaining(hist.get("B"), store, "2026-12-20");
    expect(membersOfPeriod(users, hist, store, pA)).toEqual(["A", "C"]);
    expect(membersOfPeriod(users, hist, store, pB)).toEqual(["B"]);
    // ทุกวัน แต่ละคนอยู่ในงวดเดียวเท่านั้น
    for (let i = 0; i < 70; i += 1) {
      const d = new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString().slice(0, 10);
      for (const u of users) {
        const own = userPeriodContaining(hist.get(u), store, d);
        expect(isInPeriod(hist.get(u), store, own)).toBe(true);
        expect(d >= own.start && d <= own.end).toBe(true);
      }
    }
  });

  it("periodsInUse: ไม่มีรอบรายคน = recentPeriods ของร้าน", () => {
    const list = periodsInUse(new Map(), store, "2026-12-08", 4).map((p) => p.start);
    expect(list).toEqual(recentPeriods("2026-12-08", 6, 5, 4).map((p) => p.start));
  });

  it("periodsInUse: รวมงวดของทุกรอบ เรียงใหม่ → เก่า", () => {
    const list = periodsInUse(hist, store, "2026-12-08", 2).map((p) => `${p.start}|${p.startDay}`);
    expect(list).toEqual(["2026-12-06|6", "2026-11-09|9", "2026-11-06|6", "2026-10-09|9"]);
  });
});

describe("nextCycleEffectiveFrom", () => {
  it("มีผลหลังงวดปัจจุบันจบ", () => {
    expect(
      nextCycleEffectiveFrom({ history: [], store, today: "2026-12-08", next: { startDay: 9, payDay: 8 }, applyNow: false }),
    ).toBe("2027-01-06");
  });

  it("การเปลี่ยนที่ยังไม่ถึงวันไม่ทำให้เลื่อนออกไปอีก", () => {
    const h: PayCycleEntry[] = [{ effectiveFrom: "2027-01-06", startDay: 9, payDay: 8 }];
    expect(
      nextCycleEffectiveFrom({ history: h, store, today: "2026-12-10", next: { startDay: 15, payDay: 14 }, applyNow: false }),
    ).toBe("2027-01-06");
  });

  it("ยังไม่เคยมีสลิป = ใช้รอบใหม่ตั้งแต่งวดปัจจุบันของรอบใหม่", () => {
    expect(
      nextCycleEffectiveFrom({ history: [], store, today: "2026-12-08", next: { startDay: 9, payDay: 8 }, applyNow: true }),
    ).toBe("2026-11-09");
  });
});

describe("label", () => {
  it("ป้ายรอบและวันจ่ายค่าเริ่มต้น", () => {
    expect(cycleLabel(6)).toBe("6–5");
    expect(cycleLabel(1)).toBe("1–สิ้นเดือน");
    expect(defaultPayDayFor(9)).toBe(8);
    expect(defaultPayDayFor(1)).toBe(0);
  });
});

describe("migration รอบเงินเดือนรายคน", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261221120000_employee_pay_cycles.sql"), "utf8");
  const repo = readFileSync(join(process.cwd(), "src/modules/hr/advanced/repository.ts"), "utf8");

  it("ตารางประวัติ + RLS อ่านอย่างเดียว + unique งวดตามวันเริ่ม/วันจบ", () => {
    expect(sql).toContain("create table if not exists employee_pay_cycle_history");
    expect(sql).toContain("enable row level security");
    expect(sql).not.toMatch(/create policy[^;]*for (insert|update|delete|all)/i);
    expect(sql).toContain("unique (store_id, period_start, period_end)");
  });

  it("RPC v2 ล็อก/อ่านงวดด้วยวันเริ่ม+วันจบ เรียกได้เฉพาะ service_role · ตัวเดิมส่งต่อ v2", () => {
    const v2 = sql.slice(sql.indexOf("create or replace function public.close_payroll_period_snapshot_v2"));
    expect(v2).toContain("p_period_start::text || ':' || p_period_end::text");
    expect(v2).toContain("on conflict (store_id, period_start, period_end)");
    expect(sql).toContain("grant execute on function public.close_payroll_period_snapshot_v2(uuid, uuid, date, date, date, uuid, jsonb, text) to service_role;");
    expect(sql).toContain("select public.close_payroll_period_snapshot_v2(");
    expect(repo).toContain('db.rpc("close_payroll_period_snapshot_v2"');
  });
});

describe("แท็บรวมในงวดเงินเดือน", () => {
  const panel = readFileSync(join(process.cwd(), "src/app/(dashboard)/staff/PayrollPeriodsPanel.tsx"), "utf8");
  it("มีแท็บ รวม แสดงทุกงวดทุกรอบ เรียงล่าสุดก่อน และบอกรอบของแต่ละงวด", () => {
    expect(panel).toContain('setCycleDay("all")');
    expect(panel).toContain("รวม · {peopleRunningNow} คน");
    expect(panel).toContain("b.end.localeCompare(a.end)");
    expect(panel).toContain('cycleDay === "all" ? `รอบ ${p.label} · ` : ""');
  });
});
