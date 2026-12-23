import { cache } from "react";
import { redirect } from "next/navigation";
import { logSystemEvent } from "@/modules/system/event-log";
import type { Role, PermissionKey, ResolvedPermissions } from "@/modules/tenants/types";
import {
  getCurrentUser,
  getUserStores,
  pickMembershipForStore,
  resolveCurrentStore,
} from "@/modules/auth/session";
import { resolvePermissions } from "@/modules/auth/permission-resolver";
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE, explainFeatureLock, type FeatureKey } from "@/modules/billing/types";
import { isOrganizationSuspended } from "@/modules/system/repository";
import { hasBillingAccess } from "@/modules/billing/pricing";
import { headers } from "next/headers";
import { isMissingTable } from "@/modules/hr/working-days-repository";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { ATTENDANCE_REQUIRED_HREF, isDocumentRequest, recentShiftSince } from "@/modules/attendance/clock-in-gate";
import { startsAtAttendance } from "@/modules/auth/attendance-landing";

const ROLE_RANK: Record<Role, number> = {
  super_admin: 6,
  owner: 5,
  admin: 4,
  manager: 3,
  cashier: 2,
  staff: 1,
};

const DEFAULT_WORKING_DAYS = [0, 1, 2, 3, 4, 5, 6];

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

export async function getResolvedCurrentPermissions(): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  ctx: NonNullable<Awaited<ReturnType<typeof resolveCurrentStore>>>;
  resolved: ResolvedPermissions;
}> {
  const permissions = await getOptionalResolvedCurrentPermissions();
  if (!permissions) redirect("/login");
  return permissions;
}

// cache(): memoized per request — POS/server actions call requirePermission,
// requireFeature, and store-context helpers back-to-back; resolving auth,
// memberships, overrides, and billing once per request is enough.
export const getOptionalResolvedCurrentPermissions = cache(async (): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  ctx: NonNullable<Awaited<ReturnType<typeof resolveCurrentStore>>>;
  resolved: ResolvedPermissions;
} | null> => {
  const user = await getCurrentUser();
  if (!user) return null;

  const { organizations, stores, memberships, resignedMemberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships, user.id);

  if (!ctx) {
    // ลาออกจากทุกร้านที่เคยอยู่แล้ว (ไม่มีร้านอื่นเหลือ) → หน้าแจ้งว่าไม่มีสิทธิ์ใช้งาน (API ได้ 403 ตามเดิม)
    // x-pathname ตั้งโดย middleware ทุกคำขอ — ไม่มี (เช่นเรียกนอก request) จะถือเป็นหน้าเว็บและ redirect
    if (stores.length === 0 && resignedMemberships.length > 0) {
      const path = (await headers()).get("x-pathname") ?? "";
      await logSystemEvent({
        level: "info",
        source: "auth.account-inactive",
        action: "blockResigned",
        message: "พนักงานที่เลยวันออกงานแล้วพยายามเข้าใช้งาน — ถูกพาไปหน้าไม่มีสิทธิ์",
        organizationId: resignedMemberships[0].organization_id,
        storeId: resignedMemberships[0].store_id,
        actorUserId: user.id,
        context: { path, resignedMemberships: resignedMemberships.length },
      }).catch(() => undefined);
      if (!path.startsWith("/api/")) redirect("/account-inactive");
    }
    throw new AuthorizationError("No store access");
  }

  const membership = pickMembershipForStore(memberships, {
    userId: user.id,
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
  });
  if (!membership) throw new AuthorizationError("No membership found");

  const supabase = await createSupabaseServerClient();
  const { data: rawOverrides, error: overridesError } = await supabase
    .from("membership_permission_overrides")
    .select("permission_key, granted")
    .eq("membership_id", membership.id);
  if (overridesError) {
    throw new AuthorizationError("Unable to resolve permissions");
  }

  const overrides = (rawOverrides ?? []).map((o) => ({
    permissionKey: o.permission_key as PermissionKey,
    granted: o.granted,
  }));

  // Platform-suspended tenants block all members except super_admin.
  if (ctx.role !== "super_admin" && (await isOrganizationSuspended(ctx.organizationId))) {
    redirect("/suspended");
  }

  // Subscription-expiry gate (PromptPay pay-to-use model): a current paid plan is
  // required to use the app. Billing/onboarding pages are exempt to allow renewal;
  // super_admin is exempt as a platform operator.
  if (ctx.role !== "super_admin") {
    const path = (await headers()).get("x-pathname") ?? "";
    const exempt =
      path.startsWith("/settings/billing") ||
      path.startsWith("/onboarding") ||
      path.startsWith("/api/");
    if (!exempt) {
      const state = await getOrganizationBillingState(ctx.organizationId);
      const active = !!state && hasBillingAccess(state);
      if (!active) redirect("/settings/billing?expired=1");
    }
  }

  return {
    user,
    ctx,
    resolved: resolvePermissions(ctx.role, overrides, ctx.organizationId, ctx.storeId),
  };
});

