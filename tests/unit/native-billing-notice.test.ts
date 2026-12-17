import { describe, expect, it } from "vitest";
import { nativeBillingNotice } from "@/modules/native-pos/billing-notice";
import type { BillingState } from "@/modules/billing/types";

const now = new Date("2026-12-18T05:00:00Z");
const state = (over: Partial<BillingState>): BillingState => ({ plan: "standard", status: "active", currentPeriodEnd: "2027-01-30T00:00:00Z", cancelAtPeriodEnd: false, trialEnd: null, ...over });

describe("nativeBillingNotice (คำเตือนแพ็กเกจในแอป)", () => {
  it("ไม่เตือนเมื่อยังเหลือเกิน 7 วัน หรือไม่มีข้อมูล", () => {
    expect(nativeBillingNotice(state({}), now)).toBeNull();
    expect(nativeBillingNotice(null, now)).toBeNull();
  });
  it("เตือนเมื่อเหลือ ≤ 7 วัน พร้อมจำนวนวัน", () => {
    expect(nativeBillingNotice(state({ currentPeriodEnd: "2026-12-21T00:00:00Z" }), now)).toEqual({ kind: "expiring", daysLeft: 3 });
    expect(nativeBillingNotice(state({ currentPeriodEnd: "2026-12-25T05:00:00Z" }), now)).toEqual({ kind: "expiring", daysLeft: 7 });
  });
  it("ค้างชำระ (past_due) เตือนเสมอ", () => {
    expect(nativeBillingNotice(state({ status: "past_due" }), now)).toEqual({ kind: "past_due", daysLeft: 43 });
  });
  it("สัญญา Enterprise ไม่มีวันหมด ไม่เตือนแม้วันที่ในแถวจะผ่านไปแล้ว", () => {
    expect(nativeBillingNotice(state({ plan: "enterprise", currentPeriodEnd: "2026-12-19T00:00:00Z" }), now)).toBeNull();
  });
  it("Enterprise แบบจำกัดเวลา/ทดลองฟรีเตือนเหมือนแพ็กเกจทั่วไป", () => {
    expect(nativeBillingNotice(state({ plan: "enterprise", promoTrial: true, currentPeriodEnd: "2026-12-20T05:00:00Z" }), now)).toEqual({ kind: "expiring", daysLeft: 2 });
  });
});

describe("nativeBillingNotice ปัดวันขึ้น", () => {
  it("เหลือ 7 วัน 6 ชม. = 8 วัน ไม่เตือน; 6 วัน 1 ชม. = 7 วัน เตือน", () => {
    expect(nativeBillingNotice(state({ currentPeriodEnd: "2026-12-25T11:00:00Z" }), now)).toBeNull();
    expect(nativeBillingNotice(state({ currentPeriodEnd: "2026-12-24T06:00:00Z" }), now)).toEqual({ kind: "expiring", daysLeft: 7 });
  });
});
