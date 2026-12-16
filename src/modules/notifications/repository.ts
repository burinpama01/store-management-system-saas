import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
} from "@/server/integrations/supabase/server";
import { mapError } from "@/shared/utils/error";
import type { Database, Json } from "@/server/integrations/supabase/database.types";
import type { NotificationChannel, NotificationType } from "./types";
import { isPushRecipientRole } from "./types";
import type { Role } from "@/modules/tenants/types";
import { listResignedUserIds } from "@/modules/hr/employment-status";
import { logSystemEvent } from "@/modules/system/event-log";

type NotificationSettingRow = Database["public"]["Tables"]["notification_settings"]["Row"];
type NotificationTargetRow = Database["public"]["Tables"]["notification_targets"]["Row"];
type LineAccountLinkRow = Database["public"]["Tables"]["line_account_links"]["Row"];
type LineAccountLinkSessionRow = Database["public"]["Tables"]["line_account_link_sessions"]["Row"];
type LineNotificationTargetRow = Database["public"]["Tables"]["line_notification_targets"]["Row"];
type NotificationClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

const TELEGRAM_CHAT_ID_RE = /^-?[0-9]{5,32}$/;

export interface NotificationSetting {
  id: string;
  organizationId: string;
  storeId: string;
  type: NotificationType;
  channel: NotificationChannel;
  enabled: boolean;
  destination: "owner" | "group" | "all";
  createdAt: string;
  updatedAt: string;
}

export interface NotificationSettingInput {
  type: NotificationType;
  channel: NotificationChannel;
  enabled: boolean;
  destination?: "owner" | "group" | "all";
}

export interface TelegramNotificationTarget {
  id: string;
  organizationId: string;
  channel: "telegram";
  telegramChatId: string;
  createdAt: string;
  updatedAt: string;
}

