export type BillingPlan = "free" | "starter" | "standard" | "premium" | "business" | "enterprise";

export type BillingStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "incomplete"
  | "incomplete_expired"
  | "unpaid"
  | "canceled"
  | "paused";

export interface BillingState {
  plan: BillingPlan;
  status: BillingStatus;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  /** Selected seats/stores/features when plan = "business" (build-your-own). */
  business?: BusinessPlanConfig | null;
  /**
   * ตั้งค่าเมื่อ subscription นี้มาจากโปรทดลองฟรี (subscriptions.promo_trial_code).
   * เป็นตัวชี้เดียวที่บอกว่า Enterprise ชุดนี้หมดอายุได้ — status='trialing'
   * อย่างเดียวเชื่อไม่ได้ เพราะมีข้อมูลเก่าที่เป็น enterprise/trialing อยู่ก่อนแล้ว
   */
  promoTrial?: boolean;
  /**
   * true = Enterprise แบบจำกัดเวลา (แอดมินตั้งวันหมดอายุไว้) — หมดแล้วตกเป็น free
   * false/undefined = สัญญาไม่มีวันหมดอายุ (ค่าเริ่มต้นของทุกแถวเดิม)
   */
  enterpriseLimited?: boolean;
}

/** A tenant-selected Business plan configuration (build-your-own). */
export interface BusinessPlanConfig {
  /** จำนวนที่นั่ง (สมาชิก/พนักงานที่ใช้ระบบได้) */
  seats: number;
  /** จำนวนสาขา */
  stores: number;
  /** ฟีเจอร์ที่เลือกเปิดใช้ */
  features: FeatureKey[];
}

export interface PlanFeatures {
  maxStores: number;
  maxMembers: number;
  groceryPos: boolean;
  couponManagement: boolean;
  loyaltyPoints: boolean;
  buffetManagement: boolean;
  stockManagement: boolean;
  advancedPrinting: boolean;
  qrOrdering: boolean;
  customerDisplay: boolean;
  offlinePos: boolean;
  lineNotify: boolean;
  attendanceGps: boolean;
  advancedReports: boolean;
  advancedPermissions: boolean;
  multiBranchReporting: boolean;
  apiIntegration: boolean;
  byoPaymentGateway: boolean;
  musicRequest: boolean;
  aiAssistant: boolean;
  aiVision: boolean;
  aiForecast: boolean;
  /** เงินเดือนขั้นสูง: ค่าทักษะ/อายุงาน/โบนัสยอดขาย/รอบ+ปิดงวด/สลิปของฉัน/ประกันสังคม-ภาษี */
  advancedPayroll: boolean;
  /** สินค้าซื้อขาด/รับฝากขาย: ล็อต ต้นทุนรายรส เคลียร์เงินเจ้าของ (Enterprise เท่านั้น) */
  consignment: boolean;
  /** ลูกค้าสแกน QR ลงโฆษณาบนจอลูกค้าเอง จ่ายเข้าร้านโดยตรง (ใช้ได้เมื่อมี customerDisplay ด้วย) */
  adSelfServe: boolean;
  /** สมุดบัญชีกลางของหุ้นส่วน (Premium ขึ้นไป) แยกจาก advancedReports ที่เริ่มตั้งแต่ Standard */
  partnerLedger: boolean;
  /** รายงานแยกบาร์กับครัว (Premium ขึ้นไป — เจ้าของเลือก 3 ม.ค. 2027) · Business ยังเลือกซื้อไม่ได้ ต้องให้เจ้าของเลือกราคาก่อน */
  sideSalesReport: boolean;
}

export type FeatureKey = keyof PlanFeatures;

