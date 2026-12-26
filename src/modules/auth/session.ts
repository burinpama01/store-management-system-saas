import { resignedMembershipIds } from "@/modules/hr/employment-status";
import { getNativeRequestContext } from '@/modules/native-pos/request-context';
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { normalizeDayStartHour } from "@/shared/utils/datetime";
import { DEFAULT_THEME } from "@/modules/theme/presets";
import { cookies, headers } from "next/headers";
import { requestMemo } from "@/modules/auth/request-memo";
import { readVerifiedUser, VERIFIED_USER_HEADER, type VerifiedUser } from "@/modules/auth/verified-user-header";
import type { Database } from "@/server/integrations/supabase/database.types";

type Tables = Database["public"]["Tables"];

/** ช่องของร้านที่โค้ดใช้จริง — ไม่ดึง token เครื่องพิมพ์/ปุ่ม QR ฯลฯ มาทุกคำขอ (ใช้ช่องใหม่ต้องเพิ่มที่นี่) */
export const ACCESS_STORE_COLUMNS = [
  "id",
  "organization_id",
  "name",
  "timezone",
  "logo_url",
  "created_at",
  "report_day_start_hour",
  "theme_preset_id",
  "theme_primary_color",
  "theme_primary_strong_color",
  "theme_primary_soft_color",
  "theme_accent_color",
  "setup_profile",
  "buffet_enabled",
  "qr_ordering_enabled",
  "music_request_enabled",
  "music_license_status",
  "notification_voice_enabled",
  "operations_enabled",
  "inventory_enabled",
  "expense_bills_enabled",
] as const;

type MembershipRow = Tables["memberships"]["Row"];
export type AccessMembership = Pick<MembershipRow, "id" | "organization_id" | "store_id" | "user_id" | "role" | "joined_at">;
export type AccessOrganization = Pick<Tables["organizations"]["Row"], "id" | "name" | "created_at" | "suspended_at">;
type StoreColumn = (typeof ACCESS_STORE_COLUMNS)[number];
type TypedStoreColumn = Extract<StoreColumn, keyof Tables["stores"]["Row"]>;
/** สวิตช์รุ่นใหม่บางตัวยังไม่อยู่ใน database.types จึงประกาศเป็น boolean เอง */
export type AccessStore = Pick<Tables["stores"]["Row"], TypedStoreColumn> &
  Partial<Record<Exclude<StoreColumn, TypedStoreColumn>, boolean>>;
export type PermissionOverrideRow = { permission_key: string; granted: boolean };
type StoreRow = AccessStore;
type OrganizationRow = AccessOrganization;

export interface StoreContext {
  userId: string;
  organizationId: string;
  storeId: string;
  storeName: string;
  storeTimezone: string;
  /** ชั่วโมงเริ่มวันใหม่ของรายงาน (0 = เที่ยงคืน) — ใช้กับยอดขายเท่านั้น ไม่ใช้กับวันลงเวลา/เงินเดือน */
  reportDayStartHour: number;
  themePresetId: string;
  themePrimaryColor: string;
  themePrimaryStrongColor: string;
  themePrimarySoftColor: string;
  themeAccentColor: string;
  orgName: string;
  role: MembershipRow["role"];
}

export function pickMembershipForStore(
  memberships: AccessMembership[],
  input: { userId: string; organizationId: string; storeId: string },
): AccessMembership | null {
  const ownMemberships = memberships.filter(
    (m) => m.user_id === input.userId && m.organization_id === input.organizationId,
  );
  return (
    ownMemberships.find((m) => m.store_id === input.storeId) ??
    ownMemberships.find((m) => m.store_id === null) ??
    null
  );
}

export function filterAccessibleStores(
  stores: StoreRow[],
  memberships: AccessMembership[],
  userId: string | null,
): StoreRow[] {
  if (!userId || memberships.length === 0) return [];

  const ownMemberships = memberships.filter((m) => m.user_id === userId);
  const orgWideOrganizationIds = new Set(
    ownMemberships.filter((m) => m.store_id === null).map((m) => m.organization_id),
  );
  const storeSpecificIds = new Set(
    ownMemberships.flatMap((m) => (m.store_id ? [m.store_id] : [])),
  );

  return stores.filter(
    (store) =>
      orgWideOrganizationIds.has(store.organization_id) || storeSpecificIds.has(store.id),
  );
}

/** ตัวตนที่ยืนยันแล้ว — โค้ดฝั่งร้านใช้แค่ id กับ email */
export type CurrentUser = VerifiedUser;

/**
 * ผู้ใช้ปัจจุบัน — middleware ถาม Supabase Auth ไปแล้วในคำขอเดียวกันนี้ จึงใช้ผลที่เซ็นกำกับมา
 * ไม่มีหรือตรวจไม่ผ่าน = ถาม Supabase Auth เอง (getUser) เหมือนเดิม
 */
