// @vitest-environment jsdom
/** ยอดแยกบาร์กับครัว — การแปลงผล การซ่อนต้นทุน และหน้าจอ (ตัวเลขจากฐานข้อมูลตรวจใน supabase/tests/016) */
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), log: vi.fn(async (event: { level: string; message: string }) => void event) }));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: m.rpc }) }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: m.log }));

import { hasSideData, parseSideSales, sidesMatchTotal } from "@/modules/reports/side-sales";
import { getSideSales } from "@/modules/reports/side-sales-repository";
import { SideSalesSection } from "@/app/(dashboard)/reports/insights/SideSalesSection";
import { BUSINESS_SELECTABLE_FEATURES, canUseFeature, type BillingState } from "@/modules/billing/types";
import { featureAvailability } from "@/app/pricing/plan-catalog";
import { LANDING_NEW_FEATURES, landingPlanLabel } from "@/shared/components/marketing/landing-new-features";
import { grossProfit, parseInsights } from "@/modules/reports/insights";

const raw = (over: Record<string, unknown> = {}) => ({
  range: { from: "2026-12-01", to: "2026-12-28", days: 28, prevFrom: "2026-11-03", prevTo: "2026-11-30" },
  canSeeCost: true,
  total: "54472.50",
  prevTotal: 1000,
  sides: [
    { side: "extra", qty: 0, revenue: 30, orders: 1, estimatedRevenue: 0, prevQty: 0, prevRevenue: 0, cost: null, costedRevenue: 0, prevCost: null, prevCostedRevenue: 0 },
    { side: "kitchen", qty: 119, revenue: "9559.56", orders: 90, estimatedRevenue: 0, prevQty: 0, prevRevenue: 0, cost: 4689.54, costedRevenue: 9559.56, prevCost: null, prevCostedRevenue: 0 },
    { side: "bar", qty: 1101, revenue: 44882.94, orders: 700, estimatedRevenue: 500, prevQty: 20, prevRevenue: 1000, cost: 16267.79, costedRevenue: 43682.94, prevCost: 400, prevCostedRevenue: 1000 },
  ],
  menus: [
    { side: "bar", productId: "a", name: "ลาเต้", qty: 10, revenue: 500, cost: 200, costedRevenue: 500 },
    { side: "kitchen", productId: "b", name: "ข้าวไข่ข้น", qty: 5, revenue: 300, cost: 120, costedRevenue: 300 },
  ],
  ...over,
});

describe("parseSideSales", () => {
  it("เรียงบาร์ก่อนครัว คิดกำไรจากยอดที่มีสูตร และบอกยอดที่ไม่มีสูตร", () => {
    const data = parseSideSales(raw());
    expect(data.sides.map((s) => s.side)).toEqual(["bar", "kitchen", "extra"]);
    expect(data.sides[0]).toMatchObject({
      revenue: 44882.94, share: 82.4, uncostedRevenue: 1200, estimatedRevenue: 500, revenueChange: 4388.3,
      gross: { cost: 16267.79, profit: 27415.15, marginPct: 62.8 }, prevGross: { profit: 600 },
    });
    expect(data.sides[1]).toMatchObject({ gross: { profit: 4870.02 }, prevGross: null, profitChange: null, revenueChange: null });
    expect(sidesMatchTotal(data)).toBe(true);
    expect(hasSideData(data)).toBe(true);
  });

  it("รวมไม่เท่ายอดร้านแม้สตางค์เดียวต้องจับได้", () => {
    expect(sidesMatchTotal(parseSideSales(raw({ total: 54472.51 })))).toBe(false);
  });

  it("ไม่มีสิทธิ์เห็นต้นทุน: ทิ้งต้นทุนแม้มีติดมาในคำตอบ", () => {
    const data = parseSideSales(raw({ canSeeCost: false }));
    expect(data.sides.every((s) => s.gross === null && s.prevGross === null && s.uncostedRevenue === null)).toBe(true);
    expect(data.menus.every((menu) => menu.gross === null)).toBe(true);
  });

  it("ข้อมูลเพี้ยนไม่ทำหน้าพัง", () => {
    expect(parseSideSales(null)).toMatchObject({ total: 0, sides: [], menus: [], canSeeCost: false });
    expect(parseSideSales({ sides: [{ side: "???" }, 5], menus: "x" }).sides).toEqual([]);
    expect(hasSideData(parseSideSales(null))).toBe(false);
  });
});

