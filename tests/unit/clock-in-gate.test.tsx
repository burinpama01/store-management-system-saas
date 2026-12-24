// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recentShiftSince } from "@/modules/attendance/clock-in-gate";
import { storeDayRange } from "@/shared/utils/datetime";

const nav = vi.hoisted(() => ({ path: "/", router: { replace: vi.fn(), refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => nav.router }));

import { ClockInGate } from "@/app/(dashboard)/ClockInGate";

const at = (path: string, required: boolean) => {
  nav.path = path;
  return <ClockInGate required={required} />;
};

describe("ClockInGate", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("เปิดหน้าลงเวลาก่อนแล้วกดไปหน้าอื่น → ถูกพากลับ ทุกครั้งที่ลอง", () => {
    const { rerender } = render(at("/attendance", true));
    expect(nav.router.replace).not.toHaveBeenCalled();
    rerender(at("/qr-orders", true));
    expect(nav.router.replace).toHaveBeenCalledExactlyOnceWith("/attendance?required=1");
    expect(nav.router.refresh).toHaveBeenCalledTimes(1);
    rerender(at("/attendance", true));
    rerender(at("/orders", true));
    expect(nav.router.replace).toHaveBeenCalledTimes(2);
  });

  it("เข้าหน้าขายโดยยังไม่ลงเวลา → พาไปตั้งแต่เข้ามา", () => {
    render(at("/pos", true));
    expect(nav.router.replace).toHaveBeenCalledTimes(1);
  });

  it("required เปลี่ยนเป็นจริงระหว่างอยู่หน้าเดิม → ไม่เด้ง", () => {
    const { rerender } = render(at("/pos", false));
    rerender(at("/pos", true));
    rerender(at("/pos", true));
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it("ลงเวลาแล้วไปหน้าอื่นได้ และหน้าขอลา/อนุมัติเปิดได้เสมอ", () => {
    const { rerender } = render(at("/attendance", true));
    rerender(at("/my-leave", true));
    rerender(at("/approvals", true));
    rerender(at("/attendance", false));
    rerender(at("/orders", false));
    expect(nav.router.replace).not.toHaveBeenCalled();
  });
});

describe("ด่านลงเวลาฝั่ง server", () => {
  it.each(["src/app/pos/page.tsx", "src/app/pos/grocery/page.tsx"])("%s ตรวจก่อนโหลดข้อมูลขาย", (file) => {
    const src = readFileSync(file, "utf8");
    const guard = src.indexOf("await requireClockInForSales({ user, ctx, resolved })");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(src.indexOf("listCategories(ctx.storeId)"));
    expect(src).toContain("<ClockInGate required={clockInRequired} />");
  });

  it("กะดึกที่ยังไม่ออกงานข้ามเที่ยงคืนนับเป็นทำงานอยู่ไม่เกิน 16 ชั่วโมง", () => {
    expect(recentShiftSince(new Date("2026-12-22T18:00:00Z"))).toBe("2026-12-22T02:00:00.000Z");
    expect(readFileSync("src/modules/auth/guards.ts", "utf8")).toContain(
      'and(status.eq.active,clock_out_at.is.null,clock_in_at.gte."${recentShiftSince(now)}")',
    );
  });
});

describe("storeDayRange", () => {
  it.each([
    ["Asia/Bangkok", "2026-12-22T16:59:59Z", "2026-12-22", "2026-12-21T17:00:00.000Z", "2026-12-22T17:00:00.000Z"],
    ["Asia/Bangkok", "2026-12-22T17:00:00Z", "2026-12-23", "2026-12-22T17:00:00.000Z", "2026-12-23T17:00:00.000Z"],
    ["Asia/Bangkok", "2026-12-31T20:00:00Z", "2027-01-01", "2026-12-31T17:00:00.000Z", "2027-01-01T17:00:00.000Z"],
    ["UTC", "2026-12-22T17:00:00Z", "2026-12-22", "2026-12-22T00:00:00.000Z", "2026-12-23T00:00:00.000Z"],
    ["เขตเวลาผิด", "2026-12-22T17:00:00Z", "2026-12-23", "2026-12-22T17:00:00.000Z", "2026-12-23T17:00:00.000Z"],
  ])("%s ณ %s → วันที่ %s", (zone, now, date, from, toExclusive) => {
    expect(storeDayRange(zone, new Date(now))).toEqual({ date, from, toExclusive });
  });
});