export const DEFAULT_BILLING_STATE: BillingState = {
  plan: "free",
  status: "active",
  currentPeriodEnd: "2099-12-31T23:59:59Z",
  cancelAtPeriodEnd: false,
  trialEnd: null,
};

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  maxStores: "จำนวนสาขา",
  maxMembers: "จำนวนสมาชิก",
  groceryPos: "Grocery POS",
  couponManagement: "คูปอง",
  loyaltyPoints: "สะสมแต้ม",
  buffetManagement: "บุฟเฟต์",
  stockManagement: "จัดการสต็อก",
  advancedPrinting: "ปริ้นขั้นสูง",
  qrOrdering: "QR Ordering",
  customerDisplay: "จอลูกค้า",
  offlinePos: "ขายออฟไลน์ใน POS ร้านชำ",
  lineNotify: "แจ้งเตือน LINE / Telegram / มือถือ",
  attendanceGps: "GPS ลงเวลา",
  advancedReports: "รายงานขั้นสูง",
  advancedPermissions: "สิทธิ์ขั้นสูง",
  multiBranchReporting: "เพิ่มสาขาและรายงานหลายสาขา",
  apiIntegration: "API Integration",
  byoPaymentGateway: "Payment Gateway (BYO)",
  musicRequest: "ขอเพลง",
  aiAssistant: "ผู้ช่วย AI",
  aiVision: "AI อ่านภาพ",
  aiForecast: "AI พยากรณ์",
  advancedPayroll: "เงินเดือนขั้นสูง",
  consignment: "สินค้าซื้อขาด/ฝากขาย",
  adSelfServe: "รับลงโฆษณาผ่าน QR",
  partnerLedger: "สมุดหุ้นส่วน",
  sideSalesReport: "รายงานแยกบาร์กับครัว",
};

export const PLAN_LABELS: Record<BillingPlan, string> = {
  free: "Free",
  starter: "Starter",
  standard: "Standard",
  premium: "Premium",
  business: "Business",
  enterprise: "Enterprise",
};

/**
 * ฟีเจอร์ทุกตัวที่ระบบ build-your-own รู้จัก — รวมตัวที่ "ปิดขายอยู่" ด้วย
 *
 * เก็บครบไว้โดยตั้งใจ เพราะราคาที่ซูเปอร์แอดมินเคยแก้ไว้ (business_plan_prices)
 * และป้ายชื่อผูกกับคีย์พวกนี้ ลบออกจากรายการ = ข้อมูลราคาเดิมกลายเป็นขยะที่ไม่มีใคร
 * อ้างถึงและเปิดขายกลับไม่ได้โดยไม่ตั้งใหม่หมด
 */
export const BUSINESS_FEATURE_COMPONENTS = [
  "groceryPos",
  "couponManagement",
  "loyaltyPoints",
  "buffetManagement",
  "stockManagement",
  "advancedPrinting",
  "qrOrdering",
  "customerDisplay",
  "offlinePos",
  "lineNotify",
  "attendanceGps",
  "advancedReports",
  "advancedPermissions",
  "multiBranchReporting",
  "apiIntegration",
  "byoPaymentGateway",
  "musicRequest",
  "aiAssistant",
  "aiVision",
  "aiForecast",
  "advancedPayroll",
  "adSelfServe",
  "partnerLedger",
] as const satisfies readonly Exclude<FeatureKey, "maxStores" | "maxMembers">[];

export type BusinessFeatureKey = (typeof BUSINESS_FEATURE_COMPONENTS)[number];

/**
 * ฟีเจอร์ที่ "ปิดขาย" อยู่ตอนนี้ พร้อมเหตุผล — ยังอยู่ในระบบ เปิดกลับได้ด้วยการลบ
 * รายการออกจากที่นี่ที่เดียว
 *
 * กติกา: ร้านที่มี AI ต้องมีฟีเจอร์อื่นครบอยู่แล้ว — AI เป็นชั้นบนสุด ไม่ใช่ของที่
 * ซื้อแยกมาใช้กับแพ็กเกจที่ขาดฟีเจอร์
 *
 * ตอนนี้เลือก "ปิดไว้ก่อน" เพราะยังไม่มีร้านไหนใช้แผน business (ตรวจ prod 2026-09-21:
 * premium 7 / enterprise 9 / business 0) จึงยังไม่คุ้มที่จะสร้างกลไกบังคับ dependency
 *
 * ***ห้ามลบรายการออกจากที่นี่เฉย ๆ เพื่อเปิดขายกลับ*** — วันที่เปิด ต้องทำกลไกบังคับ
 * ให้ติ๊กฟีเจอร์ที่เหลือครบพร้อมกัน (และถอดไม่ได้ตราบที่ยังมี AI) มาพร้อมกันในรอบเดียว
 * ไม่งั้นจะกลับไปขายสถานะที่กติกาบอกว่าเป็นไปไม่ได้ และผู้ช่วย AI หลังร้านจะต้อง
 * รับมือเคส "แพ็กเกจไม่รองรับฟีเจอร์ที่กำลังจะสั่ง" กลางคำสั่งงานอีกครั้ง
 */
export const BUSINESS_UNAVAILABLE_FEATURES: Partial<Record<BusinessFeatureKey, string>> = {
  aiAssistant: "ผู้ช่วย AI มีเฉพาะแพ็กเกจ Enterprise",
  aiVision: "AI สแกนเมนู มีเฉพาะแพ็กเกจ Enterprise",
  aiForecast: "AI พยากรณ์ มีเฉพาะแพ็กเกจ Enterprise",
};

