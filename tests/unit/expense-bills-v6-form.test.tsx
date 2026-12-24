// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
const fix = vi.hoisted(() => vi.fn());
const bulk = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/(dashboard)/costing/purchase-actions", () => ({
  postPurchaseBillAction: post,
  fixPurchaseBillLineAction: fix,
  approvePurchaseBillsAction: bulk,
}));
import { SubmitBillForm } from "@/app/(dashboard)/purchase-bills/SubmitBillForm";
import { PurchaseBillsManager } from "@/app/(dashboard)/costing/purchases/PurchaseBillsManager";
import type { InventoryItem } from "@/modules/inventory/types";
import type { PurchaseBill } from "@/modules/purchasing/types";

const MILK = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  post.mockReset();
  fix.mockReset().mockResolvedValue({ error: null });
  bulk.mockReset().mockResolvedValue({ error: null, approved: 2, failed: [] });
});
afterEach(cleanup);

const form = () =>
  render(
    <SubmitBillForm
      ingredients={[{ id: MILK, name: "นม", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000 }]}
      categories={[]}
      remembered={[{ supplierName: "แม็คโคร", rawName: "MILK A", ingredientId: MILK, categoryId: null, packSize: 12, billUnit: "ลัง" }]}
      stockOn={false}
      expenseMode
      myBills={[]}
      role="cashier"
    />,
  );
/** ปุ่มถูกปิดระหว่างบันทึก — รอให้กดได้ก่อน */
const click = async (name: string, index = 0) => {
  await waitFor(() => expect(screen.getAllByRole<HTMLButtonElement>("button", { name })[index].disabled).toBe(false));
  fireEvent.click(screen.getAllByRole("button", { name })[index]);
};
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("ฟอร์มส่งบิล (v6)", () => {
  it("จำขนาดบรรจุของผู้ขาย · มีข้อเตือนต้องกดยืนยันก่อน และยืนยันเฉพาะข้อที่เห็น", async () => {
    post.mockResolvedValueOnce({ error: null, warnings: ["มีบิลวันที่และยอดเดียวกันในระบบแล้ว"] }).mockResolvedValueOnce({ error: null, status: "pending" });
    form();
    type(/ซื้อจาก/, "แม็คโคร");
    type("ชื่อของ", "milk a");
    fireEvent.blur(screen.getByLabelText("ชื่อของ"));
    expect(screen.getByLabelText<HTMLInputElement>(/ขนาดบรรจุ/).value).toBe("12");
    type("ยอดเงิน", "90");
    fireEvent.click(screen.getByRole("button", { name: "ส่งให้อนุมัติ" }));
    await screen.findByText("มีบิลวันที่และยอดเดียวกันในระบบแล้ว");
    expect(post.mock.calls[0][1]).toEqual([]);
    expect(post.mock.calls[0][0].lines[0]).toMatchObject({ ingredientId: MILK, qty: 12, billQty: 1, packSize: 12, lineTotal: 90 });
    await click("ตรวจแล้ว บันทึกเลย");
    await screen.findByText(/รออนุมัติ$/);
    expect(post.mock.calls[1][1]).toEqual(["มีบิลวันที่และยอดเดียวกันในระบบแล้ว"]);
  });

  it("เกิน 100 บาทไม่มีรูป ส่งไม่ได้ · ชื่อจากผู้ขายใหม่ต้องกดถูกต้องก่อน", async () => {
    post.mockResolvedValue({ error: null, status: "pending" });
    form();
    type(/ซื้อจาก/, "โลตัส");
    type("ชื่อของ", "milk a");
    fireEvent.blur(screen.getByLabelText("ชื่อของ"));
    type("ยอดเงิน", "101");
    fireEvent.click(screen.getByRole("button", { name: "ส่งให้อนุมัติ" }));
    expect(screen.getByRole("status").textContent).toContain("เกิน 100 บาทต้องแนบรูป");
    type("ยอดเงิน", "50");
    fireEvent.click(screen.getByRole("button", { name: "ส่งให้อนุมัติ" }));
    expect(screen.getByRole("status").textContent).toContain("ถูกต้อง");
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "ถูกต้อง" }));
    fireEvent.click(screen.getByRole("button", { name: "ส่งให้อนุมัติ" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  });
});

describe("หน้าอนุมัติ (v6)", () => {
  const item = { ingredientId: MILK, name: "นม", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000, purchasePrice: 50, isActive: true, onHand: null } as InventoryItem;
  const bill = (id: string, qty: number): PurchaseBill =>
    ({
      id, supplierId: null, supplierName: `ร้าน ${id}`, billNo: null, billDate: "2026-12-24", evidenceKind: "receipt", subtotal: 600, discount: 0, vatAmount: 0, total: 600,
      paymentStatus: "paid", paymentMethod: "cash", dueDate: null, status: "pending", source: "manual", note: null, postedBy: "c", postedByName: "แคชเชียร์", approvedBy: null,
      rejectReason: null, voidReason: null, postedAt: "", paidAmount: 600, recoveredAmount: 0, images: [],
      lines: [{ id: `line-${id}`, lineNo: 1, ingredientId: MILK, expenseCategoryId: null, rawName: "MILK A", qty, unitLabel: "ลิตร", unitPrice: 600 / qty, lineTotal: 600, billQty: 1, billUnit: "ลัง", packSize: qty }],
    }) as PurchaseBill;
  it("อนุมัติรวมข้ามบิลที่ราคากระโดด และแก้ขนาดบรรจุก่อนอนุมัติได้", async () => {
    render(
      <PurchaseBillsManager bills={[bill("a", 12), bill("b", 12), bill("wrong", 1)]} items={[item]} suppliers={[]} categories={[]} remembered={[]} vatRegistered={false}
        enabled stockOn={false} expenseMode canEdit role="owner" userId="o" />,
    );
    expect(screen.getAllByText(/ต่างเกิน 30%/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "อนุมัติที่ราคาปกติ (2)" }));
    fireEvent.click(await screen.findByRole("button", { name: "อนุมัติทั้งหมด" }));
    await waitFor(() => expect(bulk).toHaveBeenCalledWith(["a", "b"]));
    await click("แก้", 2);
    type("ขนาดบรรจุที่ถูกต้อง", "12");
    fireEvent.click(screen.getByRole("button", { name: "บันทึกที่แก้" }));
    await waitFor(() => expect(fix).toHaveBeenCalledWith("line-wrong", MILK, 12));
  });
});
