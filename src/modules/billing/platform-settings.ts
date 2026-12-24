import { unstable_noStore as noStore } from "next/cache";
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { mapError } from "@/shared/utils/error";
import type { FreeTrialCampaign } from "./free-trial";

export interface PlatformPromptPaySettings {
  billingProvider: "promptpay" | "stripe" | "beam";
  promptpayId: string | null;
  promptpayName: string | null;
  /** EMVCo payload decoded from an uploaded QR image (for accounts w/o a PromptPay id). */
  promptpayStaticPayload: string | null;
  /** Sender for Enterprise request emails; null falls back to ENTERPRISE_FROM_EMAIL env. */
  enterpriseFromEmail: string | null;
  /** Super-admin system logo (StoreOS brand mark); null falls back to /logo.png. */
  logoUrl: string | null;
  /** StoreOS Connect: base URL ของ JDC Edge Functions (เช่น https://xxx.supabase.co/functions/v1). */
  jdcFunctionsBaseUrl: string | null;
  /** StoreOS Connect: JDC API key (แนบ Authorization ตอนเรียก edge function) — JDC ออกให้ชุดเดียวทั้งระบบ. */
  jdcApiKey: string | null;
  /** StoreOS Connect: shared HMAC secret ทั้งขาเข้า/ออก — JDC ออกให้ชุดเดียวทั้งระบบ. */
  jdcWebhookSecret: string | null;
  /** แคมเปญทดลอง Enterprise ฟรี 30 วัน: เปิดรับอยู่ไหม. */
  freeTrialEnabled: boolean;
  /** null = เริ่มรับทันที. */
  freeTrialStartsAt: string | null;
  /** null = ไม่มีกำหนดปิด (ปิดด้วยสวิตช์เอง). */
  freeTrialEndsAt: string | null;
}

const DEFAULTS: PlatformPromptPaySettings = {
  billingProvider: "promptpay",
  promptpayId: null,
  promptpayName: null,
  promptpayStaticPayload: null,
  enterpriseFromEmail: null,
  logoUrl: null,
  jdcFunctionsBaseUrl: null,
  jdcApiKey: null,
  jdcWebhookSecret: null,
  freeTrialEnabled: true,
  freeTrialStartsAt: null,
  freeTrialEndsAt: null,
};

/** Reads the singleton platform settings row. Service-client only. */
export async function getPlatformSettings(): Promise<PlatformPromptPaySettings> {
  const supabase = await createSupabaseServiceClient();
  const { data } = await supabase
    .from("platform_settings")
    .select("billing_provider, promptpay_id, promptpay_name, promptpay_static_payload, enterprise_from_email, logo_url, jdc_functions_base_url, jdc_api_key, jdc_webhook_secret, free_trial_enabled, free_trial_starts_at, free_trial_ends_at")
    .eq("id", "singleton")
    .maybeSingle();
  if (!data) return DEFAULTS;
  return {
    billingProvider: data.billing_provider,
    promptpayId: data.promptpay_id,
    promptpayName: data.promptpay_name,
    promptpayStaticPayload: data.promptpay_static_payload,
    enterpriseFromEmail: data.enterprise_from_email,
    logoUrl: data.logo_url ?? null,
    jdcFunctionsBaseUrl: data.jdc_functions_base_url ?? null,
    jdcApiKey: data.jdc_api_key ?? null,
    jdcWebhookSecret: data.jdc_webhook_secret ?? null,
    freeTrialEnabled: data.free_trial_enabled ?? true,
    freeTrialStartsAt: data.free_trial_starts_at ?? null,
    freeTrialEndsAt: data.free_trial_ends_at ?? null,
  };
}

/** ช่วงเวลาแคมเปญทดลอง Enterprise ฟรี 30 วัน (super-admin ตั้งที่ /system/pricing). */
export async function getFreeTrialCampaign(): Promise<FreeTrialCampaign> {
  noStore();
  const s = await getPlatformSettings();
  return {
    enabled: s.freeTrialEnabled,
    startsAt: s.freeTrialStartsAt,
    endsAt: s.freeTrialEndsAt,
  };
}