/**
 * ฟีเจอร์ที่ร้าน build-your-own เลือกซื้อได้จริงตอนนี้
 *
 * เป็นแหล่งความจริงของหน้าเลือกแพ็กและของ normalizeBusinessConfig — ฟีเจอร์ที่ปิดขาย
 * จะถูกกรองทิ้งจาก config ที่ส่งเข้ามา ต่อให้ยัดมาตรง ๆ ก็ไม่ได้สิทธิ์
 */
export const BUSINESS_SELECTABLE_FEATURES: readonly BusinessFeatureKey[] =
  BUSINESS_FEATURE_COMPONENTS.filter((key) => !(key in BUSINESS_UNAVAILABLE_FEATURES));

/** Builds the effective feature set for a Business config (pure). */
export function businessConfigToPlanFeatures(config: BusinessPlanConfig): PlanFeatures {
  const features: PlanFeatures = {
    ...PLAN_FEATURES.free,
    maxStores: Math.max(1, config.stores),
    maxMembers: Math.max(1, config.seats),
  };
  for (const key of config.features) {
    if ((BUSINESS_SELECTABLE_FEATURES as readonly FeatureKey[]).includes(key)) {
      features[key as Exclude<FeatureKey, "maxStores" | "maxMembers">] = true;
    }
  }
  return features;
}

const PLAN_FEATURES: Record<Exclude<BillingPlan, "business">, PlanFeatures> = {
  free: {
    maxStores: 1,
    maxMembers: 1,
    groceryPos: false,
    couponManagement: false,
    loyaltyPoints: false,
    buffetManagement: false,
    stockManagement: false,
    advancedPrinting: false,
    qrOrdering: false,
    customerDisplay: false,
    offlinePos: false,
    lineNotify: false,
    attendanceGps: false,
    advancedReports: false,
    advancedPermissions: false,
    multiBranchReporting: false,
    apiIntegration: false,
    byoPaymentGateway: false,
    musicRequest: false,
    aiAssistant: false,
    aiVision: false,
    aiForecast: false,
    advancedPayroll: false,
    consignment: false,
    adSelfServe: false,
    partnerLedger: false,
    sideSalesReport: false,
  },
  starter: {
    maxStores: 1,
    maxMembers: 3,
    groceryPos: true,
    couponManagement: false,
    loyaltyPoints: false,
    buffetManagement: false,
    stockManagement: false,
    advancedPrinting: false,
    qrOrdering: false,
    customerDisplay: false,
    offlinePos: false,
    lineNotify: false,
    attendanceGps: false,
    advancedReports: false,
    advancedPermissions: false,
    multiBranchReporting: false,
    apiIntegration: false,
    byoPaymentGateway: false,
    musicRequest: false,
    aiAssistant: false,
    aiVision: false,
    aiForecast: false,
    advancedPayroll: false,
    consignment: false,
    adSelfServe: false,
    partnerLedger: false,
    sideSalesReport: false,
  },
  standard: {
    maxStores: 3,
    maxMembers: 10,
    groceryPos: true,
    couponManagement: false,
    loyaltyPoints: false,
    buffetManagement: true,
    stockManagement: true,
    advancedPrinting: true,
    qrOrdering: false,
    customerDisplay: false,
    offlinePos: false,
    lineNotify: false,
    attendanceGps: false,
    advancedReports: true,
    advancedPermissions: false,
    multiBranchReporting: false,
    apiIntegration: false,
    byoPaymentGateway: false,
    musicRequest: false,
    aiAssistant: false,
    aiVision: false,
    aiForecast: false,
    advancedPayroll: false,
    consignment: false,
    adSelfServe: false,
    partnerLedger: false,
    sideSalesReport: false,
  },
  premium: {
    maxStores: 5,
    maxMembers: 50,
    groceryPos: true,
    couponManagement: true,
    loyaltyPoints: true,
    buffetManagement: true,
    stockManagement: true,
    advancedPrinting: true,
    qrOrdering: true,
    customerDisplay: false,
    offlinePos: true,
    lineNotify: true,
    attendanceGps: true,
    advancedReports: true,
    advancedPermissions: true,
    multiBranchReporting: false,
    apiIntegration: false,
    byoPaymentGateway: true,
    musicRequest: false,
    aiAssistant: false,
    aiVision: false,
    aiForecast: false,
    advancedPayroll: false,
    consignment: false,
    adSelfServe: false,
    partnerLedger: true,
    sideSalesReport: true,
  },
  enterprise: {
    maxStores: Infinity,
    maxMembers: Infinity,
    groceryPos: true,
    couponManagement: true,
    loyaltyPoints: true,
    buffetManagement: true,
    stockManagement: true,
    advancedPrinting: true,
    qrOrdering: true,
    customerDisplay: true,
    offlinePos: true,
    lineNotify: true,
    attendanceGps: true,
    advancedReports: true,
    advancedPermissions: true,
    multiBranchReporting: true,
    apiIntegration: true,
    byoPaymentGateway: true,
    musicRequest: true,
    aiAssistant: true,
    aiVision: true,
    aiForecast: true,
    advancedPayroll: true,
    consignment: true,
    adSelfServe: true,
    partnerLedger: true,
    sideSalesReport: true,
  },
};