/**
 * Ensures the calling user holds at least `minimumRole` in their current store.
 * Redirects to /login if unauthenticated; throws AuthorizationError if role is insufficient.
 * Call at the top of route handlers and server actions that require a minimum role.
 */
export async function requireRole(minimumRole: Role): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships, user.id);

  if (!ctx) throw new AuthorizationError("No store access");

  if (ROLE_RANK[ctx.role] < ROLE_RANK[minimumRole]) {
    throw new AuthorizationError(`Requires role: ${minimumRole}`);
  }
}

/**
 * Ensures the calling user has the given permission key in their current store.
 * Applies role defaults + per-user overrides from membership_permission_overrides.
 * Redirects to /login if unauthenticated; throws AuthorizationError if permission is missing.
 * Call at the top of sensitive server actions (refund, delete bill, settings update, etc.).
 */
export async function requirePermission(key: PermissionKey): Promise<void> {
  const { resolved } = await getResolvedCurrentPermissions();

  if (!resolved.can(key)) {
    throw new AuthorizationError(`Missing permission: ${key}`);
  }
}

/**
 * Returns true if the current user holds a super_admin membership in any organization.
 * Platform-level access is intentionally decoupled from the per-store context used by
 * the rest of the app, because a platform operator may have no store membership.
 */
export async function isSystemAdmin(): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("role")
    .eq("user_id", user.id)
    .eq("role", "super_admin")
    .not("joined_at", "is", null)
    .limit(1);
  if (error) return false;
  return (data?.length ?? 0) > 0;
}

