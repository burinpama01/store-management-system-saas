import { isExpiringState, type BillingState } from "@/modules/billing/types";
import { daysUntil } from "@/modules/billing/status-display";
import type { NativeBillingNotice } from "./parity-contracts";

/** แจ้งเตือนล่วงหน้ากี่วันก่อนแพ็กเกจหมด */
export const BILLING_NOTICE_DAYS = 7;

/**
 * คำเตือนแพ็กเกจสำหรับแอป POS (แถบบนหน้าแรก/หน้าขาย) — คิดที่เซิร์ฟเวอร์เท่านั้น
 * - past_due = ตัดเงินไม่ผ่าน ยังใช้ได้ช่วงผ่อนผัน
 * - expiring = แพ็กเกจที่หมดอายุได้ เหลือ ≤ 7 วัน
 * - สัญญา Enterprise ไม่มีวันหมด / เหลือเกิน 7 วัน = ไม่เตือน
 */
export function nativeBillingNotice(state: BillingState | null, now: Date = new Date()): NativeBillingNotice | null {
  if (!state) return null;
  const expires = isExpiringState(state);
  const daysLeft = expires && state.currentPeriodEnd ? daysUntil(state.currentPeriodEnd, now) : null;
  if (state.status === "past_due") return { kind: "past_due", daysLeft };
  if (daysLeft !== null && daysLeft <= BILLING_NOTICE_DAYS) return { kind: "expiring", daysLeft };
  return null;
}

/** รหัสใน body 403 เมื่อแพ็กเกจหมด — แอปใช้แยกจาก error อื่น และรู้ว่ายังไม่ได้สร้างออเดอร์ */
export const BILLING_INACTIVE_CODE = "billing_inactive";
