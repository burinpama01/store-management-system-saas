/**
 * Customer display snapshot shared by every POS (web, Windows program, native app) and every
 * display transport (BroadcastChannel, second screen, paired device). No imports on purpose:
 * the React Native app compiles this file too.
 */
export const CUSTOMER_DISPLAY_CHANNEL = "storeos:grocery-pos:customer-display";

export type CustomerDisplayStatus = "idle" | "scanning" | "checkout" | "paid";

export interface CustomerDisplayPayment {
  /** QR payload (PromptPay or TrueMoney EMV). Field name kept for BroadcastChannel compat. */
  method: "qr_promptpay" | "truemoney";
  amount: number;
  promptPayPayload: string;
  /** Ready-made QR image (data URI) when the sender has no EMV payload, e.g. the native app. */
  imageUri?: string;
}

export interface CustomerDisplayCustomer {
  name?: string;
  pointsEarned?: number;
  pointsBalance?: number;
}

export interface CustomerDisplaySnapshot {
  channel: typeof CUSTOMER_DISPLAY_CHANNEL;
  status: CustomerDisplayStatus;
  customerName?: string;
  customer?: CustomerDisplayCustomer;
  items: Array<{
    name: string;
    variantName?: string;
    options: string[];
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
  subtotal: number;
  discount: number;
  total: number;
  payment?: CustomerDisplayPayment;
  updatedAt: string;
}
