import "server-only";
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { readBillingStateStrict } from "@/modules/billing/billing-service";
import { canUseMemberPrivileges } from "@/modules/members/access";
import { floorPlanStoreIdSchema, validateFloorPlan } from "@/modules/floor-plan/validation";
import type { FloorObject, FloorPlan } from "@/modules/floor-plan/types";
import { parseWebsiteDocument, validateSlug } from "./schema";
import type { PublicFloorPlanSnapshot, PublicTableStatus } from "./public-floor-plan-types";

type TableRow = {
  id: string; store_id: string; organization_id: string; is_active: boolean;
  number: string; seats: number | null; status: PublicTableStatus;
  session_started_at: string | null; session_expires_at: string | null;
};

const statuses = new Set<PublicTableStatus>(["available", "occupied", "reserved", "cleaning"]);
class PublicFloorPlanUnavailable extends Error {
  constructor() { super("public_floor_plan_unavailable"); }
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** Build new objects field-by-field; never spread private DB rows, labels or layout IDs. */
export function projectPublicFloorPlan(
  plan: FloorPlan, rows: readonly TableRow[], storeId: string, organizationId: string, now = Date.now(),
): PublicFloorPlanSnapshot | null {
  const validated = validateFloorPlan(plan);
  if (!validated.ok) throw new PublicFloorPlanUnavailable();
  const active = new Map(rows.filter(row => row.store_id === storeId && row.organization_id === organizationId && row.is_active === true)
    .map(row => [row.id, row]));
  const tables: PublicFloorPlanSnapshot["tables"] = [];
  let objectSequence = 0;
  const zones = validated.plan.zones.map((zone, zoneIndex) => {
    const objects: FloorObject[] = [];
    for (const object of zone.objects) {
      let publicTableId: string | undefined;
      if (object.kind === "table") {
        const row = object.tableId && active.get(object.tableId);
        if (!row) continue; // removed/inactive/orphaned/cross-tenant placement
        if (typeof row.number !== "string" || !statuses.has(row.status) ||
            (row.seats !== null && (!Number.isSafeInteger(row.seats) || row.seats < 0)) ||
            (row.session_started_at !== null && !validDate(row.session_started_at)) ||
            (row.session_expires_at !== null && !validDate(row.session_expires_at))) {
          throw new PublicFloorPlanUnavailable();
        }
        publicTableId = `table-${tables.length + 1}`;
        // Match POS: active round takes precedence over the configured table status.
        const occupied = row.session_started_at !== null &&
          (row.session_expires_at === null || Date.parse(row.session_expires_at) > now);
        tables.push({ id: publicTableId, number: row.number, seats: row.seats, status: occupied ? "occupied" : row.status });
      }
      objects.push({
        id: `object-${++objectSequence}`,
        kind: object.kind,
        x: object.x, y: object.y, width: object.width, height: object.height, rotation: object.rotation,
        ...(object.shape === undefined ? {} : { shape: object.shape }),
        ...(publicTableId === undefined ? {} : { tableId: publicTableId }),
        // Arbitrary decor labels and table labels may contain staff/customer information.
      });
    }
    return { id: `zone-${zoneIndex + 1}`, name: zone.name, width: zone.width, height: zone.height, objects };
  });
  return tables.length ? { plan: { zones }, tables } : null;
}

/** Public, fail-closed read: scope by the website slug, not a store ID supplied by the caller. */
export async function getPublicFloorPlan(slug: string): Promise<PublicFloorPlanSnapshot | null> {
  if (validateSlug(slug) !== null) return null;
  const db = await createSupabaseServiceClient();
  // store_websites is not yet in generated database.types. Restrict its selected fields.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const websiteDb = db as any;
  const site = await websiteDb.from("store_websites")
    .select("store_id, organization_id, slug, is_enabled, published_document, published_at")
    .eq("slug", slug).eq("is_enabled", true).maybeSingle();
  if (site.error) throw new PublicFloorPlanUnavailable();
  const row = site.data;
  if (!row || row.slug !== slug || row.is_enabled !== true || !validDate(row.published_at) ||
      !floorPlanStoreIdSchema.safeParse(row.store_id).success || !floorPlanStoreIdSchema.safeParse(row.organization_id).success) return null;
  const document = parseWebsiteDocument(row.published_document);
  if (document.error !== null) return null;
  if (!document.data.blocks.some(block => block.type === "table_status" && block.hidden !== true)) return null;

  const storeId: string = row.store_id;
  const organizationId: string = row.organization_id;
  const store = await db.from("stores").select("id, organization_id, is_active")
    .eq("id", storeId).eq("organization_id", organizationId).eq("is_active", true).maybeSingle();
  if (store.error) throw new PublicFloorPlanUnavailable();
  if (!store.data || store.data.id !== storeId || store.data.organization_id !== organizationId || store.data.is_active !== true) return null;
  const org = await db.from("organizations").select("id, suspended_at").eq("id", organizationId).maybeSingle();
  if (org.error) throw new PublicFloorPlanUnavailable();
  if (!org.data || org.data.id !== organizationId || org.data.suspended_at !== null) return null;
  const billing = await readBillingStateStrict(organizationId);
  if (!billing) throw new PublicFloorPlanUnavailable();
  if (billing.plan !== "enterprise" || !["active", "trialing"].includes(billing.status) || !canUseMemberPrivileges(billing)) return null;

  const published = await db.from("store_floor_plan_published")
    .select("store_id, organization_id, plan, revision, published_at")
    .eq("store_id", storeId).eq("organization_id", organizationId).maybeSingle();
  if (published.error) throw new PublicFloorPlanUnavailable();
  if (!published.data || published.data.store_id !== storeId || published.data.organization_id !== organizationId ||
      !Number.isSafeInteger(published.data.revision) || published.data.revision < 1 || !validDate(published.data.published_at)) return null;
  const checked = validateFloorPlan(published.data.plan);
  if (!checked.ok) throw new PublicFloorPlanUnavailable();
  const placedIds = checked.plan.zones.flatMap(zone => zone.objects.flatMap(object =>
    object.kind === "table" && object.tableId ? [object.tableId] : []));
  if (!placedIds.length) return null;
  const rows: TableRow[] = [];
  // Bound each PostgREST URL even on the maximum 500-object layout.
  for (let i = 0; i < placedIds.length; i += 50) {
    const result = await db.from("tables")
      .select("id, store_id, organization_id, is_active, number, seats, status, session_started_at, session_expires_at")
      .eq("store_id", storeId).eq("organization_id", organizationId).eq("is_active", true)
      .in("id", placedIds.slice(i, i + 50));
    if (result.error || !result.data) throw new PublicFloorPlanUnavailable();
    rows.push(...result.data);
  }
  return projectPublicFloorPlan(checked.plan, rows, storeId, organizationId);
}
