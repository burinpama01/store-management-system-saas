// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";
import { ReportsManager } from "@/app/(dashboard)/reports/ReportsManager";
import { getDeliveryGpReport, type DeliveryGpSummary } from "@/modules/delivery-apps/repository";

const client = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServerClient: async () => client,
  createSupabaseServiceClient: async () => client,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const rpcRow = (id: string, name: string) => ({
  delivery_app_id: id, app_name: name, order_count: 1, gross_amount: "256.50", gp_amount: "41.04", net_amount: "215.46",
  cash_amount: 0, cash_rounding: 0, app_transfer_amount: "215.46",
});
const item = (amount: number | string, id = "a1", name = "Foodman") => ({
  discount_amount: amount, orders: { order_delivery_gp: { delivery_app_id: id, app_name: name } },
});

function itemsQuery(pages: { data: unknown[] | null; error: unknown }[]) {
  const query: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of ["select", "eq", "gte", "lt", "gt", "order"]) query[method] = vi.fn(() => query);
  query.range = vi.fn(async (from: number) => pages[from / 1000]);
  client.from.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  client.rpc.mockReset();
  client.from.mockReset();
});

describe("ส่วนลดรายสินค้าในรายงานแอปเดลิเวอรี", () => {
  it("รวมแยกต่อแอปไม่เพี้ยนสตางค์ และเฉพาะบิลจ่ายแล้วของสาขาในช่วงเวลา", async () => {
    client.rpc.mockResolvedValue({ data: [rpcRow("a1", "Foodman"), rpcRow("a2", "Grab"), rpcRow("a3", "LINE MAN")], error: null });
    const query = itemsQuery([{ data: [item("0.10"), item(0.2), item(28.5), item(5, "a2", "Grab")], error: null }]);
    const report = await getDeliveryGpReport("s1", "2026-12-23T17:00:00Z", "2026-12-24T17:00:00Z");
    expect(report.map((row) => row.itemDiscountAmount)).toEqual([28.8, 5, 0]);
    expect(report[0]).toMatchObject({ grossAmount: 256.5, gpAmount: 41.04, netAmount: 215.46 });
    expect(query.eq.mock.calls).toEqual([["orders.store_id", "s1"], ["orders.status", "paid"], ["voided", false]]);
    expect(query.gte).toHaveBeenCalledWith("orders.paid_at", "2026-12-23T17:00:00Z");
    expect(query.lt).toHaveBeenCalledWith("orders.paid_at", "2026-12-24T17:00:00Z");
  });

  it("นับครบเมื่อเกิน 1,000 รายการ", async () => {
    client.rpc.mockResolvedValue({ data: [rpcRow("a1", "Foodman")], error: null });
    itemsQuery([{ data: Array.from({ length: 1000 }, () => item(1)), error: null }, { data: [item(1)], error: null }]);
    expect((await getDeliveryGpReport("s1", "a", "b"))[0].itemDiscountAmount).toBe(1001);
  });

  it("ไม่มีบิลแอป = ไม่ดึงเพิ่ม และดึงไม่ได้ต้องแจ้ง ไม่โชว์ 0 แทน", async () => {
    client.rpc.mockResolvedValue({ data: [], error: null });
    expect(await getDeliveryGpReport("s1", "a", "b")).toEqual([]);
    expect(client.from).not.toHaveBeenCalled();
    client.rpc.mockResolvedValue({ data: [rpcRow("a1", "Foodman")], error: null });
    itemsQuery([{ data: null, error: { code: "X", message: "boom" } }]);
    await expect(getDeliveryGpReport("s1", "a", "b")).rejects.toThrow("item discounts");
  });

  it("หน้ารายงานโชว์ส่วนลดรายสินค้าในคอลัมน์ของตัวเอง", () => {
    const gp: DeliveryGpSummary = {
      appId: "a1", appName: "Foodman", orderCount: 1, itemDiscountAmount: 28.5, grossAmount: 256.5, gpAmount: 41.04,
      netAmount: 215.46, cashAmount: 0, cashRounding: 0, appTransferAmount: 215.46,
    };
    const summary = { orderCount: 1, revenue: 215.46, avgOrderValue: 215.46, posOrderCount: 1, posRevenue: 215.46, qrOrderCount: 0, qrRevenue: 0, deliveryOrderCount: 0, deliveryRevenue: 0, tableBillCount: 0, tableBillRevenue: 0 };
    const props = {
      reportData: { salesSummary: summary, paymentMethods: [], topProducts: [], dailySales: [], deliveryGp: [gp] },
      branchSummaries: [], dateFrom: "2026-12-24", dateTo: "2026-12-24", dayStartHour: 0,
    } as unknown as Parameters<typeof ReportsManager>[0];
    render(<ReportsManager {...props} />);
    const table = within(screen.getByRole("region", { name: "ตารางแอปเดลิเวอรี" }));
    const column = table.getAllByRole("columnheader").findIndex((cell) => cell.textContent === "ส่วนลดรายสินค้า");
    const cells = within(table.getAllByRole("row")[1]).getAllByRole("cell");
    expect(cells[column].textContent).toMatch(/^-฿28\.50?$/);
    expect(cells[column + 1].textContent).toMatch(/^฿256\.50?$/);
  });
});
