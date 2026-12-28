import { readBillingStateStrict } from "@/modules/billing/billing-service";
import { canUseFeature } from "@/modules/billing/types";
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { buildPromptPayPayload } from "./promptpay-qr";

/**
 * Quick Print only: ที่อยู่พร้อมเพย์ต้องมาจากค่าร้านจริง และต้องรู้ policy การจ่ายก่อน
 * ไม่ยืม getBeamConfig (อ่าน DB ล้มแล้วคืน null) และไม่โหลด/ถอดรหัส credentials
 * ผู้เรียกต้องตรวจสิทธิ์ POS และ active store/org ก่อนแล้ว — คืน null = ใบตรวจรายการไม่มี QR
 */
export async function readQuickPrintPromptPayId(
  storeId: string,
  organizationId: string,
  promptpayId?: string | null,
): Promise<string | null> {
  const id = promptpayId?.trim();
  if (!id) return null;
  try {
    // ตรวจรูปแบบก่อน (ไม่มีการสร้าง payment/charge จริง)
    buildPromptPayPayload({ recipientId: id, amount: 1 });
    const billing = await readBillingStateStrict(organizationId);
    if (!billing) return null; // อ่าน billing ไม่ได้ ≠ free tier
    if (!canUseFeature(billing, "byoPaymentGateway")) return id;
    const client = await createSupabaseServerClient();
    // RLS ของ payment_provider_configs ให้ store member อ่านได้; เลือกเพียง policy สาธารณะ
    const { data, error } = await client.from("payment_provider_configs")
      .select("is_enabled, disabled_at, public_config")
      .eq("store_id", storeId)
      .eq("organization_id", organizationId)
      .eq("provider_key", "beam")
      .eq("mode", "open_api")
      .maybeSingle();
    if (error) return null; // fail-closed: ไม่ทราบ policy ไม่ส่ง QR ชำระเงิน
    if (!data) return id; // อ่านสำเร็จและไม่มี config
    if (typeof data.is_enabled !== "boolean" ||
        (data.disabled_at !== null && typeof data.disabled_at !== "string")) return null;
    if (!data.is_enabled || data.disabled_at) return id;
    const config = data.public_config;
    if (config === null) return id;
    if (typeof config !== "object" || Array.isArray(config)) return null;
    const hide = (config as Record<string, unknown>).hidePromptPayQr;
    if (hide === true) return null;
    if (hide !== false && hide !== undefined) return null;
    return id;
  } catch {
    // อ่าน policy ไม่ได้ หรือ PromptPay ไม่ถูกต้อง: ใบตรวจรายการยังใช้ได้โดยไม่แสดง QR
    return null;
  }
}