export interface LineAccountLink {
  id: string;
  organizationId: string;
  userId: string;
  lineUserId: string;
  status: "active" | "unlinked";
  linkedAt: string;
  unlinkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LineAccountLinkSession {
  id: string;
  organizationId: string;
  userId: string;
  nonceHash: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface LineNotificationTarget {
  id: string;
  organizationId: string;
  targetType: "user" | "group" | "room";
  targetId: string;
  lineUserId: string | null;
  status: "active" | "unlinked";
  linkedBy: string | null;
  linkedAt: string;
  unlinkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRepositoryOptions {
  useServiceRole?: boolean;
}

function normalizeTelegramChatId(chatId: string) {
  const value = chatId.trim();
  return TELEGRAM_CHAT_ID_RE.test(value) ? value : null;
}

async function getNotificationClient(options: NotificationRepositoryOptions = {}): Promise<NotificationClient> {
  return options.useServiceRole
    ? await createSupabaseServiceClient()
    : await createSupabaseServerClient();
}

function mapNotificationSetting(row: NotificationSettingRow): NotificationSetting {
  return {
    id: row.id,
    organizationId: row.organization_id,
    storeId: row.store_id,
    type: row.notification_type,
    channel: row.channel,
    enabled: row.enabled,
    destination: row.destination,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTelegramNotificationTarget(row: NotificationTargetRow): TelegramNotificationTarget {
  return {
    id: row.id,
    organizationId: row.organization_id,
    channel: row.channel,
    telegramChatId: row.telegram_chat_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLineAccountLink(row: LineAccountLinkRow): LineAccountLink {
  return {
    id: row.id,
    organizationId: row.organization_id,
    userId: row.user_id,
    lineUserId: row.line_user_id,
    status: row.status,
    linkedAt: row.linked_at,
    unlinkedAt: row.unlinked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLineAccountLinkSession(row: LineAccountLinkSessionRow): LineAccountLinkSession {
  return {
    id: row.id,
    organizationId: row.organization_id,
    userId: row.user_id,
    nonceHash: row.nonce_hash,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    createdAt: row.created_at,
  };
}

function mapLineNotificationTarget(row: LineNotificationTargetRow): LineNotificationTarget {
  return {
    id: row.id,
    organizationId: row.organization_id,
    targetType: row.target_type,
    targetId: row.target_id,
    lineUserId: null,
    status: row.status,
    linkedBy: row.linked_by,
    linkedAt: row.linked_at,
    unlinkedAt: row.unlinked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLineAccountLinkTarget(row: LineAccountLinkRow): LineNotificationTarget {
  return {
    id: row.id,
    organizationId: row.organization_id,
    targetType: "user",
    targetId: row.line_user_id,
    lineUserId: row.line_user_id,
    status: row.status,
    linkedBy: row.user_id,
    linkedAt: row.linked_at,
    unlinkedAt: row.unlinked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface DevicePushToken {
  id: string;
  userId: string;
  organizationId: string;
  storeId: string | null;
  platform: "android" | "ios";
  token: string;
  /** รุ่นแอปจาก User-Agent ตอนลงทะเบียน (null = แอปรุ่นเก่าที่ไม่ส่งเลขรุ่น) */
  appVersion: string | null;
}

export async function upsertDevicePushToken(input: {
  userId: string;
  organizationId: string;
  storeId: string | null;
  platform: "android" | "ios";
  token: string;
  appVersion: string | null;
}) {
  // service client: ผู้เรียก (registerPushTokenAction) ยืนยันตัวตนแล้ว — ถ้าใช้ RLS แถว token
  // ที่เจ้าของเดิมเป็นคนอื่น (เครื่องร้านเดียวกันสลับบัญชี) จะ update ไม่ได้ token จึงค้างอยู่กับ
  // บัญชีเก่า/รุ่นแอปเก่าตลอด; token = เครื่องนี้ ต้องผูกกับคนที่ใช้เครื่องอยู่ตอนนี้
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("device_push_tokens").upsert(
    {
      user_id: input.userId,
      organization_id: input.organizationId,
      store_id: input.storeId,
      platform: input.platform,
      token: input.token,
      app_version: input.appVersion,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "token" },
  );

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function listOrganizationPushTokens(organizationId: string) {
  const supabase = await createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("device_push_tokens")
    .select("*")
    .eq("organization_id", organizationId);

  if (error) return { data: null, error: mapError(error) };
  return {
    data: (data ?? []).map((row): DevicePushToken => ({
      id: row.id,
      userId: row.user_id,
      organizationId: row.organization_id,
      storeId: row.store_id,
      platform: row.platform,
      token: row.token,
      appVersion: row.app_version,
    })),
    error: null,
  };
}

/**
 * user_id ของ membership แถวที่ครอบสาขาของอีเวนต์ (org-wide หรือผูกสาขาเดียวกัน)
 * และผ่านเกณฑ์ role ของประเภทแจ้งเตือน — user ที่มีหลาย membership คนละสาขา
 * จะได้รับตาม role ของแถวที่ครอบสาขานั้นเท่านั้น (รวมเป็นเซตเดียว)
 *
 * Precondition: rows ต้องกรอง membership ที่ยังไม่ join (joined_at เป็น null)
 * ออกแล้วที่ฝั่ง query — ฟังก์ชันนี้ไม่ตรวจ joined_at เอง
 */
export function filterPushEligibleUserIds(
  rows: readonly { user_id: string; store_id: string | null; role: Role }[],
  storeId: string,
  type: NotificationType,
  /** คนที่ลาออกจากสาขานี้แล้ว (เลยวันออกงาน) — ไม่ได้รับแจ้งเตือนของร้านอีก (เจ้าของไม่ถูกตัด) */
  resigned: ReadonlySet<string> = new Set(),
): Set<string> {
  return new Set(
    rows
      .filter(
        (m) =>
          (m.store_id === null || m.store_id === storeId) &&
          isPushRecipientRole(type, m.role) &&
          (m.role === "owner" || !resigned.has(m.user_id)),
      )
      .map((m) => m.user_id),
  );
}

/**
 * Push tokens ที่ควรได้รับอีเวนต์ของสาขาหนึ่ง: อุปกรณ์ของ user ที่ membership
 * ครอบสาขานั้น (org-wide เช่น owner/admin หรือผูกกับสาขาเดียวกัน) —
 * กันแจ้งเตือนข้ามสาขา (เครื่องพนักงานสาขา A ต้องไม่เด้งออเดอร์ของสาขา B)
 * และกรองตาม role ของประเภทแจ้งเตือน: อีเวนต์หน้าร้านถึงทุก role ส่วน
 * อีเวนต์เชิงธุรกิจ/HR (ยอดขาย สรุปยอด ลงเวลา สต็อก billing) เฉพาะผู้บริหารร้าน
 */
export async function listStorePushTokens(
  organizationId: string,
  storeId: string,
  type: NotificationType,
) {
  const supabase = await createSupabaseServiceClient();
  const [tokensRes, memsRes] = await Promise.all([
    supabase.from("device_push_tokens").select("*").eq("organization_id", organizationId),
    supabase
      .from("memberships")
      .select("user_id, store_id, role")
      .eq("organization_id", organizationId)
      .not("joined_at", "is", null),
  ]);
  if (tokensRes.error) return { data: null, error: mapError(tokensRes.error) };
  if (memsRes.error) return { data: null, error: mapError(memsRes.error) };

  // อ่านรายชื่อคนลาออกไม่ได้ = ส่งตามเดิม (ไม่ให้แจ้งเตือนออเดอร์หายทั้งร้าน)
  const resigned = await listResignedUserIds(storeId).catch(async (e) => {
    await logSystemEvent({
      level: "warn",
      source: "notifications.push",
      action: "listResignedUserIds",
      message: `อ่านรายชื่อพนักงานที่ลาออกไม่สำเร็จ — ส่งแจ้งเตือนโดยไม่ตัดใคร: ${e instanceof Error ? e.message : String(e)}`,
      organizationId,
      storeId,
    }).catch(() => undefined);
    return new Set<string>();
  });
  const allowedUserIds = filterPushEligibleUserIds(memsRes.data ?? [], storeId, type, resigned);
  return {
    data: (tokensRes.data ?? [])
      .filter((row) => allowedUserIds.has(row.user_id))
      .map((row): DevicePushToken => ({
        id: row.id,
        userId: row.user_id,
        organizationId: row.organization_id,
        storeId: row.store_id,
        platform: row.platform,
        token: row.token,
        appVersion: row.app_version,
      })),
    error: null,
  };
}

/** ลบ token ที่ FCM ตอบว่า unregistered (เครื่องถอนแอป/token หมุนใหม่) */
/** ผู้ใช้ออกจากระบบ: ลบ token ของเครื่องตัวเองเท่านั้น (ไม่ลบ token ของคนอื่นแม้รู้ค่า token) */
export async function deleteOwnDevicePushToken(token: string, userId: string) {
  const supabase = await createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("device_push_tokens")
    .delete()
    .eq("token", token)
    .eq("user_id", userId)
    .select("token");

  if (error) return { ok: false, deleted: 0, error: mapError(error) };
  return { ok: true, deleted: data?.length ?? 0, error: null };
}

export async function deleteDevicePushTokens(tokens: string[]) {
  if (tokens.length === 0) return { ok: true, error: null };
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase
    .from("device_push_tokens")
    .delete()
    .in("token", tokens);

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function listNotificationSettings(storeId: string, organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("notification_settings")
    .select("*")
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .order("notification_type")
    .order("channel");

  if (error) return { data: null, error: mapError(error) };
  return { data: (data ?? []).map(mapNotificationSetting), error: null };
}

export async function upsertNotificationSetting(
  storeId: string,
  organizationId: string,
  input: NotificationSettingInput,
) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("notification_settings").upsert(
    {
      organization_id: organizationId,
      store_id: storeId,
      notification_type: input.type as Database["public"]["Tables"]["notification_settings"]["Insert"]["notification_type"],
      channel: input.channel,
      enabled: input.enabled,
      destination: input.destination ?? "owner",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "store_id,notification_type,channel" },
  );

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function getTelegramNotificationTarget(
  organizationId: string,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient(options);
  const { data, error } = await supabase
    .from("notification_targets")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("channel", "telegram")
    .maybeSingle();

  if (error) return { data: null, error: mapError(error) };
  return { data: data ? mapTelegramNotificationTarget(data) : null, error: null };
}

export async function upsertTelegramNotificationTarget(
  organizationId: string,
  telegramChatId: string,
) {
  const normalizedChatId = normalizeTelegramChatId(telegramChatId);
  if (!normalizedChatId) {
    return {
      ok: false,
      error: {
        userMessage: "Telegram chat ID ไม่ถูกต้อง",
        code: "invalid_telegram_chat_id",
        detail: "Expected a numeric Telegram chat ID, for example -1001234567890.",
      },
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("notification_targets").upsert(
    {
      organization_id: organizationId,
      channel: "telegram",
      telegram_chat_id: normalizedChatId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "organization_id,channel" },
  );

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function getNotificationSetting(
  storeId: string,
  organizationId: string,
  type: NotificationType,
  channel: NotificationChannel,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient(options);
  const { data, error } = await supabase
    .from("notification_settings")
    .select("*")
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .eq("notification_type", type as Database["public"]["Tables"]["notification_settings"]["Row"]["notification_type"])
    .eq("channel", channel)
    .maybeSingle();

  if (error) return { data: null, error: mapError(error) };
  return { data: data ? mapNotificationSetting(data) : null, error: null };
}

// --- Custom message templates (per store / per type) ---

type NotificationTemplateRow = Database["public"]["Tables"]["notification_templates"]["Row"];

export interface NotificationTemplate {
  type: NotificationType;
  title: string | null;
  message: string | null;
}

function mapNotificationTemplate(row: NotificationTemplateRow): NotificationTemplate {
  return {
    type: row.notification_type,
    title: row.title,
    message: row.message,
  };
}

export async function listNotificationTemplates(storeId: string, organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("notification_templates")
    .select("*")
    .eq("store_id", storeId)
    .eq("organization_id", organizationId);

  if (error) return { data: null, error: mapError(error) };
  return { data: (data ?? []).map(mapNotificationTemplate), error: null };
}

export async function getNotificationTemplate(
  storeId: string,
  organizationId: string,
  type: NotificationType,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient(options);
  const { data, error } = await supabase
    .from("notification_templates")
    .select("*")
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .eq("notification_type", type as Database["public"]["Tables"]["notification_templates"]["Row"]["notification_type"])
    .maybeSingle();

  if (error) return { data: null, error: mapError(error) };
  return { data: data ? mapNotificationTemplate(data) : null, error: null };
}

export async function upsertNotificationTemplate(
  storeId: string,
  organizationId: string,
  input: { type: NotificationType; title: string | null; message: string | null },
) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("notification_templates").upsert(
    {
      organization_id: organizationId,
      store_id: storeId,
      notification_type: input.type as Database["public"]["Tables"]["notification_templates"]["Insert"]["notification_type"],
      title: input.title,
      message: input.message,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "store_id,notification_type" },
  );

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function deleteNotificationTemplate(
  storeId: string,
  organizationId: string,
  type: NotificationType,
) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("notification_templates")
    .delete()
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .eq("notification_type", type as Database["public"]["Tables"]["notification_templates"]["Row"]["notification_type"]);

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

// --- In-app notification log (ศูนย์แจ้งเตือน) ---

type NotificationRow = Database["public"]["Tables"]["notifications"]["Row"];

export interface AppNotification {
  id: string;
  type: string;
  title: string | null;
  message: string;
  metadata: Record<string, unknown>;
  status: "new" | "acknowledged";
  acknowledgedAt: string | null;
  createdAt: string;
}

function mapAppNotification(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    metadata: (row.metadata as Record<string, unknown> | null) ?? {},
    status: row.status,
    acknowledgedAt: row.acknowledged_at,
    createdAt: row.created_at,
  };
}

/** บันทึกอีเวนต์แจ้งเตือนลงศูนย์แจ้งเตือน (เรียกจาก dispatcher ด้วย service role) */
export async function insertNotificationLog(input: {
  organizationId: string;
  storeId: string | null;
  type: NotificationType;
  title: string | null;
  message: string;
  metadata?: Record<string, string | number | boolean | null> | null;
}) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.from("notifications").insert({
    organization_id: input.organizationId,
    store_id: input.storeId,
    type: input.type,
    title: input.title,
    message: input.message,
    metadata: (input.metadata ?? {}) as Json,
  });
  if (
    error?.code === "23505"
    && typeof input.metadata?.stockMovementId === "string"
  ) {
    return { ok: true, error: null };
  }
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function listNotifications(
  storeId: string,
  options: { status?: "new" | "acknowledged"; limit?: number } = {},
) {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("notifications")
    .select("*")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(Math.min(options.limit ?? 200, 500));
  if (options.status) query = query.eq("status", options.status);

  const { data, error } = await query;
  if (error) return { data: null, error: mapError(error) };
  return { data: (data ?? []).map(mapAppNotification), error: null };
}

export async function countNewNotifications(storeId: string) {
  const supabase = await createSupabaseServerClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId)
    .eq("status", "new");
  if (error) return { count: 0, error: mapError(error) };
  return { count: count ?? 0, error: null };
}

export async function acknowledgeNotification(id: string, storeId: string, userId: string) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("notifications")
    .update({
      status: "acknowledged",
      acknowledged_by: userId,
      acknowledged_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("store_id", storeId)
    .eq("status", "new");
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function acknowledgeAllNotifications(storeId: string, userId: string) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("notifications")
    .update({
      status: "acknowledged",
      acknowledged_by: userId,
      acknowledged_at: new Date().toISOString(),
    })
    .eq("store_id", storeId)
    .eq("status", "new");
  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

/** ชื่อร้านสำหรับใส่หัวข้อ notification (service role → ใช้ได้ทั้งใน request และ cron) */
export async function getStoreNameForNotification(storeId: string): Promise<string | null> {
  const supabase = await createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("stores")
    .select("name")
    .eq("id", storeId)
    .maybeSingle();
  if (error || !data) return null;
  return data.name ?? null;
}

export async function getLineAccountLink(
  organizationId: string,
  userId: string,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient(options);
  const { data, error } = await supabase
    .from("line_account_links")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error) return { data: null, error: mapError(error) };
  return { data: data ? mapLineAccountLink(data) : null, error: null };
}

export async function getLineOwnerAccountLinkByLineUserId(
  lineUserId: string,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient({ ...options, useServiceRole: true });
  const { data, error } = await supabase
    .from("line_account_links")
    .select("*")
    .eq("line_user_id", lineUserId)
    .eq("status", "active")
    .maybeSingle();

  if (error) return { data: null, error: mapError(error) };
  if (!data) return { data: null, error: null };

  const membershipResult = await supabase
    .from("memberships")
    .select("id")
    .eq("organization_id", data.organization_id)
    .eq("user_id", data.user_id)
    .eq("role", "owner")
    .not("joined_at", "is", null)
    .maybeSingle();

  if (membershipResult.error) return { data: null, error: mapError(membershipResult.error) };
  return { data: membershipResult.data ? mapLineAccountLink(data) : null, error: null };
}

export async function getLineGroupNotificationTarget(
  organizationId: string,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient(options);
  const { data, error } = await supabase
    .from("line_notification_targets")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .order("linked_at", { ascending: false })
    .limit(1);

  if (error) return { data: null, error: mapError(error) };
  return { data: data?.[0] ? mapLineNotificationTarget(data[0]) : null, error: null };
}

export async function getLineNotificationTarget(
  organizationId: string,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient(options);
  const groupTarget = await getLineGroupNotificationTarget(organizationId, options);
  if (groupTarget.error || groupTarget.data) return groupTarget;

  const ownersResult = await supabase
    .from("memberships")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("role", "owner")
    .not("joined_at", "is", null);

  if (ownersResult.error) return { data: null, error: mapError(ownersResult.error) };
  const ownerUserIds = (ownersResult.data ?? []).map((row) => row.user_id).filter(Boolean);
  if (ownerUserIds.length === 0) return { data: null, error: null };

  const { data, error } = await supabase
    .from("line_account_links")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .in("user_id", ownerUserIds)
    .order("linked_at", { ascending: true })
    .limit(1);

  if (error) return { data: null, error: mapError(error) };
  return { data: data?.[0] ? mapLineAccountLinkTarget(data[0]) : null, error: null };
}

export async function createLineAccountLinkSession(
  organizationId: string,
  userId: string,
  nonceHash: string,
  expiresAt: string,
) {
  const supabase = await createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("line_account_link_sessions")
    .insert({
      organization_id: organizationId,
      user_id: userId,
      nonce_hash: nonceHash,
      expires_at: expiresAt,
    })
    .select("*")
    .single();

  if (error) return { data: null, error: mapError(error) };
  return { data: mapLineAccountLinkSession(data), error: null };
}

export async function consumeLineAccountLinkSession(
  nonceHash: string,
  options: NotificationRepositoryOptions = {},
) {
  const supabase = await getNotificationClient({ ...options, useServiceRole: true });
  const { data, error } = await supabase
    .from("line_account_link_sessions")
    .update({ consumed_at: new Date().toISOString() })
    .eq("nonce_hash", nonceHash)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("*")
    .maybeSingle();

  if (error) return { data: null, error: mapError(error) };
  return { data: data ? mapLineAccountLinkSession(data) : null, error: null };
}

export async function upsertLineAccountLink(
  organizationId: string,
  userId: string,
  lineUserId: string,
) {
  const supabase = await createSupabaseServiceClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("line_account_links").upsert(
    {
      organization_id: organizationId,
      user_id: userId,
      line_user_id: lineUserId,
      status: "active",
      linked_at: now,
      unlinked_at: null,
      updated_at: now,
    },
    { onConflict: "organization_id,user_id" },
  );

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function upsertLineNotificationTarget(
  organizationId: string,
  linkedBy: string,
  targetType: "group" | "room",
  targetId: string,
) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase.rpc("upsert_line_notification_target", {
    p_organization_id: organizationId,
    p_linked_by: linkedBy,
    p_target_type: targetType,
    p_target_id: targetId,
  });

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function unlinkLineAccount(organizationId: string, userId: string) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase
    .from("line_account_links")
    .update({
      status: "unlinked",
      unlinked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", organizationId)
    .eq("user_id", userId);

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}

export async function unlinkLineNotificationTarget(organizationId: string) {
  const supabase = await createSupabaseServiceClient();
  const { error } = await supabase
    .from("line_notification_targets")
    .update({
      status: "unlinked",
      unlinked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", organizationId)
    .eq("status", "active");

  if (error) return { ok: false, error: mapError(error) };
  return { ok: true, error: null };
}