describe("getSideSales", () => {
  const scope = { organizationId: "o", storeId: "s", userId: "u" };
  beforeEach(() => { m.rpc.mockReset(); m.log.mockClear(); });

  it("ส่งสาขาและช่วงวันที่ ไม่เก็บยอดขายใน log", async () => {
    m.rpc.mockResolvedValue({ data: raw({ total: 1 }), error: null });
    const res = await getSideSales(scope, "2026-12-01", "2026-12-28");
    expect(m.rpc).toHaveBeenCalledWith("get_side_sales", { p_store_id: "s", p_date_from: "2026-12-01", p_date_to: "2026-12-28" });
    expect(res.error).toBeNull();
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ level: "error", message: "ยอดแยกฝั่งรวมกันไม่เท่ายอดร้าน" }));
    expect(JSON.stringify(m.log.mock.calls)).not.toContain("44882");
  });

  it("ไม่มีสิทธิ์/ฐานข้อมูลล่ม: บอกว่าโหลดไม่ได้ ไม่คืนตัวเลข 0", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "ไม่มีสิทธิ์" } });
    expect(await getSideSales(scope, "2026-12-01", "2026-12-28")).toEqual({ data: null, error: expect.stringContaining("ไม่สำเร็จ") });
  });
});

describe("ส่วนแยกบาร์กับครัวบนหน้า", () => {
  it("ผู้จัดการเห็นต้นทุน กำไร ป้ายประมาณ และบรรทัดรวมเท่ายอดร้าน", () => {
    const { container } = render(<SideSalesSection data={parseSideSales(raw())} error={null} />);
    const bar = container.querySelector<HTMLElement>('[data-side="bar"]')!;
    expect(within(bar).getByText("฿44,882.94")).toBeTruthy();
    expect(within(bar).getByText("กำไรขั้นต้น (62.8%)")).toBeTruthy();
    expect(within(bar).getByText("฿27,415.15")).toBeTruthy();
    expect(bar.textContent).toContain("เมนูที่ยังไม่มีสูตร ขายได้ ฿1,200");
    expect(within(bar).getByText("ประมาณ")).toBeTruthy();
    expect(bar.textContent).toContain("ลาเต้");
    expect(bar.textContent).not.toContain("ข้าวไข่ข้น");
    expect(screen.getByText("ค่าส่งออนไลน์")).toBeTruthy();
    expect(screen.getByText("฿54,472.5")).toBeTruthy();
  });

  it("คนที่เห็นต้นทุนไม่ได้ ไม่มีคำว่าต้นทุนหรือกำไรเลย", () => {
    const { container } = render(<SideSalesSection data={parseSideSales(raw({ canSeeCost: false }))} error={null} />);
    expect(container.textContent).toContain("฿44,882.94");
    expect(container.textContent).not.toMatch(/ต้นทุน|กำไร|สูตร/);
  });

  it("ยังไม่ตั้งฝั่งของสถานี: บอกวิธีตั้ง · โหลดไม่ได้: บอกตรง ๆ", () => {
    const { rerender, container } = render(
      <SideSalesSection data={parseSideSales(raw({ sides: [{ side: "none", qty: 3, revenue: 100 }], total: 100, prevTotal: 0 }))} error={null} />,
    );
    expect(screen.getByRole("link", { name: /ตั้งฝั่งของสถานี/ }).getAttribute("href")).toBe("/costing/usage");
    rerender(<SideSalesSection data={null} error="โหลดไม่ได้" />);
    expect(container.textContent).toContain("โหลดไม่ได้");
  });
});