/** อัปเดตเฉพาะแคมเปญทดลองฟรี (ไม่แตะ PromptPay/Connect). */
export async function updateFreeTrialCampaign(
  input: { enabled: boolean; startsAt: string | null; endsAt: string | null },
  actorUserId: string,
) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("platform_settings").upsert(
    {
      id: "singleton",
      free_trial_enabled: input.enabled,
      free_trial_starts_at: input.startsAt,
      free_trial_ends_at: input.endsAt,
      updated_by: actorUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

/** StoreOS Connect: base URL ของ JDC Edge Functions (super-admin ตั้ง). null = ยังไม่ตั้ง */
export async function getJdcFunctionsBaseUrl(): Promise<string | null> {
  const { jdcFunctionsBaseUrl } = await getPlatformSettings();
  return jdcFunctionsBaseUrl?.trim() || null;
}

/** StoreOS Connect: JDC API key (Authorization ตอนเรียก edge function). null = ไม่แนบ (verify_jwt=false) */
export async function getJdcApiKey(): Promise<string | null> {
  const { jdcApiKey } = await getPlatformSettings();
  return jdcApiKey?.trim() || null;
}

/** StoreOS Connect: shared HMAC secret (ทั้งขาเข้า/ออก). null = ยังไม่ตั้ง */
export async function getJdcWebhookSecret(): Promise<string | null> {
  const { jdcWebhookSecret } = await getPlatformSettings();
  return jdcWebhookSecret?.trim() || null;
}

/** อัปเดต config StoreOS Connect ระดับแพลตฟอร์ม (URL + JDC key + webhook secret) */
export async function updateJdcConnectConfig(
  input: { functionsBaseUrl?: string | null; apiKey?: string | null; webhookSecret?: string | null },
  actorUserId: string,
) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("platform_settings").upsert(
    {
      id: "singleton",
      ...(input.functionsBaseUrl !== undefined
        ? { jdc_functions_base_url: input.functionsBaseUrl?.trim() || null }
        : {}),
      ...(input.apiKey !== undefined ? { jdc_api_key: input.apiKey?.trim() || null } : {}),
      ...(input.webhookSecret !== undefined
        ? { jdc_webhook_secret: input.webhookSecret?.trim() || null }
        : {}),
      updated_by: actorUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

/**
 * System logo URL (read on every page that renders the brand). Marked dynamic
 * so the shared root layout reflects a freshly uploaded logo without a rebuild.
 */
export async function getPlatformLogoUrl(): Promise<string | null> {
  noStore();
  const { logoUrl } = await getPlatformSettings();
  return logoUrl?.trim() || null;
}

/** Updates only the system logo on the singleton row. */
export async function updatePlatformLogo(logoUrl: string | null, actorUserId: string) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("platform_settings").upsert(
    {
      id: "singleton",
      logo_url: logoUrl?.trim() || null,
      updated_by: actorUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

/**
 * Resolves the active Enterprise sender: the super-admin DB setting first, then
 * the ENTERPRISE_FROM_EMAIL / EMAIL_FROM env fallback. Returns null when neither set.
 */
export async function getEnterpriseFromEmail(): Promise<string | null> {
  const settings = await getPlatformSettings();
  const fromEnv = process.env.ENTERPRISE_FROM_EMAIL || process.env.EMAIL_FROM || null;
  return settings.enterpriseFromEmail?.trim() || fromEnv;
}

const SENDER_RETRY_DELAYS_MS = [500, 1500];

/**
 * เหมือน getEnterpriseFromEmail แต่แยก "อ่านไม่ได้" ออกจาก "ยังไม่ได้ตั้ง": ลองซ้ำก่อน แล้ว throw
 * ใช้กับงานที่ส่งได้ครั้งเดียว (cron วันละครั้ง) ซึ่งห้ามเผลอถอยไปใช้ผู้ส่งทดสอบใน env
 */
export async function requireEnterpriseFromEmail(retryDelaysMs: number[] = SENDER_RETRY_DELAYS_MS): Promise<string | null> {
  const supabase = await createSupabaseServiceClient();
  for (let attempt = 0; ; attempt += 1) {
    const { data, error } = await supabase
      .from("platform_settings")
      .select("enterprise_from_email")
      .eq("id", "singleton")
      .maybeSingle();
    if (!error) {
      return data?.enterprise_from_email?.trim() || process.env.ENTERPRISE_FROM_EMAIL || process.env.EMAIL_FROM || null;
    }
    if (attempt >= retryDelaysMs.length) {
      throw new Error(`อ่านผู้ส่งอีเมลจากการตั้งค่าระบบไม่ได้: ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
  }
}

/** Updates only the Enterprise sender on the singleton row (leaves PromptPay fields intact). */
export async function updateEnterpriseFromEmail(fromEmail: string | null, actorUserId: string) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("platform_settings").upsert(
    {
      id: "singleton",
      enterprise_from_email: fromEmail?.trim() || null,
      updated_by: actorUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

/** True when PromptPay is the active SaaS payment provider (Stripe disabled). */
export async function isPromptPayActive(): Promise<boolean> {
  const settings = await getPlatformSettings();
  return settings.billingProvider === "promptpay";
}

export async function updatePlatformPromptPay(
  input: Partial<Omit<PlatformPromptPaySettings, never>>,
  actorUserId: string,
) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("platform_settings").upsert(
    {
      id: "singleton",
      billing_provider: input.billingProvider ?? "promptpay",
      promptpay_id: input.promptpayId ?? null,
      promptpay_name: input.promptpayName ?? null,
      promptpay_static_payload: input.promptpayStaticPayload ?? null,
      updated_by: actorUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}
