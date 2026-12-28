import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FloorPlan } from "@/modules/floor-plan/types";

const { service, billing } = vi.hoisted(() => ({ service: vi.fn(), billing: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServiceClient: service }));
vi.mock("@/modules/billing/billing-service", () => ({ readBillingStateStrict: billing }));

import { GET, dynamic } from "@/app/api/store-website/[slug]/table-status/route";
import { getPublicFloorPlan, projectPublicFloorPlan } from "@/modules/store-website/public-floor-plan-repository";

const STORE = "12345678-1234-4234-8234-123456789012";
const ORG = "12345678-1234-4234-8234-123456789002";
const OTHER = "12345678-1234-4234-8234-123456789013";
const TABLE = "12345678-1234-4234-8234-123456789004";
const EXTRA = "12345678-1234-4234-8234-123456789005";
const DATE = "2026-12-27T00:00:00Z";
const geometry = { x: 0, y: 0, width: 50, height: 50, rotation: 0 };
const plan: FloorPlan = { zones: [{ id: "private-zone", name: "โซนหน้าร้าน", width: 200, height: 200, objects: [
  { id: "private-table-id", kind: "table", tableId: TABLE, label: "private customer name", ...geometry },
  { id: "private-orphan-id", kind: "table", tableId: EXTRA, ...geometry, x: 60 },
  { id: "private-decor-id", kind: "label", label: "staff code 1234", ...geometry, y: 60 },
] }] };
const table = { id: TABLE, store_id: STORE, organization_id: ORG, is_active: true, number: "A1", seats: 4, status: "available" as const, session_started_at: DATE, session_expires_at: null,
  current_session_id: "do-not-return", label: "private label", customer_display: "private name", unpaidTotal: 999 };
const theme = { style: "minimal", primary: "#123456", accent: "#123456", background: "#ffffff", surface: "#ffffff", text: "#000000", font: "sans", radius: "md" };
const block = { id: "status", type: "table_status", title: "สถานะโต๊ะ", hidden: false };
const document = { version: 1, theme, blocks: [block] };
const state = { plan: "enterprise", status: "active", currentPeriodEnd: "2099-01-01", cancelAtPeriodEnd: false, trialEnd: null };
const records = {
  store_websites: { store_id: STORE, organization_id: ORG, slug: "test-shop", is_enabled: true, published_document: document, published_at: DATE },
  stores: { id: STORE, organization_id: ORG, is_active: true },
  organizations: { id: ORG, suspended_at: null },
  store_floor_plan_published: { store_id: STORE, organization_id: ORG, plan, revision: 1, published_at: DATE },
  tables: [table],
};
type Relation = keyof typeof records;
type Result = { data: unknown; error: unknown };
let results: Record<Relation, Result>;
let calls: Array<{ relation: string; select: string; filters: Array<[string, unknown]> }>;

beforeEach(() => {
  calls = [];
  results = Object.fromEntries(Object.entries(records).map(([key, value]) => [key, { data: structuredClone(value), error: null }])) as typeof results;
  billing.mockReset().mockResolvedValue(state);
  service.mockReset().mockResolvedValue({
    from(relation: Relation) {
      const log = { relation, select: "", filters: [] as Array<[string, unknown]> };
      calls.push(log);
      const chain = {
        select(columns: string) { log.select = columns; return chain; },
        eq(key: string, value: unknown) { log.filters.push([key, value]); return chain; },
        in(key: string, value: unknown) { log.filters.push([key, value]); return chain; },
        maybeSingle: async () => results[relation],
        then: (resolve: (res: Result) => unknown) => Promise.resolve(resolve(results[relation])),
      };
      return chain;
    },
  });
});
const site = (patch: object) => { results.store_websites.data = { ...records.store_websites, ...patch }; };
const floor = (patch: object) => { results.store_floor_plan_published.data = { ...records.store_floor_plan_published, ...patch }; };
const route = (slug = "test-shop") => GET(new Request("https://example.com"), { params: Promise.resolve({ slug }) });