export const getCurrentUser = requestMemo<CurrentUser | null>(
  "current-user",
  async () => {
    const native = getNativeRequestContext();
    if (native) return native.user;
    const supabase = await createSupabaseServerClient();
    const passed = (await headers()).get(VERIFIED_USER_HEADER);
    if (passed) {
      const { data } = await supabase.auth.getSession();
      const verified = readVerifiedUser(passed, data.session?.access_token, process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (verified) return verified;
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user ?? null;
  },
  (user) => user !== null,
);

type EmploymentRow = { store_id: string; employment_end_date: string | null };
type AccessQueryRow = AccessMembership & {
  membership_permission_overrides: PermissionOverrideRow[] | null;
  organizations: (AccessOrganization & { stores: StoreRow[] | null; employee_profiles: EmploymentRow[] | null }) | null;
};

// เดิม 4 คำขอ (memberships, organizations, stores, employee_profiles) + อีก 2 ใน guards → รวมเป็นคำขอเดียว
// RLS ของทุกตารางยังทำงานเหมือนเดิม (อ่านด้วยสิทธิ์ของผู้ใช้เอง)
export const ACCESS_SELECT = [
  "id, organization_id, store_id, user_id, role, joined_at",
  "membership_permission_overrides(permission_key, granted)",
  `organizations(id, name, created_at, suspended_at, stores(${ACCESS_STORE_COLUMNS.join(", ")}), employee_profiles(store_id, employment_end_date))`,
].join(", ");

const byCreatedAt = (x: { created_at: string }, y: { created_at: string }) => x.created_at.localeCompare(y.created_at);

export interface UserStores {
  userId: string | null;
  organizations: AccessOrganization[];
  stores: StoreRow[];
  memberships: AccessMembership[];
  /** สมาชิกภาพที่ถูกตัดเพราะลาออกแล้ว (เลยวันออกงาน) — ไม่อยู่ใน memberships/stores ด้านบน */
  resignedMemberships: AccessMembership[];
  /** สิทธิ์ที่ตั้งเพิ่ม/ลดรายคน แยกตาม membership id */
  permissionOverrides: ReadonlyMap<string, PermissionOverrideRow[]>;
}

export const getUserStores = requestMemo<UserStores>(
  "user-stores",
  async () => {
    const user = await getCurrentUser();
    const empty: UserStores = {
      userId: user?.id ?? null,
      memberships: [],
      organizations: [],
      stores: [],
      resignedMemberships: [],
      permissionOverrides: new Map(),
    };
    if (!user) return empty;

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("memberships")
      .select(ACCESS_SELECT)
      .eq("user_id", user.id)
      .not("joined_at", "is", null)
      .eq("organizations.stores.is_active", true)
      // โปรไฟล์พนักงานของตัวเองเท่านั้น — ใช้ตัดสิทธิ์คนที่เลยวันออกงานแล้ว
      .eq("organizations.employee_profiles.user_id", user.id);
    // อ่านไม่ได้ = ไม่มีสิทธิ์ (ปิดไว้ก่อน) — ไม่มีทางได้สิทธิ์เกินจากข้อมูลที่ขาดบางส่วน
    if (error) return empty;

    const rows = (data ?? []) as unknown as AccessQueryRow[];
    const organizations = new Map<string, AccessOrganization>();
    const storesById = new Map<string, StoreRow>();
    const profiles = new Map<string, EmploymentRow>();
    const permissionOverrides = new Map<string, PermissionOverrideRow[]>();
    const allMemberships = rows.map((row): AccessMembership => {
      const org = row.organizations;
      if (org) {
        organizations.set(org.id, { id: org.id, name: org.name, created_at: org.created_at, suspended_at: org.suspended_at });
        for (const store of org.stores ?? []) storesById.set(store.id, store);
        for (const profile of org.employee_profiles ?? []) profiles.set(profile.store_id, profile);
      }
      if (row.membership_permission_overrides) permissionOverrides.set(row.id, row.membership_permission_overrides);
      return {
        id: row.id,
        organization_id: row.organization_id,
        store_id: row.store_id,
        user_id: row.user_id,
        role: row.role,
        joined_at: row.joined_at,
      };
    });

    // Deterministic order matters: resolveCurrentStore falls back to stores[0]
    // when no store cookie is set, and attendance/clock state is per store — an
    // unordered query can make each device resolve a different default store.
    const allStores = [...storesById.values()].sort(byCreatedAt);
    const resignedIds = resignedMembershipIds(allMemberships, [...profiles.values()], allStores, new Date());
    const memberships = allMemberships.filter((m) => !resignedIds.has(m.id));

    return {
      userId: user.id,
      memberships,
      organizations: [...organizations.values()].sort(byCreatedAt),
      stores: filterAccessibleStores(allStores, memberships, user.id),
      resignedMemberships: allMemberships.filter((m) => resignedIds.has(m.id)),
      permissionOverrides,
    };
  },
  (access) => access.memberships.length > 0,
);

export async function resolveCurrentStore(
  stores: StoreRow[],
  organizations: OrganizationRow[],
  memberships: AccessMembership[],
  userId?: string | null,
): Promise<StoreContext | null> {
  if (stores.length === 0) return null;

  const native = getNativeRequestContext();
  const selectedStoreId = native ? native.storeId : (await cookies()).get("selected_store_id")?.value;

  const store =
    (selectedStoreId ? stores.find((s) => s.id === selectedStoreId) : null) ?? (native ? null : stores[0]);
  if (!store) return null;
  const org = organizations.find((o) => o.id === store.organization_id);
  if (!org) return null;

  const membership = pickMembershipForStore(memberships, {
    userId: userId ?? memberships[0]?.user_id ?? "",
    organizationId: org.id,
    storeId: store.id,
  });

  // Fail closed: no membership = no access
  if (!membership) return null;

  return {
    userId: membership.user_id,
    organizationId: org.id,
    storeId: store.id,
    storeName: store.name,
    storeTimezone: store.timezone,
    reportDayStartHour: normalizeDayStartHour(store.report_day_start_hour),
    themePresetId: store.theme_preset_id ?? DEFAULT_THEME.presetId,
    themePrimaryColor: store.theme_primary_color ?? DEFAULT_THEME.primaryColor,
    themePrimaryStrongColor: store.theme_primary_strong_color ?? DEFAULT_THEME.primaryStrongColor,
    themePrimarySoftColor: store.theme_primary_soft_color ?? DEFAULT_THEME.primarySoftColor,
    themeAccentColor: store.theme_accent_color ?? DEFAULT_THEME.accentColor,
    orgName: org.name,
    role: membership.role,
  };
}
