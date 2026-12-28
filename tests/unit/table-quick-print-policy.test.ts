import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ billing: vi.fn(), db: vi.fn(), feature: vi.fn(), query: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("@/modules/billing/billing-service", () => ({ readBillingStateStrict: m.billing }));
vi.mock("@/modules/billing/types", () => ({ canUseFeature: m.feature }));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: m.db }));
import { readQuickPrintPromptPayId } from "@/modules/printing/table-quick-print-policy";

const id = "0812345678";
const call = (configured: string | null = id) => readQuickPrintPromptPayId("store", "org", configured);
beforeEach(() => {
  vi.clearAllMocks();
  m.billing.mockResolvedValue({ plan: "enterprise", status: "active" });
  m.feature.mockReturnValue(true);
  m.db.mockResolvedValue({ from: m.query });
  m.query.mockReturnValue({ select: m.select });
  m.select.mockReturnValue({ eq: m.eq });
  m.eq.mockReturnValue({ eq: m.eq, maybeSingle: m.maybeSingle });
  m.maybeSingle.mockResolvedValue({ data: null, error: null });
});
describe("quick-print PromptPay policy fail-closed", () => {
  it("hides QR if billing read failed; never assumes free", async () => {
    m.billing.mockResolvedValue(null);
    expect(await call()).toBeNull();
    expect(m.db).not.toHaveBeenCalled();
    m.billing.mockRejectedValue(new Error("network"));
    expect(await call()).toBeNull();
  });
  it("allows a configured valid ID only if plan cannot use Beam or Beam config is truly absent", async () => {
    expect(await call()).toBe(id);
    expect(m.query).toHaveBeenCalledWith("payment_provider_configs");
    expect(m.select).toHaveBeenCalledWith("is_enabled, disabled_at, public_config");
    expect(m.eq.mock.calls).toEqual([["store_id","store"],["organization_id","org"],["provider_key","beam"],["mode","open_api"]]);
    m.feature.mockReturnValue(false);
    expect(await call()).toBe(id);
  });
  it("hides Beam-only even without checking/decrypting credentials; missing or failed config read is distinguished", async () => {
    m.maybeSingle.mockResolvedValue({ data: { is_enabled: true, disabled_at: null, public_config: { hidePromptPayQr: true } }, error: null });
    expect(await call()).toBeNull();
    m.maybeSingle.mockResolvedValue({ data: null, error: { message: "database unavailable" } });
    expect(await call()).toBeNull();
    m.db.mockRejectedValue(new Error("network"));
    expect(await call()).toBeNull();
  });
  it("does not hide when readable disabled/not Beam-only; unknown policy shape and invalid ID fail closed", async () => {
    m.maybeSingle.mockResolvedValueOnce({ data: { is_enabled: false, disabled_at: null, public_config: { hidePromptPayQr: true } }, error: null });
    expect(await call()).toBe(id);
    m.maybeSingle.mockResolvedValueOnce({ data: { is_enabled: true, disabled_at: null, public_config: { hidePromptPayQr: false } }, error: null });
    expect(await call()).toBe(id);
    m.maybeSingle.mockResolvedValueOnce({ data: { is_enabled: true, disabled_at: null, public_config: { hidePromptPayQr: "true" } }, error: null });
    expect(await call()).toBeNull();
    expect(await call("not-id")).toBeNull();
    expect(await call(null)).toBeNull();
  });
});
