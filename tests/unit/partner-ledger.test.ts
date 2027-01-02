import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPARISON_FEATURES, featureAvailability } from "@/app/pricing/plan-catalog";
import { BUSINESS_DEFAULT_PRICES, computeBusinessPrice, normalizeBusinessConfig } from "@/modules/billing/business-plan";
import { canUseFeature, DEFAULT_BILLING_STATE, type BillingState, type FeatureKey } from "@/modules/billing/types";
import { decidePartnerAccess } from "@/modules/partners/access-policy";
import { addMonths, checkShares, checkSplit, partnerErrorMessage, shareMonthOptions, shareSetForMonth, summarizePartners, validAmount } from "@/modules/partners/ledger";
import type { Partner, PartnerTotals, ShareSet } from "@/modules/partners/types";

const partner = (id: string): Partner => ({ id, name: id, userId: null, note: null, isActive: true });
const set = (id: string, effectiveFrom: string, items: Array<[string, number]>, createdAt = "2026-01-01T00:00:00Z"): ShareSet => ({ id, effectiveFrom, createdAt, items: items.map(([partnerId, percent]) => ({ partnerId, percent })) });
const pay = (partnerId: string, amount: number, refund = false) => ({ partnerId, amount, refund });

describe("เปอร์เซ็นต์หุ้นส่วน", () => {
  it("รวมไม่ครบหรือเกิน 100 บันทึกไม่ได้", () => {
    expect(checkShares([{ partnerId: "a", percent: 60 }, { partnerId: "b", percent: 39.99 }])).toContain("99.99%");
    expect(checkShares([{ partnerId: "a", percent: 60 }, { partnerId: "b", percent: 41 }])).toContain("101%");
    expect(checkShares([])).not.toBeNull();
  });
  it("ทศนิยมที่บวกแบบ float เพี้ยนต้องยังผ่านเมื่อรวมได้ 100 พอดี", () => {
    expect(checkShares([{ partnerId: "a", percent: 33.33 }, { partnerId: "b", percent: 33.33 }, { partnerId: "c", percent: 33.34 }])).toBeNull();
    expect(checkShares([{ partnerId: "a", percent: 14.29 }, { partnerId: "b", percent: 28.57 }, { partnerId: "c", percent: 57.14 }])).toBeNull();
  });
  it("ชื่อซ้ำ ศูนย์ ติดลบ หรือเกิน 2 ตำแหน่ง ไม่ผ่าน", () => {
    expect(checkShares([{ partnerId: "a", percent: 50 }, { partnerId: "a", percent: 50 }])).toContain("ซ้ำ");
    for (const bad of [0, -5, 33.333, Number.NaN]) expect(checkShares([{ partnerId: "a", percent: bad }, { partnerId: "b", percent: 100 - bad }])).not.toBeNull();
  });
  it("ตั้งชุดใหม่แล้วเดือนเก่ายังใช้ชุดเดิม", () => {
    const sets = [set("new", "2027-02-01", [["a", 50], ["b", 50]]), set("old", "2026-10-01", [["a", 60], ["b", 40]])];
    expect(shareSetForMonth(sets, "2026-09")).toBeNull();
    expect(shareSetForMonth(sets, "2026-10")?.id).toBe("old");
    expect(shareSetForMonth(sets, "2027-01")?.id).toBe("old");
    expect(shareSetForMonth(sets, "2027-02")?.id).toBe("new");
  });
  it("เดือนที่เลือกได้: ชุดแรกย้อนได้ ชุดต่อไปเริ่มเดือนนี้ เพิ่งกรอกแก้ได้ใน 24 ชั่วโมง", () => {
    const now = Date.parse("2026-12-31T10:00:00Z");
    expect(shareMonthOptions([], "2026-12", now)).toContain("2024-01");
    const old = set("s", "2026-10-01", [["a", 100]], "2026-12-29T00:00:00Z");
    expect(shareMonthOptions([old], "2026-12", now)[0]).toBe("2026-12");
    expect(shareMonthOptions([{ ...old, createdAt: "2026-12-31T01:00:00Z" }], "2026-12", now).slice(0, 2)).toEqual(["2026-10", "2026-12"]);
  });
  it("บวกเดือนข้ามปีถูก", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });
});

