import { cache } from "react";
import { resignedMembershipIds } from "@/modules/hr/employment-status";
import { getNativeRequestContext } from '@/modules/native-pos/request-context';
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { normalizeDayStartHour } from "@/shared/utils/datetime";
import { DEFAULT_THEME } from "@/modules/theme/presets";
import { cookies } from "next/headers";
import type { Database } from "@/server/integrations/supabase/database.types";

type MembershipRow = Database["public"]["Tables"]["memberships"]["Row"];
type OrganizationRow = Database["public"]["Tables"]["organizations"]["Row"];
type StoreRow = Database["public"]["Tables"]["stores"]["Row"];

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
  memberships: MembershipRow[],
  input: { userId: string; organizationId: string; storeId: string },
): MembershipRow | null {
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
  memberships: MembershipRow[],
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

// cache(): memoized per request — auth.getUser() is a network call to Supabase Auth,
// and guards/actions resolve the same user several times within one request.
export const getCurrentUser = cache(async () => {
  const native = getNativeRequestContext();
  if (native) return native.user;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ?? null;
});

export const getUserStores = cache(async (): Promise<{
  userId: string | null;
  organizations: OrganizationRow[];
  stores: StoreRow[];
  memberships: MembershipRow[];
  /** สมาชิกภาพที่ถูกตัดเพราะลาออกแล้ว (เลยวันออกงาน) — ไม่อยู่ใน memberships/stores ด้านบน */
  resignedMemberships: MembershipRow[];
}> => {
  const supabase = await createSupabaseServerClient();
  const user = await getCurrentUser();

  const membershipsResult = user
    ? await supabase.from("memberships").select("*").eq("user_id", user.id).not("joined_at", "is", null)
    : { data: [] as MembershipRow[] };

  const allMemberships = membershipsResult.data ?? [];
  const organizationIds = Array.from(new Set(allMemberships.map((m) => m.organization_id)));

  if (organizationIds.length === 0) {
    return {
      userId: user?.id ?? null,
      memberships: allMemberships,
      organizations: [],
      stores: [],
      resignedMemberships: [],
    };
  }

  // Deterministic order matters: resolveCurrentStore falls back to stores[0]
  // when no store cookie is set, and attendance/clock state is per store — an
  // unordered query can make each device resolve a different default store.
  const [organizationsResult, storesResult, profilesResult] = await Promise.all([
    supabase.from("organizations").select("*").in("id", organizationIds).order("created_at", { ascending: true }),
    supabase
      .from("stores")
      .select("*")
      .eq("is_active", true)
      .in("organization_id", organizationIds)
      .order("created_at", { ascending: true }),
    // โปรไฟล์พนักงานของตัวเอง (RLS อ่านแถวตัวเองได้) — ใช้ตัดสิทธิ์คนที่เลยวันออกงานแล้ว
    user
      ? supabase.from("employee_profiles").select("store_id, employment_end_date").eq("user_id", user.id)
      : Promise.resolve({ data: [] as { store_id: string; employment_end_date: string | null }[], error: null }),
  ]);
  const allStores = (storesResult.data ?? []) as StoreRow[];
  // อ่านโปรไฟล์ไม่ได้ = ไม่ตัดใคร (ไม่ล็อกทั้งร้านออกเพราะ query ล้ม)
  const resignedIds = profilesResult.error
    ? new Set<string>()
    : resignedMembershipIds(
        allMemberships,
        (profilesResult.data ?? []) as { store_id: string; employment_end_date: string | null }[],
        allStores,
        new Date(),
      );
  const memberships = allMemberships.filter((m) => !resignedIds.has(m.id));
  const resignedMemberships = allMemberships.filter((m) => resignedIds.has(m.id));
  const stores = filterAccessibleStores(allStores, memberships, user?.id ?? null);

  return {
    userId: user?.id ?? null,
    memberships,
    organizations: organizationsResult.data ?? [],
    stores,
    resignedMemberships,
  };
});

export async function resolveCurrentStore(
  stores: StoreRow[],
  organizations: OrganizationRow[],
  memberships: MembershipRow[],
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
