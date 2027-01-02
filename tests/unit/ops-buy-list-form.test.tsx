// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const submit = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(dashboard)/costing/purchase-actions", () => ({ submitBuyListAction: submit, uploadPurchaseImageAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/(dashboard)/costing/purchases/BillPhotoPicker", () => ({
  BillPhotoPicker: ({ onChange, required }: { onChange: (next: unknown[]) => void; required: boolean }) => (
    <button type="button" onClick={() => onChange([{ id: "photo", preview: "" }])}>
      {required ? "ต้องมีรูป" : "แนบรูป"}
    </button>
  ),
}));
import { BuyList } from "@/app/(dashboard)/ops/BuyList";
import type { BuyItem } from "@/modules/inventory/buy-list";

const milk: BuyItem = { itemId: "i1", ingredientId: "g1", name: "นม", purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000, kind: "main", side: "bar", templateId: "t", qty: 4000, note: null, waitingDays: 1, returned: false };
const cup: BuyItem = { ...milk, itemId: "i2", name: "แก้ว", purchaseUnit: "แถว", usageUnit: "ใบ", usagePerPurchase: 50, qty: 100, kind: "backup", note: "แปะสติกเกอร์", waitingDays: 0, returned: true };
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(ซื้อแล้ว|ตรวจแล้ว)/ });
beforeEach(() => {
  submit.mockReset().mockResolvedValue({ error: null, status: "pending" });
  refresh.mockReset();
});
afterEach(cleanup);

describe("รายการออกไปซื้อบนหน้างานหน้าร้าน", () => {
  it("บอกจำนวน วันที่ค้าง ของสำรอง และบิลที่ไม่ผ่าน · ของที่ซื้อแล้วบอกว่ารออนุมัติ", () => {
    render(<BuyList items={[milk, cup]} bought={[{ ...milk, itemId: "i3", name: "ไข่", approved: false, boughtBy: "me", boughtAt: "", mine: true }]} />);
    expect(screen.getByText("ออกไปซื้อ 2 อย่าง")).toBeTruthy();
    expect(screen.getByText("นม 4 ลิตร")).toBeTruthy();
    expect(screen.getByText("ค้างจากเมื่อวาน")).toBeTruthy();
    expect(screen.getByText(/ของที่สั่งไว้มาไม่ทัน · แปะสติกเกอร์/)).toBeTruthy();
    expect(screen.getByText("บิลก่อนหน้าไม่ผ่าน")).toBeTruthy();
    expect(screen.getByText(/ซื้อแล้ว รออนุมัติ/).textContent).toContain("คุณซื้อ");
  });
  it("ติ๊กสองอย่างเป็นการบันทึกครั้งเดียว · เกิน 100 บาทต้องมีรูปก่อน", async () => {
    render(<BuyList items={[milk, cup]} bought={[]} />);
    screen.getAllByRole("checkbox").forEach((box) => fireEvent.click(box));
    expect(save().disabled).toBe(true);
    type("จ่ายไปกี่บาท นม", "60");
    type("จ่ายไปกี่บาท แก้ว", "40");
    expect(save().disabled).toBe(false);
    type("จ่ายไปกี่บาท แก้ว", "41");
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "ต้องมีรูป" }));
    fireEvent.change(screen.getByLabelText("หน่วย แก้ว"), { target: { value: "usage" } });
    type("จำนวนที่ซื้อจริง แก้ว", "120");
    fireEvent.click(save());
    await screen.findByText("บันทึกแล้ว รอผู้จัดการอนุมัติบิล");
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0][0]).toMatchObject({ pay: "cash", imageIds: ["photo"], lines: [{ itemId: "i1", qty: 4, unit: "purchase", baht: 60 }, { itemId: "i2", qty: 120, unit: "usage", baht: 41 }] });
    expect(refresh).toHaveBeenCalled();
  });
  it("เน็ตหลุดแล้วกดซ้ำใช้เลขคำขอเดิม · แก้ตัวเลขแล้วเป็นคำขอใหม่", async () => {
    submit.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ error: "ลองใหม่" });
    render(<BuyList items={[milk]} bought={[]} />);
    fireEvent.click(screen.getByRole("checkbox"));
    type("จ่ายไปกี่บาท นม", "60");
    fireEvent.click(save());
    await screen.findByText(/ระบบไม่สร้างบิลซ้ำ/);
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await screen.findByText("ลองใหม่");
    await waitFor(() => expect(save().disabled).toBe(false));
    type("จ่ายไปกี่บาท นม", "61");
    fireEvent.click(save());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(3));
    const ids = submit.mock.calls.map(([input]) => input.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
  it("มีข้อควรตรวจ: แสดงก่อน กดยืนยันจึงส่งพร้อมข้อที่ยืนยัน", async () => {
    submit.mockResolvedValueOnce({ error: null, warnings: ["ราคาต่างจากเดิมเกิน 30%"] });
    render(<BuyList items={[milk]} bought={[]} />);
    fireEvent.click(screen.getByRole("checkbox"));
    type("จ่ายไปกี่บาท นม", "60");
    fireEvent.click(save());
    fireEvent.click(await screen.findByRole("button", { name: "ตรวจแล้ว บันทึกเลย" }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][0]).toMatchObject({ confirmedWarnings: ["ราคาต่างจากเดิมเกิน 30%"], requestId: submit.mock.calls[0][0].requestId });
  });
});