describe("public floor plan projection", () => {
  it("only public number, seats, statuses, synthetic IDs and geometry; no label, tokens, timestamps or IDs", () => {
    const snapshot = projectPublicFloorPlan(plan, [table], STORE, ORG);
    expect(snapshot).toEqual({
      plan: { zones: [{ id: "zone-1", name: "โซนหน้าร้าน", width: 200, height: 200, objects: [
        { id: "object-1", kind: "table", tableId: "table-1", ...geometry },
        { id: "object-2", kind: "label", ...geometry, y: 60 },
      ] }] },
      tables: [{ id: "table-1", number: "A1", seats: 4, status: "occupied" }],
    });
    const serialized = JSON.stringify(snapshot);
    for (const secret of [STORE, ORG, TABLE, EXTRA, DATE, "private", "staff code", "do-not-return", "session", "unpaid"]) expect(serialized).not.toContain(secret);
  });
  it.each(["available", "occupied", "reserved", "cleaning"] as const)("expired round preserves configured %s", status => {
    expect(projectPublicFloorPlan(plan, [{ ...table, status, session_expires_at: DATE }], STORE, ORG, Date.parse(DATE) + 1)?.tables[0].status).toBe(status);
  });
  it("active expiry and no expiry both override configured status", () => {
    for (const session_expires_at of [null, "2099-01-01"]) expect(projectPublicFloorPlan(plan, [{ ...table, status: "reserved", session_expires_at }], STORE, ORG)?.tables[0].status).toBe("occupied");
  });
  it("inactive, cross-tenant, wrong branch and unplaced rows cannot enter snapshot", () => {
    expect(projectPublicFloorPlan(plan, [{ ...table, is_active: false }, { ...table, id: EXTRA, organization_id: OTHER }, { ...table, store_id: OTHER }], STORE, ORG)).toBeNull();
    const snapshot = projectPublicFloorPlan(plan, [table, { ...table, id: OTHER, number: "SECRET" }], STORE, ORG);
    expect(snapshot?.tables).toHaveLength(1);
  });
});