describe("กำไรขั้นต้นของรายงานเชิงลึกหลังส่วนลดท้ายบิล", () => {
  const product = { productId: "a", name: "A", categoryId: null, categoryName: "", qty: 2, orders: 1, revenue: 100, cost: 40, costedRevenue: 100 };
  it("บิล 100 ลด 30 ต้นทุน 40 → กำไร 30 ไม่ใช่ 60", () => {
    const parsed = parseInsights({ products: [{ ...product, netRevenue: 70, costedNetRevenue: 70 }] });
    expect(grossProfit(parsed.products)).toMatchObject({ profit: 30, marginPct: 42.9, coveragePct: 100 });
  });
  it("ฐานข้อมูลรุ่นเดิมที่ยังไม่ส่งยอดสุทธิ ใช้ยอดเดิมไปก่อน", () => {
    expect(grossProfit(parseInsights({ products: [product] }).products)?.profit).toBe(60);
  });
});

describe("แพ็กเกจของรายงานแยกบาร์กับครัว (เจ้าของเลือก Premium ขึ้นไป 3 ม.ค. 2027)", () => {
  const state = (plan: BillingState["plan"], over: Partial<BillingState> = {}): BillingState => ({
    plan, status: "active", currentPeriodEnd: "2099-01-01T00:00:00Z", cancelAtPeriodEnd: false, trialEnd: null, ...over,
  });
  it.each([["free", false], ["starter", false], ["standard", false], ["premium", true], ["enterprise", true]] as const)("%s → %s", (plan, want) => {
    expect(canUseFeature(state(plan), "sideSalesReport")).toBe(want);
  });
  it("Premium หมดอายุหรือยกเลิกแล้วใช้ไม่ได้ · Business ใส่คีย์มาเองก็ไม่ได้", () => {
    expect(canUseFeature(state("premium", { currentPeriodEnd: "2020-01-01T00:00:00Z" }), "sideSalesReport")).toBe(false);
    expect(canUseFeature(state("premium", { status: "canceled" }), "sideSalesReport")).toBe(false);
    const business = { seats: 1, stores: 1, features: ["advancedReports", "sideSalesReport"] } as unknown as BillingState["business"];
    expect(canUseFeature(state("business", { business }), "sideSalesReport")).toBe(false);
    expect(BUSINESS_SELECTABLE_FEATURES as readonly string[]).not.toContain("sideSalesReport");
  });
  it("หน้าราคาและหน้าแรกบอกตรงกับสิทธิ์จริง", () => {
    expect(featureAvailability("standard", "sideSalesReport")).toBe("ไม่รวม");
    expect(featureAvailability("premium", "sideSalesReport")).toBe("รวมแล้ว");
    expect(featureAvailability("business", "sideSalesReport")).toBe("ไม่รวม");
    const item = LANDING_NEW_FEATURES.flatMap((group) => group.items).find((entry) => entry.title === "ยอดขายและกำไรแยกบาร์กับครัว");
    expect(landingPlanLabel(item?.requires)).toBe("Premium ขึ้นไป");
    expect(item?.detail).toContain("ต้องตั้งก่อนว่าสถานีไหนเป็นบาร์หรือครัว");
  });
  it("แพ็กเกจไม่ถึง: บอกว่าเริ่มที่ Premium ไม่แสดงเป็นข้อผิดพลาดและไม่มีตัวเลข", () => {
    const { container } = render(<SideSalesSection data={null} error={null} locked />);
    expect(container.textContent).toContain("ตั้งแต่แพ็กเกจ Premium ขึ้นไป");
    expect(container.textContent).not.toMatch(/฿|โหลดไม่สำเร็จ/);
    expect(screen.getByRole("link", { name: /ดูแพ็กเกจ/ }).getAttribute("href")).toBe("/pricing");
  });
});
