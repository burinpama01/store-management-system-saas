import { describe, expect, it } from "vitest";
import { isVisitPaid, type VisitOrderRow } from "@/modules/qr-ordering/table-visit";

const now = Date.parse("2026-12-22T12:00:00Z");
const row = (id: string, status: string, over: Partial<VisitOrderRow> = {}): VisitOrderRow => ({
  id, status, paid_at: null, merged_into_order_id: null, ...over,
});
const paidAt = "2026-12-22T11:30:00Z";

describe("isVisitPaid", () => {
  it("follows a merged order through re-consolidated bills to the paid one", () => {
    const orders = [row("a", "cancelled", { merged_into_order_id: "b1" })];
    const chain = [row("b1", "cancelled", { merged_into_order_id: "b2" }), row("b2", "paid", { paid_at: paidAt })];
    expect(isVisitPaid(orders, chain, now)).toBe(true);
  });
  it("is not paid while the merged bill is open or cannot be found", () => {
    const orders = [row("a", "cancelled", { merged_into_order_id: "b1" })];
    expect(isVisitPaid(orders, [row("b1", "open")], now)).toBe(false);
    expect(isVisitPaid(orders, [], now)).toBe(false);
  });
  it("is not paid when another order is still open", () => {
    expect(isVisitPaid([row("a", "paid", { paid_at: paidAt }), row("b", "open")], [], now)).toBe(false);
  });
  it("ignores old visits and cancelled-only visits", () => {
    expect(isVisitPaid([row("a", "paid", { paid_at: "2026-12-22T08:00:00Z" })], [], now)).toBe(false);
    expect(isVisitPaid([row("a", "cancelled")], [], now)).toBe(false);
    expect(isVisitPaid([], [], now)).toBe(false);
  });
  it("does not loop on a cyclic merge", () => {
    expect(isVisitPaid([row("a", "cancelled", { merged_into_order_id: "b" }), row("b", "cancelled", { merged_into_order_id: "a" })], [], now)).toBe(false);
  });
});
