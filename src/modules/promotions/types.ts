export type CouponDiscountType = "amount" | "percentage";

export type CouponRejectionReason =
  | "coupon_code_mismatch"
  | "coupon_inactive"
  | "coupon_wrong_store"
  | "coupon_not_started"
  | "coupon_expired"
  | "coupon_min_subtotal"
  | "coupon_usage_limit"
  | "coupon_customer_usage_limit"
  | "coupon_customer_required"
  | "coupon_manual_discount_conflict"
  | "coupon_invalid_discount"
  | "coupon_delivery_only";

/** คูปองลดอะไร: items = ค่าอาหาร · delivery = ค่าส่ง (สั่งออนไลน์แบบส่งถึงบ้านเท่านั้น) */
export type CouponAppliesTo = "items" | "delivery";

export interface CouponPolicy {
  id: string;
  storeId: string;
  code: string;
  name: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minSubtotal: number;
  startsAt?: string | null;
  endsAt?: string | null;
  isActive: boolean;
  maxRedemptions?: number | null;
  redeemedCount: number;
  maxRedemptionsPerCustomer?: number | null;
  customerRedeemedCount: number;
  customerIds?: string[];
  stackableWithManualDiscount?: boolean;
  /** ใช้ในหน้าสั่งออนไลน์ได้ (ร้านต้องเปิดรับคูปองออนไลน์ด้วย) */
  allowOnline?: boolean;
  /** ไม่ระบุ = items (คูปองเดิม) */
  appliesTo?: CouponAppliesTo;
}

export interface CouponEvaluationInput {
  coupon: CouponPolicy;
  cart: {
    storeId: string;
    subtotal: number;
    discount: number;
  };
  code: string;
  customerId?: string | null;
  now?: string | Date;
}

export type CouponEvaluation =
  | {
      ok: true;
      couponId: string;
      discount: number;
      normalizedCode: string;
    }
  | {
      ok: false;
      discount: 0;
      normalizedCode: string;
      reason: CouponRejectionReason;
    };
