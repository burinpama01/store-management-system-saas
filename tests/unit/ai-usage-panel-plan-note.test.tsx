import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(dashboard)/settings/billing/ai-credit-actions", () => ({
  getAiUsageAction: vi.fn(), getTopupQrAction: vi.fn(), revalidateBillingAction: vi.fn(),
}));

describe("การ์ดเครดิต AI", () => {
  const summary = {
    budget: 100000, used: 0, remaining: 100000, creditRemaining: 0, totalRemaining: 100000, remainingRequests: 166,
    maxTokensPerRequest: 600, creditUsedThisMonth: 0, tokensPurchased: 0, byFeature: [],
  };
  it.each([[false, true], [true, false]])("แพ็กเกจมี AI = %s → เตือนก่อนเติมเงิน = %s", async (aiIncluded, warns) => {
    const { AiUsagePanel } = await import("@/app/(dashboard)/settings/billing/AiUsagePanel");
    const html = renderToStaticMarkup(createElement(AiUsagePanel, {
      initialSummary: summary, initialPacks: [], initialHistory: [], canManageBilling: true,
      paymentConfigured: true, recipientName: null, aiIncluded,
    }));
    expect(html.includes("ยังไม่ต้องเติมเงินตอนนี้")).toBe(warns);
  });
});
