import { beforeEach, describe, expect, it, vi } from "vitest";
import { signVerifiedUser, readVerifiedUser, VERIFIED_USER_HEADER, VERIFIED_USER_MAX_AGE_MS } from "@/modules/auth/verified-user-header";

const state = vi.hoisted(() => ({
  headers: new Headers(),
  cookies: [] as { name: string; value: string }[],
  rows: [] as unknown[],
  error: null as unknown,
  token: "token-a",
  authUser: { id: "u1", email: "a@demo.local" } as { id: string; email: string } | null,
  getUser: 0,
  queries: [] as { table: string; select: string; filters: string[] }[],
}));

vi.mock("next/headers", () => ({
  headers: async () => state.headers,
  cookies: async () => ({
    getAll: () => state.cookies,
    get: (name: string) => state.cookies.find((c) => c.name === name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: vi.fn(async () => undefined) }));
vi.mock("@/modules/billing/billing-service", () => ({ getOrganizationBillingState: vi.fn(async () => null) }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => {
        state.getUser += 1;
        return { data: { user: state.authUser } };
      },
      getSession: async () => ({ data: { session: { access_token: state.token } } }),
    },
    from: (table: string) => {
      const q = { table, select: "", filters: [] as string[] };
      state.queries.push(q);
      const chain = {
        select: (s: string) => ((q.select = s), chain),
        eq: (c: string, v: unknown) => (q.filters.push(`${c}=${v}`), chain),
        not: (c: string) => (q.filters.push(`not ${c}`), chain),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: state.error ? null : state.rows, error: state.error }).then(ok),
      };
      return chain;
    },
  }),
}));

import { getOptionalResolvedCurrentPermissions, requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores } from "@/modules/auth/session";

const store = (id: string, created = "2026-01-01") => ({ id, organization_id: "o1", name: id, timezone: "Asia/Bangkok", created_at: created });
const row = (over: Record<string, unknown> = {}, org: Record<string, unknown> = {}) => ({
  id: "m1",
  organization_id: "o1",
  store_id: "s1",
  user_id: "u1",
  role: "cashier",
  joined_at: "2026-01-01",
  membership_permission_overrides: [],
  organizations: { id: "o1", name: "Org", created_at: "2026-01-01", suspended_at: null, stores: [store("s1"), store("s2")], employee_profiles: [], ...org },
  ...over,
});
/** คำขอใหม่จากผู้ใช้ = headers object ใหม่ */
const newRequest = (h: Record<string, string> = {}) => {
  state.headers = new Headers({ "x-pathname": "/api/connect/pending", ...h });
  state.getUser = 0;
  state.queries = [];
};

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-secret";
  state.cookies = [{ name: "sb-x-auth-token", value: "a" }];
  state.rows = [row()];
  state.error = null;
  state.authUser = { id: "u1", email: "a@demo.local" };
  state.token = "token-a";
  newRequest();
});

describe("คำขอหนึ่งครั้งเช็กล็อกอิน/สิทธิ์กี่รอบ (นอก render = poll และ server action)", () => {
  it("requirePermission + อ่านร้านซ้ำ ใช้ getUser 1 + query 1", async () => {
    await requirePermission("pos.use");
    await getCurrentUser();
    await getUserStores();
    await getOptionalResolvedCurrentPermissions();
    expect(state.getUser).toBe(1);
    expect(state.queries).toHaveLength(1);
    expect(state.queries[0].filters).toEqual([
      "user_id=u1",
      "not joined_at",
      "organizations.stores.is_active=true",
      "organizations.employee_profiles.user_id=u1",
    ]);
  });

  it("ไม่ดึง token เครื่องพิมพ์ และไม่ดึงทุกช่อง", async () => {
    await getUserStores();
    expect(state.queries[0].select).not.toMatch(/print_hub|\*/);
  });

  it("middleware ยืนยันแล้ว = ไม่ถาม Supabase Auth ซ้ำ", async () => {
    newRequest({ [VERIFIED_USER_HEADER]: signVerifiedUser({ id: "u1", email: "ก@demo.local" }, "token-a", "test-secret")! });
    expect(await getCurrentUser()).toEqual({ id: "u1", email: "ก@demo.local" });
    expect(state.getUser).toBe(0);
  });

  it("header ปลอม = ไม่เชื่อ กลับไปถาม Supabase Auth", async () => {
    newRequest({ [VERIFIED_USER_HEADER]: signVerifiedUser({ id: "boss" }, "token-a", "wrong-secret")! });
    expect((await getCurrentUser())?.id).toBe("u1");
    expect(state.getUser).toBe(1);
  });
});