/** Read-only definition for public plan comparisons; does not grant tenant access. */
export function getPlanDefinition(plan: Exclude<BillingPlan, "business">): Readonly<PlanFeatures> {
  return { ...PLAN_FEATURES[plan] };
}

export function isAccessAllowed(state: BillingState): boolean {
  switch (state.status) {
    case "active":
    case "trialing":
      return true;
    case "past_due":
      return true; // grace access — show billing warning in UI
    case "incomplete":
    case "incomplete_expired":
    case "unpaid":
    case "canceled":
    case "paused":
      return false;
    default: {
      const _exhaustive: never = state.status;
      void _exhaustive;
      return false;
    }
  }
}

/** Plans that are paid per period and lose their features when the window lapses. */
function isExpiringPlan(plan: BillingPlan): boolean {
  return plan === "starter" || plan === "standard" || plan === "premium" || plan === "business";
}

/**
 * Enterprise หมดอายุได้เฉพาะเมื่อถูกทำเครื่องหมายไว้ชัดเจนเท่านั้น —
 * แอดมินตั้งเป็นแบบจำกัดเวลา (enterpriseLimited) หรือมาจากโปรทดลองฟรี (promoTrial).
 * แถวที่ไม่มีเครื่องหมายทั้งคู่ = สัญญาไม่มีวันหมดอายุ (พฤติกรรมเดิมของข้อมูลเก่า).
 */
export function isExpiringState(state: BillingState): boolean {
  if (state.plan === "enterprise") {
    return state.enterpriseLimited === true || state.promoTrial === true;
  }
  return isExpiringPlan(state.plan);
}

/** True when the paid window is still valid at `now`. Duplicated from pricing.ts
 * (isSubscriptionCurrent) because importing it here would be a circular import. */
function isPeriodCurrent(currentPeriodEnd: string, now: Date): boolean {
  const exp = new Date(currentPeriodEnd);
  return !Number.isNaN(exp.getTime()) && exp.getTime() > now.getTime();
}

export function getPlanFeatures(state: BillingState, now: Date = new Date()): PlanFeatures {
  if (!isAccessAllowed(state)) return PLAN_FEATURES.free;
  // Expired paid plans degrade to free everywhere — including public surfaces
  // (QR ordering, music player) and API/webhook/notification paths that are not
  // behind the dashboard billing-redirect gate.
  if (isExpiringState(state) && !isPeriodCurrent(state.currentPeriodEnd, now)) {
    return PLAN_FEATURES.free;
  }
  if (state.plan === "business") {
    // No stored config (e.g. plan set manually without a purchase) = free features.
    return state.business ? businessConfigToPlanFeatures(state.business) : PLAN_FEATURES.free;
  }
  return PLAN_FEATURES[state.plan] ?? PLAN_FEATURES.free;
}

export function getFeatureLimit(
  state: BillingState,
  feature: Extract<FeatureKey, "maxStores" | "maxMembers">,
): number {
  return getPlanFeatures(state)[feature];
}

export function explainFeatureLock(
  state: BillingState,
  feature: FeatureKey,
): string | null {
  const features = getPlanFeatures(state);
  const value = features[feature];
  if (typeof value === "number") return null;
  if (value) return null;
  return `${FEATURE_LABELS[feature]} ถูกจำกัดในแพ็กเกจ ${PLAN_LABELS[state.plan]}`;
}

export function canUseFeature(
  state: BillingState,
  feature: keyof PlanFeatures,
): boolean {
  const features = getPlanFeatures(state);
  const val = features[feature];
  return typeof val === "boolean" ? val : (val as number) > 0;
}
