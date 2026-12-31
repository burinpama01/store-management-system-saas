import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ALWAYS_INCLUDED, COMPARISON_FEATURES, featureAvailability } from "@/app/pricing/plan-catalog";
import { BUSINESS_FEATURE_NOTES, planCardCopy, usableStores } from "@/modules/billing/plan-card-copy";
import { hasBillingAccess, PAID_TIERS } from "@/modules/billing/pricing";
import { buildTenantAlertCopy, type SubscriptionAlert } from "@/modules/billing/subscription-watch";
import {
  BUSINESS_SELECTABLE_FEATURES,
  BUSINESS_UNAVAILABLE_FEATURES,
  DEFAULT_BILLING_STATE,
  getPlanDefinition,
  type FeatureKey,
} from "@/modules/billing/types";
import { LANDING_NEW_FEATURES } from "@/shared/components/marketing/landing-new-features";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("จำนวนสาขาที่บอกร้านต้องตรงกับที่กดเพิ่มได้จริง", () => {
  it("ด่านเพิ่มสาขายังเป็น multiBranchReporting — ถ้าเปลี่ยนด่าน ต้องแก้ usableStores ด้วย", () => {
    expect(read("src/app/(dashboard)/settings/branches/actions.ts")).toContain(
      'canUseFeature(billingState, "multiBranchReporting")',
    );
  });

  it("แพ็กเกจที่เพิ่มสาขาไม่ได้ = 1 สาขา", () => {
    for (const tier of PAID_TIERS) {
      const expected = getPlanDefinition(tier).multiBranchReporting ? getPlanDefinition(tier).maxStores : 1;
      expect(usableStores(tier)).toBe(expected);
      expect(planCardCopy(tier)).toMatch(new RegExp(`^${expected} สาขา / `));
    }
    expect(usableStores("enterprise")).toBe(Infinity);
  });

  it("หน้าตั้งค่าแพ็กเกจไม่พิมพ์จำนวนสาขาเอง", () => {
    const ui = read("src/app/(dashboard)/settings/billing/BillingManager.tsx");
    for (const tier of PAID_TIERS) expect(ui).toContain(`${tier}: planCardCopy("${tier}")`);
    expect(ui).not.toMatch(/"\d+ สาขา/);
  });
});

describe("การ์ดแพ็กเกจพูดถึงเฉพาะฟีเจอร์ที่แพ็กเกจนั้นมี", () => {
  const KEYWORDS: [string, FeatureKey][] = [
    ["POS ร้านชำ", "groceryPos"], ["บุฟเฟต์", "buffetManagement"], ["สต็อก", "stockManagement"],
    ["พิมพ์ขั้นสูง", "advancedPrinting"], ["รายงานขั้นสูง", "advancedReports"], ["สั่งผ่าน QR", "qrOrdering"],
    ["คูปอง", "couponManagement"], ["สะสมแต้ม", "loyaltyPoints"], ["ขายออฟไลน์", "offlinePos"],
    ["LINE", "lineNotify"], ["GPS", "attendanceGps"], ["สิทธิ์รายคน", "advancedPermissions"], ["Beam", "byoPaymentGateway"],
  ];
  it.each(PAID_TIERS)("%s", (tier) => {
    for (const [word, feature] of KEYWORDS) {
      if (planCardCopy(tier).includes(word)) expect(getPlanDefinition(tier)[feature], `${tier}: ${word}`).toBe(true);
    }
  });
});

describe("Business ขายเฉพาะที่เลือกซื้อได้จริง", () => {
  it("ตารางเปรียบเทียบตรงกับรายการที่ติ๊กซื้อได้", () => {
    for (const { key } of COMPARISON_FEATURES) {
      const selectable = (BUSINESS_SELECTABLE_FEATURES as readonly FeatureKey[]).includes(key);
      expect(featureAvailability("business", key), key).toBe(selectable ? "เลือกเพิ่ม" : "ไม่รวม");
    }
    for (const key of Object.keys(BUSINESS_UNAVAILABLE_FEATURES) as FeatureKey[]) {
      expect(featureAvailability("business", key)).toBe("ไม่รวม");
    }
  });

  it("เงื่อนไขก่อนซื้อผูกกับฟีเจอร์ที่ขายอยู่", () => {
    for (const key of Object.keys(BUSINESS_FEATURE_NOTES)) expect(BUSINESS_SELECTABLE_FEATURES).toContain(key);
    expect(BUSINESS_FEATURE_NOTES.multiBranchReporting).toContain("เพิ่มสาขา");
  });
});

describe("แจ้งเตือนออกนอกเครื่องอยู่หลังด่าน lineNotify ทุกช่องทาง", () => {
  it("LINE, Telegram และ push ใช้ด่านเดียวกัน", () => {
    const dispatcher = read("src/modules/notifications/dispatcher.ts");
    expect(dispatcher).toContain("return getPlanFeatures(billingState).lineNotify;");
    expect(dispatcher.match(/await isNotificationFeatureEnabled\(/g)).toHaveLength(3);
  });

  it("หน้าแรกไม่บอกว่าทุกแพ็กเกจได้แจ้งเตือนเข้ามือถือหรือสรุปหลังปิดร้าน", () => {
    const open = LANDING_NEW_FEATURES.flatMap((group) => group.items).filter((item) => !item.requires);
    for (const item of open) {
      expect(`${item.title} ${item.detail}`, item.title).not.toMatch(/LINE|Telegram|บนมือถือ|หลังปิดร้าน|หลังเวลาปิดร้าน/);
    }
    const gated = LANDING_NEW_FEATURES.flatMap((group) => group.items).find((item) => item.requires === "lineNotify");
    expect(gated?.detail).toMatch(/Telegram.*มือถือ/);
  });

  it("หน้าราคาบอกว่าแจ้งเตือนเข้ามือถือเริ่มที่ Premium", () => {
    expect(getPlanDefinition("standard").lineNotify).toBe(false);
    expect(getPlanDefinition("premium").lineNotify).toBe(true);
    const mobile = ALWAYS_INCLUDED.filter((item) => item.detail.includes("แจ้งเตือน"));
    for (const item of mobile) expect(item.detail).toContain("Premium");
  });
});

describe("ไม่มีแพ็กเกจที่ใช้งานอยู่ = เข้าใช้ระบบไม่ได้", () => {
  it("Free ไม่ผ่านด่าน จึงห้ามบอกว่าใช้ต่อแบบฟรีได้", () => {
    expect(hasBillingAccess(DEFAULT_BILLING_STATE)).toBe(false);
    expect(read("src/app/(auth)/register/RegisterForm.tsx")).not.toContain("แพ็กเกจ Free");
    expect(read("src/app/(dashboard)/settings/billing/BillingManager.tsx")).not.toContain("กลับไปเป็นแพ็กเกจฟรี");
    expect(read("src/app/(dashboard)/stock/page.tsx")).not.toContain("ได้ฟรี");
  });

  it("ข้อความหมดอายุบอกว่าใช้งานไม่ได้ ไม่ใช่แค่จำกัดฟีเจอร์", () => {
    const alert = {
      organizationId: "org", organizationName: "ร้านทดสอบ", stage: "expired", promoTrial: true, daysLeft: 0,
      currentPeriodEnd: "2026-12-01T00:00:00Z",
    } as unknown as SubscriptionAlert;
    expect(buildTenantAlertCopy(alert).message).toContain("ใช้งานระบบไม่ได้");
  });
});
