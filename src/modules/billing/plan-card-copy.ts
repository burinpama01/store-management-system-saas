import { getPlanDefinition, type BillingPlan, type BusinessFeatureKey } from "./types";
import type { PaidTier } from "./pricing";

/**
 * จำนวนสาขาที่แพ็กเกจใช้ได้จริง — ด่านเดียวกับ createBranchAction (settings/branches/actions.ts)
 *
 * maxStores อย่างเดียวบอกไม่ได้: Standard/Premium มี maxStores 3/5 แต่ไม่มี multiBranchReporting
 * จึงกดเพิ่มสาขาไม่ได้ ข้อความที่ร้านเห็นก่อนซื้อต้องอ่านจากตัวนี้ ห้ามพิมพ์เลขเอง
 */
export function usableStores(plan: Exclude<BillingPlan, "business">): number {
  const features = getPlanDefinition(plan);
  return features.multiBranchReporting ? features.maxStores : 1;
}

const TIER_CARD_DETAIL: Record<PaidTier, string> = {
  starter: "ขายหน้าร้าน, POS ร้านชำ, เมนู, ใบเสร็จ",
  standard: "ทุกอย่างใน Starter + บุฟเฟต์, สต็อก, พิมพ์ขั้นสูง, รายงานขั้นสูง",
  premium:
    "ทุกอย่างใน Standard + สั่งผ่าน QR, คูปองและสะสมแต้ม, ขายออฟไลน์ใน POS ร้านชำ, แจ้งเตือน LINE/Telegram/มือถือ, ลงเวลาด้วย GPS, กำหนดสิทธิ์รายคน, เชื่อม Beam/TrueMoney",
};

/** คำอธิบายบนการ์ดเลือกแพ็กเกจ (ตั้งค่า > แพ็กเกจ) */
export function planCardCopy(tier: PaidTier): string {
  return `${usableStores(tier)} สาขา / ${getPlanDefinition(tier).maxMembers} สมาชิก · ${TIER_CARD_DETAIL[tier]}`;
}

/** เงื่อนไขที่ร้านต้องรู้ก่อนติ๊กซื้อฟีเจอร์ในแพ็กเกจ Business */
export const BUSINESS_FEATURE_NOTES: Partial<Record<BusinessFeatureKey, string>> = {
  multiBranchReporting: "ต้องเลือกข้อนี้จึงจะเพิ่มสาขาได้",
  offlinePos: "ต้องเลือก Grocery POS ด้วย",
  adSelfServe: "ต้องเลือกจอลูกค้าด้วย",
  musicRequest: "ต้องให้ StoreOS อนุมัติใบอนุญาตเพลงก่อน",
};