describe("สิทธิ์ไม่หลวมลง", () => {
  const fresh = async () => (newRequest(), getOptionalResolvedCurrentPermissions());

  it("คำขอถัดไปเห็นการเปลี่ยน role / ตัดสิทธิ์รายคนทันที (0 วินาที)", async () => {
    expect((await fresh())!.resolved.can("pos.use")).toBe(true);
    state.rows = [row({ membership_permission_overrides: [{ permission_key: "pos.use", granted: false }] })];
    expect((await fresh())!.resolved.can("pos.use")).toBe(false);
    state.rows = [row({ role: "staff" })];
    expect((await fresh())!.ctx.role).toBe("staff");
  });

  it("ลบสมาชิกภาพ = เข้าไม่ได้ในคำขอถัดไป", async () => {
    await fresh();
    state.rows = [];
    await expect(fresh()).rejects.toThrow("No store access");
  });

  it("เลยวันออกงานแล้ว = เข้าไม่ได้ และเจ้าของไม่ถูกตัด", async () => {
    const ended = { employee_profiles: [{ store_id: "s1", employment_end_date: "2020-01-01" }] };
    state.rows = [row({}, ended)];
    await expect(fresh()).rejects.toThrow("No store access");
    expect((await getUserStores()).resignedMemberships).toHaveLength(1);
    state.rows = [row({ role: "owner", store_id: null }, ended)];
    expect((await fresh())!.ctx.role).toBe("owner");
  });

  it("องค์กรถูกระงับ = เด้งไป /suspended (super_admin ผ่าน)", async () => {
    const suspended = { suspended_at: "2026-12-01" };
    state.rows = [row({}, suspended)];
    await expect(fresh()).rejects.toThrow("REDIRECT /suspended");
    state.rows = [row({ role: "super_admin", store_id: null }, suspended)];
    expect(await fresh()).not.toBeNull();
  });

  it("อ่านไม่ได้ หรือไม่มีข้อมูลสิทธิ์รายคน = ปิด", async () => {
    state.error = { message: "boom" };
    await expect(fresh()).rejects.toThrow("No store access");
    state.error = null;
    state.rows = [row({ membership_permission_overrides: null })];
    await expect(fresh()).rejects.toThrow("Unable to resolve permissions");
  });

  it("คนผูกสาขาเห็นเฉพาะสาขาตัวเอง", async () => {
    expect((await getUserStores()).stores.map((s) => s.id)).toEqual(["s1"]);
  });

  it("เรียงร้านตามวันที่สร้างเสมอ — ทุกเครื่องได้ร้านเริ่มต้นเดียวกัน", async () => {
    state.rows = [row({ store_id: null, role: "owner" }, { stores: [store("new", "2026-05-01"), store("old", "2026-01-01")] })];
    expect((await getUserStores()).stores.map((s) => s.id)).toEqual(["old", "new"]);
  });

  it("ออกจากระบบ/สลับบัญชี/สลับร้านกลางคำขอ = อ่านใหม่", async () => {
    await getUserStores();
    state.cookies = [{ name: "sb-x-auth-token", value: "b" }];
    state.authUser = { id: "u2", email: "b@demo.local" };
    expect((await getCurrentUser())?.id).toBe("u2");
    state.cookies = [];
    state.authUser = null;
    expect(await getCurrentUser()).toBeNull();
  });

  it("สองคำขอพร้อมกันไม่ปนกัน", async () => {
    const first = await getCurrentUser();
    state.authUser = { id: "u2", email: "b@demo.local" };
    newRequest();
    expect(first?.id).toBe("u1");
    expect((await getCurrentUser())?.id).toBe("u2");
  });

  it("งานยาวในคำขอเดียวตรวจใหม่หลัง 5 วินาที", async () => {
    vi.useFakeTimers();
    try {
      await getUserStores();
      vi.advanceTimersByTime(5_001);
      await getUserStores();
      expect(state.queries).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("header ยืนยันตัวตนจาก middleware", () => {
  const now = 1_800_000_000_000;
  const signed = signVerifiedUser({ id: "u1" }, "tok", "secret", now)!;
  it("ใช้ได้เฉพาะ token ใบเดิม กุญแจเดิม และยังไม่หมดอายุ", () => {
    expect(readVerifiedUser(signed, "tok", "secret", now)).toEqual({ id: "u1", email: undefined });
    expect(readVerifiedUser(signed, "other", "secret", now)).toBeNull();
    expect(readVerifiedUser(signed, "tok", "other", now)).toBeNull();
    expect(readVerifiedUser(signed, "tok", "secret", now + VERIFIED_USER_MAX_AGE_MS + 1)).toBeNull();
    const forged = Buffer.from(JSON.stringify({ id: "boss", at: now })).toString("base64url") + "." + signed.split(".")[1];
    expect(readVerifiedUser(forged, "tok", "secret", now)).toBeNull();
    for (const bad of ["", "x", "a.b.c", null]) expect(readVerifiedUser(bad, "tok", "secret", now)).toBeNull();
  });
  it("ไม่มีกุญแจ = ไม่ออก header", () => {
    expect(signVerifiedUser({ id: "u1" }, "tok", undefined)).toBeNull();
  });
});