describe("public floor plan opt-in and tenant isolation", () => {
  it("reads exact relations and minimum columns only after published opt-in", async () => {
    expect(await getPublicFloorPlan("test-shop")).toMatchObject({ tables: [{ id: "table-1", number: "A1", status: "occupied" }] });
    expect(calls.map(call => call.relation)).toEqual(["store_websites", "stores", "organizations", "store_floor_plan_published", "tables"]);
    expect(calls[0].filters).toEqual([["slug", "test-shop"], ["is_enabled", true]]);
    expect(calls[0].select).not.toContain("draft");
    expect(calls[1].filters).toContainEqual(["organization_id", ORG]);
    expect(calls[3].filters).toEqual([["store_id", STORE], ["organization_id", ORG]]);
    expect(calls[4].filters).toEqual([["store_id", STORE], ["organization_id", ORG], ["is_active", true], ["id", [TABLE, EXTRA]]]);
    expect(calls[4].select).not.toMatch(/current_session_id|label|customer|amount|token|\*/);
    expect(billing).toHaveBeenCalledWith(ORG);
  });
  it.each([
    { slug: "other-shop" }, { is_enabled: false }, { published_at: null }, { published_document: null, draft_document: document },
    { published_document: { ...document, blocks: [] }, draft_document: document },
    { published_document: { ...document, blocks: [{ ...block, hidden: true }] } },
    { published_document: { ...document, blocks: [{ ...block, title: { invalid: true } }] } },
  ])("non-public site fails closed before any floor plan read (%o)", async patch => {
    site(patch);
    expect(await getPublicFloorPlan("test-shop")).toBeNull();
    expect(calls.map(call => call.relation)).toEqual(["store_websites"]);
    expect(billing).not.toHaveBeenCalled();
  });
  it("rejects invalid or non-canonical input before query", async () => {
    for (const slug of ["Test-Shop", " test-shop", "api", "../other", "a"]) expect(await getPublicFloorPlan(slug)).toBeNull();
    expect(service).not.toHaveBeenCalled();
  });
  it.each([{ organization_id: OTHER }, { id: OTHER }, { is_active: false }])("incorrect store row is denied", async patch => {
    results.stores.data = { ...records.stores, ...patch };
    expect(await getPublicFloorPlan("test-shop")).toBeNull();
    expect(calls.map(c => c.relation)).not.toContain("store_floor_plan_published");
  });
  it("suspended org is denied", async () => {
    results.organizations.data = { id: ORG, suspended_at: DATE };
    expect(await getPublicFloorPlan("test-shop")).toBeNull();
    expect(billing).not.toHaveBeenCalled();
  });
  it.each([
    { plan: "premium" }, { status: "paused" }, { status: "past_due" }, { status: "canceled" }, { status: "unpaid" },
    { enterpriseLimited: true, currentPeriodEnd: "2000-01-01" }, { promoTrial: true, status: "trialing", currentPeriodEnd: "2000-01-01" },
  ])("non-current enterprise entitlement is denied (%o)", async patch => {
    billing.mockResolvedValue({ ...state, ...patch });
    expect(await getPublicFloorPlan("test-shop")).toBeNull();
    expect(calls.map(c => c.relation)).not.toContain("store_floor_plan_published");
  });
  it("eligible enterprise trial is allowed", async () => {
    billing.mockResolvedValue({ ...state, status: "trialing", promoTrial: true });
    expect(await getPublicFloorPlan("test-shop")).not.toBeNull();
  });
  it.each([{ store_id: OTHER }, { organization_id: OTHER }, { revision: 0 }, { published_at: null }, { plan: { zones: [] } }])("non-current floor plan is denied (%o)", async patch => {
    floor(patch);
    expect(await getPublicFloorPlan("test-shop")).toBeNull();
    expect(calls.map(c => c.relation)).not.toContain("tables");
  });
  it("missing published record or empty active row set emits 404 (never loads drafts)", async () => {
    results.store_floor_plan_published.data = null;
    expect((await route()).status).toBe(404);
    expect(calls.map(c => c.relation)).not.toContain("tables");
    results.store_floor_plan_published.data = records.store_floor_plan_published;
    results.tables.data = [];
    expect((await route()).status).toBe(404);
    expect(calls.map(c => c.relation)).not.toContain("store_floor_plan_drafts");
  });
  it("omitted hidden flag follows visible-block rendering semantics", async () => {
    const visibleBlock = { id: block.id, type: block.type, title: block.title };
    site({ published_document: { ...document, blocks: [visibleBlock] } });
    expect(await getPublicFloorPlan("test-shop")).not.toBeNull();
  });
  it("chunks placed IDs into bounded queries and never requests unplaced rows", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `12345678-1234-4234-8234-${String(i).padStart(12, "0")}`);
    floor({ plan: { zones: [{ ...plan.zones[0], objects: ids.map((tableId, i) => ({ id: `table-object-${i}`, kind: "table", tableId, ...geometry })) }] } });
    results.tables.data = [{ ...table, id: ids[0] }];
    expect(await getPublicFloorPlan("test-shop")).not.toBeNull();
    const chunks = calls.filter(c => c.relation === "tables").map(c => c.filters.find(([key]) => key === "id")?.[1]);
    expect(chunks).toEqual([ids.slice(0, 50), ids.slice(50, 100), ids.slice(100)]);
  });
  it("invalid geometry never reads tables", async () => {
    floor({ plan: { zones: [{ ...plan.zones[0], width: -10 }] } });
    await expect(getPublicFloorPlan("test-shop")).rejects.toThrow("public_floor_plan_unavailable");
    expect(calls.map(c => c.relation)).not.toContain("tables");
  });
  it.each(["store_websites", "stores", "organizations", "store_floor_plan_published", "tables"] as const)("read failure on %s emits safe no-store 503", async relation => {
    results[relation].error = { message: "private DB name secret", code: "42P01" };
    const response = await route();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toEqual({ error: "not_available" });
  });
  it("billing failure emits safe 503", async () => {
    billing.mockResolvedValue(null);
    expect((await route()).status).toBe(503);
    expect(calls.map(c => c.relation)).not.toContain("store_floor_plan_published");
  });
  it("route always dynamic, no-store for success and opt-out", async () => {
    expect(dynamic).toBe("force-dynamic");
    const success = await route();
    expect(success.status).toBe(200);
    expect(success.headers.get("Cache-Control")).toContain("no-store");
    expect(await success.json()).toMatchObject({ tables: [{ id: "table-1" }] });
    site({ is_enabled: false });
    const missing = await route();
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toContain("no-store");
    expect(await missing.json()).toEqual({ error: "not_available" });
  });
});
