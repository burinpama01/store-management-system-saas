// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

const m = vi.hoisted(() => ({ list: vi.fn(), accept: vi.fn() }));
vi.mock("@/app/pos/actions", () => ({ listTableBillsAction: m.list, settleWholeTableAction: vi.fn() }));
vi.mock("@/app/(dashboard)/qr-orders/actions", () => ({ updatePrepStatusAction: m.accept }));

import { TableBillModal } from "@/app/pos/TableBillModal";

const qr = (id: string, prepStatus: string) => ({ id, orderNumber: id, prepStatus, total: 40, items: [] });
const bills = (...statuses: string[]) => [
  { tableId: "t", tableNumber: "2", qrOrders: statuses.map((s, i) => qr(`Q${i + 1}`, s)), tickets: [], qrTotal: 40, ticketTotal: 0, grandTotal: 40 },
];
async function open() {
  await act(async () => {
    render(
      <TableBillModal currency="THB" storeName="s" receiptSettings={null} printers={[]} preferredPrinterId={null} initialTableId="t" onClose={vi.fn()} onSettled={vi.fn()} onCheckout={vi.fn()} />,
    );
  });
}

describe("table bill with orders the kitchen has not accepted", () => {
  beforeEach(() => {
    m.list.mockReset();
    m.accept.mockReset().mockResolvedValue({ error: null });
  });

  it("blocks payment, accepts only the waiting orders, then unlocks", async () => {
    m.list.mockResolvedValueOnce({ bills: bills("new", "preparing"), canAcceptOrders: true, error: null }).mockResolvedValue({ bills: bills("preparing", "preparing"), canAcceptOrders: true, error: null });
    await open();
    expect(screen.getByRole("button", { name: "ชำระเงินทั้งโต๊ะ" })).toBeDisabled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "รับออเดอร์ที่ค้าง (1)" })));
    expect(m.accept.mock.calls).toEqual([["Q1", "preparing"]]);
    expect(screen.getByRole("button", { name: "ชำระเงินทั้งโต๊ะ" })).toBeEnabled();
  });

  it("stops at the first failure and says why", async () => {
    m.list.mockResolvedValue({ bills: bills("new", "new"), canAcceptOrders: true, error: null });
    m.accept.mockResolvedValue({ error: "ของไม่พอ" });
    await open();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "รับออเดอร์ที่ค้าง (2)" })));
    expect(m.accept).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/ของไม่พอ/)).toBeVisible();
  });

  it("tells staff without permission who can accept", async () => {
    m.list.mockResolvedValue({ bills: bills("new"), error: null });
    await open();
    expect(screen.queryByRole("button", { name: /รับออเดอร์ที่ค้าง/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ตรวจอีกครั้ง" })).toBeVisible();
  });
});