describe("บิลเดียวหลายคนจ่าย", () => {
  it("ต้องเท่ายอดบิลพอดี และบอกว่าขาดหรือเกินเท่าไร", () => {
    expect(checkSplit(1000, 0, [pay("a", 600), pay("b", 400)])).toBeNull();
    expect(checkSplit(1000, 100, [pay("a", 600), pay("b", 300, true)])).toBeNull();
    expect(checkSplit(0.3, 0, [pay("a", 0.1), pay("b", 0.2)])).toBeNull();
    expect(checkSplit(1000, 0, [pay("a", 600), pay("b", 399.99)])).toContain("ขาดอีก 0.01");
    expect(checkSplit(1000, 1, [pay("a", 1000)])).toContain("เกินยอดบิลไป 1.00");
  });
  it("ค่าผิดรูปไม่ผ่าน", () => {
    expect(checkSplit(Number.NaN, 0, [pay("a", 1)])).not.toBeNull();
    expect(checkSplit(10, -1, [pay("a", 11)])).not.toBeNull();
    expect(checkSplit(10, 0, [])).not.toBeNull();
    expect(checkSplit(10, 0, [pay("a", 5), pay("a", 5)])).toContain("ซ้ำ");
    for (const bad of [0, -1, 1.005, Number.POSITIVE_INFINITY, 1_000_000_001, "5"]) expect(validAmount(bad)).toBe(false);
    expect(validAmount(9_999_999.99)).toBe(true);
  });
});

describe("ยอดต่อคน", () => {
  const totals: PartnerTotals[] = [
    { partnerId: "a", invested: 200000, withdrawn: 5000, lent: 0, repaid: 0 },
    { partnerId: "b", invested: 100000, withdrawn: 0, lent: 300, repaid: 300.5 },
  ];
  it("คงเหลือ ค้างคืน และ % เงินจริงเทียบ % ที่ตกลง", () => {
    const [a, b, c] = summarizePartners([partner("a"), partner("b"), partner("c")], totals, set("s", "2026-12-01", [["a", 50], ["b", 30], ["c", 20]]));
    expect([a.net, a.owed, a.realPercent, a.agreedPercent]).toEqual([195000, 0, 66.67, 50]);
    expect([b.net, b.owed, b.realPercent, b.agreedPercent]).toEqual([100000, -0.5, 33.33, 30]);
    // ลงแรงอย่างเดียว: เงินจริง 0% แต่ % ที่ตกลงยังเป็นตามที่ตั้ง
    expect([c.invested, c.realPercent, c.agreedPercent]).toEqual([0, 0, 20]);
  });
  it("% เงินจริงปัดแล้วรวมได้ 100 พอดี · ยังไม่มีเงินเลยไม่หารศูนย์", () => {
    const three = ["a", "b", "c"].map((partnerId) => ({ partnerId, invested: 100, withdrawn: 0, lent: 0, repaid: 0 }));
    const rows = summarizePartners(["a", "b", "c"].map(partner), three, null);
    expect(Math.round(rows.reduce((sum, r) => sum + r.realPercent! * 100, 0))).toBe(10000);
    expect(summarizePartners([partner("a")], [], null)[0]).toMatchObject({ invested: 0, realPercent: null, agreedPercent: null });
  });
});

describe("ใครเห็นสมุดหุ้นส่วน", () => {
  const decide = (role: string, isLinkedPartner = false, hasPartnerLedger = true) => decidePartnerAccess({ role, isLinkedPartner, hasPartnerLedger });
  it("เจ้าของแก้ได้ หุ้นส่วนที่ผูกบัญชีดูได้อย่างเดียว", () => {
    expect(decide("owner")).toEqual({ allowed: true, canEdit: true });
    for (const role of ["admin", "manager", "cashier", "staff"]) {
      expect(decide(role, true)).toEqual({ allowed: true, canEdit: false });
      expect(decide(role)).toMatchObject({ allowed: false, reason: "role" });
    }
  });
  it("แพ็กเกจไม่ถึง ทั้งเจ้าของและหุ้นส่วนใช้ไม่ได้ และบอกว่าต้องใช้แพ็กเกจไหน", () => {
    for (const d of [decide("owner", false, false), decide("staff", true, false)]) {
      expect(d).toMatchObject({ allowed: false, reason: "plan", message: expect.stringContaining("Premium") });
    }
  });
});