function weekdayOfStoreDate(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** คำขอนี้เป็น server action (ไม่ใช่การเปิดหน้า) — ใช้ตัดสินลำดับหน้าจอเท่านั้น ห้ามใช้เป็นด่านสิทธิ์ */
export async function isServerActionRequest(): Promise<boolean> {
  return (await headers()).has("next-action");
}

export async function shouldStartAtAttendance({
  user,
  ctx,
  resolved,
}: {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  ctx: NonNullable<Awaited<ReturnType<typeof resolveCurrentStore>>>;
  resolved: ResolvedPermissions;
}): Promise<boolean> {
  if (ROLE_RANK[ctx.role] >= ROLE_RANK.admin) return false;
  if (!resolved.can("attendance.clock")) return false;

  const now = new Date();
  const today = getStoreLocalDate(ctx.storeTimezone, now);
  const supabase = await createSupabaseServerClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตารางวันทำงานใหม่ยังไม่อยู่ใน database.types
  const untyped = supabase as any;
  const [holidayResult, recordResult, profileResult, historyResult, overrideResult] = await Promise.all([
    supabase
      .from("store_holidays")
      .select("id")
      .eq("store_id", ctx.storeId)
      .eq("date", today)
      .limit(1),
    // Org-wide (no store filter): clocking in at one branch counts everywhere,
    // otherwise a device that resolves a different default store (mobile vs PC)
    // forces a second clock-in. Records themselves stay per store for payroll.
    // กะดึกที่ยังไม่กดออกงานนับว่าทำงานอยู่ แม้ข้ามเที่ยงคืนไปแล้ว — ไม่งั้นโดนพาไปลงเวลาใหม่กลางกะ
    supabase
      .from("attendance_records")
      .select("id")
      .eq("user_id", user.id)
      .eq("organization_id", ctx.organizationId)
      .or(`date.eq.${today},and(status.eq.active,clock_out_at.is.null,clock_in_at.gte."${recentShiftSince(now)}")`)
      .limit(1),
    supabase
      .from("employee_profiles")
      .select("working_days")
      .eq("user_id", user.id)
      .eq("organization_id", ctx.organizationId)
      .eq("store_id", ctx.storeId)
      .maybeSingle(),
    // ตารางที่มีผลวันนี้ (ตั้งวันมีผลล่วงหน้าไว้ = วันนี้ยังใช้ชุดเดิม) + การสลับวันหยุดของวันนี้
    untyped
      .from("employee_working_day_history")
      .select("working_days")
      .eq("user_id", user.id)
      .eq("store_id", ctx.storeId)
      .lte("effective_from", today)
      .order("effective_from", { ascending: false })
      .limit(1),
    untyped
      .from("employee_day_overrides")
      .select("kind")
      .eq("user_id", user.id)
      .eq("store_id", ctx.storeId)
      .eq("date", today)
      .limit(1),
  ]);

  if (holidayResult.error || recordResult.error || profileResult.error) return false;
  if ((holidayResult.data?.length ?? 0) > 0) return false;
  if ((recordResult.data?.length ?? 0) > 0) return false;

  // ตารางยังไม่ถูกสร้าง (ยังไม่ migrate) = ใช้ค่าในโปรไฟล์แบบเดิม · error อื่น = ไม่พาไปหน้าลงเวลา (ปลอดภัยกว่าเดาผิด)
  if ((overrideResult.error && !isMissingTable(overrideResult.error)) || (historyResult.error && !isMissingTable(historyResult.error))) {
    return false;
  }
  const override: string | undefined = overrideResult.error ? undefined : overrideResult.data?.[0]?.kind;
  if (override === "work") return true;
  if (override === "off") return false;
  const historyDays: unknown = historyResult.error ? undefined : historyResult.data?.[0]?.working_days;
  const ownDays = Array.isArray(historyDays) ? (historyDays as number[]) : profileResult.data?.working_days;
  const workingDays = Array.isArray(ownDays) && ownDays.length > 0 ? ownDays : DEFAULT_WORKING_DAYS;

  return workingDays.includes(weekdayOfStoreDate(today));
}

/**
 * ด่านลงเวลาของหน้าขาย (/pos อยู่นอก layout หลังร้าน): เปิดหน้าเต็มแล้วยังไม่ลงเวลา = พาไปหน้าลงเวลาทันที
 * เข้าแบบไม่โหลดหน้าเต็ม คืนค่าให้ ClockInGate พาไปตอนเข้ามา · server action ระหว่างขายไม่ตรวจ (ห้ามเด้งกลางบิล)
 */
export async function requireClockInForSales(
  current: Parameters<typeof shouldStartAtAttendance>[0],
): Promise<boolean> {
  if (await isServerActionRequest()) return false;
  const required = await shouldStartAtAttendance(current);
  if (required && isDocumentRequest((await headers()).get("accept"))) redirect(ATTENDANCE_REQUIRED_HREF);
  return required;
}

/**
 * Where to send a freshly-authenticated user: super_admin operates the platform
 * console (no store dashboard); everyone else goes to the store dashboard.
 */
export async function landingPathForCurrentUser(): Promise<string> {
  if (await isSystemAdmin()) return "/system";
  const permissions = await getOptionalResolvedCurrentPermissions();
  if (!permissions) return "/login";
  // พนักงานหน้างาน (ต่ำกว่า admin + มีสิทธิ์ลงเวลา): หน้าแรก = ลงเวลาเสมอ เปิดแอป/ล็อกอิน
  // มาเข้า-ออกงานได้ทันที (ไม่ล็อกไว้ — ไปหน้าอื่นเองได้หลังเข้างาน)
  if (startsAtAttendance(permissions.ctx.role, permissions.resolved.can("attendance.clock"))) {
    return "/attendance";
  }
  return "/dashboard";
}

export type EntryFormFactor = "mobile" | "tablet" | "desktop";

/**
 * เลือกเส้นทางจาก map ที่ server คำนวณตามสิทธิ์แล้ว — client ห้ามส่ง path ขึ้นไปเอง
 * (server คืน allowlisted targets ตาม permission ก่อน แล้ว client เลือกด้วย form factor)
 */
export function selectLandingPath(
  paths: Readonly<Record<EntryFormFactor, string>>,
  form: EntryFormFactor,
): string {
  return paths[form];
}

/**
 * Device-aware entry (F0 · Task 4): map ของหน้าแรกต่ออุปกรณ์ คำนวณฝั่ง server
 * จากสิทธิ์เดิมทั้งหมด — ห้ามเดา viewport บน server และห้ามรับ redirect URL จาก client
 *
 * - super_admin → /system ทุกอุปกรณ์ (platform console ไม่มี store dashboard)
 * - พนักงานลงเวลา (ต่ำกว่า admin + attendance.clock) → /attendance ทุกอุปกรณ์ (พฤติกรรมเดิม)
 * - ผู้ใช้ที่มี pos.use → มือถือ/แท็บเล็ตเข้า /pos ก่อน, เดสก์ท็อปคง /dashboard
 * - นอกเหนือจากนี้ → landing path เดิมทุกอุปกรณ์ (รวม /login เมื่อไม่มี session)
 */
export async function landingPathsForCurrentUser(): Promise<
  Readonly<Record<EntryFormFactor, string>>
> {
  const fallback = await landingPathForCurrentUser();
  if (fallback === "/system" || fallback === "/login") {
    return { mobile: fallback, tablet: fallback, desktop: fallback };
  }
  const permissions = await getOptionalResolvedCurrentPermissions();
  if (!permissions) {
    return { mobile: "/login", tablet: "/login", desktop: "/login" };
  }
  if (startsAtAttendance(permissions.ctx.role, permissions.resolved.can("attendance.clock"))) {
    return { mobile: "/attendance", tablet: "/attendance", desktop: "/attendance" };
  }
  if (permissions.resolved.can("pos.use")) {
    return { mobile: "/pos", tablet: "/pos", desktop: "/dashboard" };
  }
  return { mobile: fallback, tablet: fallback, desktop: fallback };
}

/**
 * Guards platform console routes (/system). Redirects to /login if unauthenticated,
 * throws AuthorizationError if the user is not a super_admin.
 */
export async function requireSystemAccess(): Promise<
  NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>
> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isSystemAdmin())) {
    throw new AuthorizationError("Requires platform administrator access");
  }
  return user;
}

export async function requireFeature(feature: FeatureKey): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships, user.id);
  if (!ctx) throw new AuthorizationError("No store access");

  const state =
    (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;

  if (!canUseFeature(state, feature)) {
    throw new AuthorizationError(
      explainFeatureLock(state, feature) ?? `Feature unavailable: ${feature}`,
    );
  }
}
