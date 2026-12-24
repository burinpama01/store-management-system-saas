import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: read }) }) }),
  }),
}));

const { requireEnterpriseFromEmail } = await import("@/modules/billing/platform-settings");
const broken = { data: null, error: { message: "connection reset" } };

describe("อ่านผู้ส่งอีเมลสำหรับงานที่ส่งได้ครั้งเดียว", () => {
  beforeEach(() => {
    read.mockReset();
    vi.stubEnv("ENTERPRISE_FROM_EMAIL", "onboarding@resend.dev");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("ฐานข้อมูลสะดุดชั่วคราว = ลองซ้ำแล้วได้ผู้ส่งจริง", async () => {
    read.mockResolvedValueOnce(broken).mockResolvedValueOnce({ data: { enterprise_from_email: " no-reply@example.test " }, error: null });
    expect(await requireEnterpriseFromEmail([0, 0])).toBe("no-reply@example.test");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("อ่านไม่ได้ทุกครั้ง = throw ไม่ถอยไปใช้ผู้ส่งทดสอบใน env", async () => {
    read.mockResolvedValue(broken);
    await expect(requireEnterpriseFromEmail([0, 0])).rejects.toThrow("connection reset");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("อ่านได้แต่ยังไม่ได้ตั้ง = ใช้ env ตามเดิม", async () => {
    read.mockResolvedValue({ data: null, error: null });
    expect(await requireEnterpriseFromEmail([0, 0])).toBe("onboarding@resend.dev");
    expect(read).toHaveBeenCalledTimes(1);
  });
});