describe("สมุดหุ้นส่วนเริ่มที่แพ็กเกจ Premium", () => {
  const state = (plan: BillingState["plan"], extra: Partial<BillingState> = {}): BillingState => ({
    ...DEFAULT_BILLING_STATE, plan, currentPeriodEnd: "2099-12-31T00:00:00Z", ...extra,
  });
  const business = (features: FeatureKey[]) => state("business", { business: { seats: 3, stores: 1, features } });

  it("Free, Starter, Standard ใช้ไม่ได้ · Premium, Enterprise ใช้ได้", () => {
    const allowed = (["free", "starter", "standard", "premium", "enterprise"] as const).filter((plan) => canUseFeature(state(plan), "partnerLedger"));
    expect(allowed).toEqual(["premium", "enterprise"]);
  });
  it("Standard ยังได้รายงานขั้นสูงเหมือนเดิม", () => {
    expect(canUseFeature(state("standard"), "advancedReports")).toBe(true);
  });
  it("Premium หมดอายุหรือถูกระงับ ใช้ไม่ได้", () => {
    expect(canUseFeature(state("premium", { currentPeriodEnd: "2020-01-01T00:00:00Z" }), "partnerLedger")).toBe(false);
    expect(canUseFeature(state("premium", { status: "unpaid" }), "partnerLedger")).toBe(false);
  });
  it("Business ต้องเลือกสมุดหุ้นส่วนเอง รายงานขั้นสูงอย่างเดียวไม่พอ และคิดราคาเพิ่ม", () => {
    expect(canUseFeature(business(["advancedReports"]), "partnerLedger")).toBe(false);
    expect(canUseFeature(business(["partnerLedger"]), "partnerLedger")).toBe(true);
    expect(canUseFeature(business(["partnerLedger"]), "advancedReports")).toBe(false);
    const config = normalizeBusinessConfig({ seats: 3, stores: 1, features: ["partnerLedger"] })!;
    expect(config.features).toEqual(["partnerLedger"]);
    for (const d of ["30d", "1y"] as const) {
      expect(computeBusinessPrice(config, BUSINESS_DEFAULT_PRICES, d) - computeBusinessPrice({ ...config, features: [] }, BUSINESS_DEFAULT_PRICES, d)).toBe(d === "30d" ? 150 : 1500);
    }
  });
  it("หน้าราคาบอกตรงกับสิทธิ์จริง", () => {
    expect((["starter", "standard", "premium", "business", "enterprise"] as const).map((tier) => featureAvailability(tier, "partnerLedger")))
      .toEqual(["ไม่รวม", "ไม่รวม", "รวมแล้ว", "เลือกเพิ่ม", "รวมแล้ว"]);
    expect(COMPARISON_FEATURES.map((f) => f.key)).toContain("partnerLedger");
  });
  it("หน้า แอ็กชัน และเมนูใช้ด่าน partnerLedger ไม่ใช่รายงานขั้นสูง", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    const access = read("src/modules/partners/access.ts");
    expect(access).toContain('canUseFeature(state, "partnerLedger")');
    expect(access).not.toContain("advancedReports");
    expect(read("src/app/(dashboard)/layout.tsx")).toContain('canUseFeature(assistantBilling, "partnerLedger") && (await hasPartnerBook(');
  });
});

it("ข้อความผิดพลาดเป็นภาษาไทย ไม่ส่ง SQL ดิบขึ้นจอ", () => {
  expect(partnerErrorMessage("partner_shares_not_100")).toContain("100%");
  expect(partnerErrorMessage('relation "x" does not exist')).toBe("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
});
