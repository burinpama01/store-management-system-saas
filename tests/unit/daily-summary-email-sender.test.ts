import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), send: vi.fn() }));

vi.mock("@/modules/billing/platform-settings", () => ({ requireEnterpriseFromEmail: mocks.from }));
vi.mock("@/modules/notifications/email", async (original) => ({
  ...(await original<typeof import("@/modules/notifications/email")>()),
  sendTransactionalEmail: mocks.send,
}));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: vi.fn(), logActionError: vi.fn() }));
vi.mock("@/modules/reports/daily-summary-repository", () => ({
  loadStoreDailySummary: async () => ({
    storeId: "s1", storeName: "สาขา", orderCount: 2, revenue: 100, avgOrderValue: 50, posOrderCount: 2,
    qrOrderCount: 0, deliveryOrderCount: 0, voidedCount: 0, paymentMethods: [], topProducts: [],
  }),
}));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServiceClient: async () => {
    const rows: Record<string, unknown[]> = {
      stores: [{ id: "s1", organization_id: "o1", name: "สาขา", timezone: "Asia/Bangkok" }],
      organizations: [{ id: "o1", name: "ร้าน", owner_id: "u1", suspended_at: null }],
    };
    return {
      from: (table: string) => {
        const result = { data: rows[table] ?? null, error: null };
        const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok) };
        for (const method of ["select", "eq", "order", "range", "update"]) query[method] = () => query;
        return query;
      },
      rpc: async () => ({ data: true, error: null }),
      auth: { admin: { getUserById: async () => ({ data: { user: { email: "owner@example.test" } } }) } },
    };
  },
}));

const { runDailySummaryEmails } = await import("@/modules/reports/daily-summary-runner");

describe("ผู้ส่งอีเมลสรุปยอดรายวัน", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    mocks.send.mockReset().mockResolvedValue({ ok: true, skipped: false, message: "ส่งอีเมลสำเร็จ" });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("ใช้ผู้ส่งจากหน้าตั้งค่าระบบ ไม่ใช่ผู้ส่งทดสอบใน env", async () => {
    vi.stubEnv("ENTERPRISE_FROM_EMAIL", "onboarding@resend.dev");
    mocks.from.mockResolvedValue("StoreOS <no-reply@example.test>");
    expect(await runDailySummaryEmails(new Date("2026-12-24T02:00:00Z"))).toMatchObject({ sent: 1, failed: 0 });
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ from: "StoreOS <no-reply@example.test>" }));
  });

  it("ตั้งผู้ส่งในระบบอย่างเดียว ไม่มี env ก็ต้องส่งได้", async () => {
    vi.stubEnv("ENTERPRISE_FROM_EMAIL", "");
    vi.stubEnv("EMAIL_FROM", "");
    mocks.from.mockResolvedValue("no-reply@example.test");
    expect((await runDailySummaryEmails(new Date("2026-12-24T02:00:00Z"))).sent).toBe(1);
  });

  it("อ่านผู้ส่งไม่ได้ = ไม่ throw ไม่ส่ง และรายงานว่าล้มเหลว", async () => {
    mocks.from.mockRejectedValue(new Error("connection refused"));
    expect(await runDailySummaryEmails(new Date("2026-12-24T02:00:00Z"))).toMatchObject({ sent: 0, failed: 1 });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("ไม่มีผู้ส่งเลย = ข้าม ไม่จองสิทธิ์ส่ง", async () => {
    vi.stubEnv("ENTERPRISE_FROM_EMAIL", "");
    vi.stubEnv("EMAIL_FROM", "");
    mocks.from.mockResolvedValue(null);
    expect(await runDailySummaryEmails(new Date("2026-12-24T02:00:00Z"))).toMatchObject({ sent: 0, failed: 0 });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
