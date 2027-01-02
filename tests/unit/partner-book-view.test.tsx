// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

const m = vi.hoisted(() => ({
  refresh: vi.fn(),
  purchase: vi.fn(async (input: Record<string, unknown>): Promise<{ error: string | null }> => (void input, { error: null })),
  money: vi.fn(async (input: Record<string, unknown>): Promise<{ error: string | null }> => (void input, { error: null })),
  shares: vi.fn(async (input: Record<string, unknown>): Promise<{ error: string | null }> => (void input, { error: null })),
  voided: vi.fn(async (input: Record<string, unknown>): Promise<{ error: string | null }> => (void input, { error: null })),
  tag: vi.fn(async (input: Record<string, unknown>): Promise<{ error: string | null }> => (void input, { error: null })),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("@/app/(dashboard)/partners/actions", () => ({
  recordPurchaseAction: m.purchase, recordMoneyAction: m.money, setSharesAction: m.shares, voidEntryAction: m.voided, tagExistingAction: m.tag,
  savePartnerAction: vi.fn(), attachReceiptAction: vi.fn(),
}));

import { PartnerBookView } from "@/app/(dashboard)/partners/PartnerBookView";
import { summarizePartners } from "@/modules/partners/ledger";
import type { Partner, PartnerEntry, ShareSet } from "@/modules/partners/types";

const partners: Partner[] = ["เอ", "บี"].map((name, i) => ({ id: `p${i}`, name, userId: null, note: null, isActive: true }));
const shareSets: ShareSet[] = [{ id: "s", effectiveFrom: "2026-12-01", createdAt: "2026-12-01T00:00:00Z", items: [{ partnerId: "p0", percent: 50 }, { partnerId: "p1", percent: 50 }] }];
const totals = [{ partnerId: "p0", invested: 300, withdrawn: 0, lent: 0, repaid: 0 }, { partnerId: "p1", invested: 100, withdrawn: 0, lent: 250, repaid: 0 }];
const entry: PartnerEntry = {
  id: "e1", groupId: "g1", partnerId: "p0", kind: "investment", source: "expense", amount: 300, date: "2026-12-30", description: "แก้ว",
  transactionId: "t1", budgetId: null, createdShopSide: true, throughDrawer: false, voidedAt: null, voidReason: null,
};
const view = (props: Partial<ComponentProps<typeof PartnerBookView>> = {}) =>
  render(
    <PartnerBookView
      canEdit today="2026-12-31" partners={partners} summaries={summarizePartners(partners, totals, shareSets[0])} shareSets={shareSets} entries={[entry]} events={[]}
      page={1} totalPages={1} categories={[{ id: "c1", name: "ของใช้" }]} candidates={[{ id: "t9", side: "expense", label: "ถุง", amount: 120, date: "2026-12-29" }]} initialTagId={null} members={[]} {...props}
    />,
  );
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("หน้าสมุดหุ้นส่วน", () => {
  it("โชว์ทั้ง % ตามเงินจริงและ % ที่ตกลง พร้อมยอดร้านค้างคืน", () => {
    view();
    const row = within(screen.getAllByRole("row").find((r) => within(r).queryByText("บี"))!);
    expect(row.getByText("25%")).toBeTruthy();
    expect(row.getByText("50%")).toBeTruthy();
    expect(row.getByText("250.00")).toBeTruthy();
  });

  it("หุ้นส่วนที่ดูได้อย่างเดียวไม่มีปุ่มแก้ใด ๆ", () => {
    view({ canEdit: false });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText(/เอ · ลงทุน · แก้ว/)).toBeTruthy();
  });

  it("ประวัติบอกว่าใครทำอะไร กับใคร เท่าไร และรายการที่ไม่ได้ใส่คำอธิบายไม่ขึ้นคำซ้ำ", () => {
    const at = "2026-12-31T03:00:00Z";
    const linked = [{ ...partners[0], userId: "u1" }, partners[1]];
    view({
      partners: linked,
      entries: [{ ...entry, kind: "withdrawal", source: "money", description: "ถอน", transactionId: null, createdShopSide: false }],
      events: [
        { id: "1", actorId: "u1", action: "entry_added", createdAt: at, detail: { kind: "withdrawal", partnerId: "p1", total: 300, description: "ถอน" } },
        { id: "2", actorId: "u9", action: "entry_added", createdAt: at, detail: { payers: [{ partnerId: "p0" }, { partnerId: "p1" }], total: 1000, description: "แก้ว" } },
        { id: "3", actorId: null, action: "shares_set", createdAt: at, detail: { effectiveFrom: "2026-12-01", items: shareSets[0].items } },
      ],
    });
    expect(screen.getByText(/ลงรายการ: บี · ถอน · 300.00 บาท \(โดย เอ\)$/)).toBeTruthy();
    expect(screen.getByText(/ลงรายการ: เอ, บี · แก้ว · 1,000.00 บาท$/)).toBeTruthy();
    expect(screen.getByText(/ตั้งเปอร์เซ็นต์: เริ่ม ธันวาคม 2569 เอ 50% · บี 50%$/)).toBeTruthy();
    expect(screen.getByText("เอ · ถอน")).toBeTruthy();
  });

  it("หลายคนจ่าย: ยอดไม่ครบกดบันทึกไม่ได้ ครบแล้วส่งของทุกคน", async () => {
    const user = userEvent.setup();
    view();
    await user.click(button("หุ้นส่วนจ่ายให้ร้าน"));
    await user.type(screen.getByLabelText("ซื้ออะไร หรือจ่ายอะไร"), "แก้ว");
    await user.selectOptions(screen.getByLabelText("หมวดรายจ่าย"), "c1");
    await user.type(screen.getByLabelText("ยอดบิลทั้งหมด (บาท)"), "1000");
    await user.selectOptions(screen.getByLabelText("คนจ่ายที่ 1"), "p0");
    expect((button("บันทึก") as HTMLButtonElement).disabled).toBe(false);
    await user.click(button("มีคนอื่นช่วยจ่าย"));
    await user.type(screen.getByLabelText("ยอดที่คนที่ 1 จ่าย"), "600");
    await user.selectOptions(screen.getByLabelText("คนจ่ายที่ 2"), "p1");
    await user.type(screen.getByLabelText("ยอดที่คนที่ 2 จ่าย"), "300");
    expect(screen.getByText(/ยังขาดอีก 100.00 บาท/)).toBeTruthy();
    expect((button("บันทึก") as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText(/ร้านจ่ายเองด้วย/), "100");
    await user.click(screen.getAllByLabelText(/ให้ร้านคืนเงินทีหลัง/)[1]);
    await user.click(button("บันทึก"));
    await waitFor(() => expect(m.refresh).toHaveBeenCalled());
    expect(m.purchase.mock.calls[0][0]).toMatchObject({
      side: "expense", categoryId: "c1", total: 1000, shopAmount: 100, date: "2026-12-31", lifeMonths: null,
      payers: [{ partnerId: "p0", amount: 600, refund: false }, { partnerId: "p1", amount: 300, refund: true }],
    });
  });

  it("ร้านใหม่ที่ยังไม่มีหมวดรายจ่าย: บอกทางไปเพิ่มหมวดที่หน้าบัญชี", async () => {
    const user = userEvent.setup();
    view({ categories: [] });
    await user.click(button("หุ้นส่วนจ่ายให้ร้าน"));
    expect(screen.getByRole("link", { name: /เพิ่มหมวดหมู่/ }).getAttribute("href")).toBe("/accounting");
  });

  it("บันทึกไม่ผ่านแล้วกดซ้ำ ใช้รหัสคำขอเดิม (ไม่ลงสองครั้ง)", async () => {
    const user = userEvent.setup();
    m.money.mockRejectedValueOnce(new Error("network"));
    view();
    await user.click(button("เงินเข้า ถอน จ่ายคืน"));
    await user.selectOptions(screen.getByLabelText("หุ้นส่วน"), "p0");
    await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "500");
    await user.click(button("บันทึก"));
    expect((await screen.findByRole("alert")).textContent).toContain("จะไม่ซ้ำ");
    await user.click(button("บันทึก"));
    await waitFor(() => expect(m.refresh).toHaveBeenCalled());
    expect(m.money).toHaveBeenCalledTimes(2);
    expect(m.money.mock.calls[0][0].id).toBe(m.money.mock.calls[1][0].id);
  });

  it("เปอร์เซ็นต์ไม่ครบ 100 กดบันทึกไม่ได้ และชุดใหม่เริ่มเดือนหน้าเป็นค่าเริ่มต้น", async () => {
    const user = userEvent.setup();
    view();
    await user.click(button("ตั้งเปอร์เซ็นต์"));
    const first = screen.getByLabelText("เอ (%)");
    await user.clear(first);
    await user.type(first, "60");
    expect((button("บันทึก") as HTMLButtonElement).disabled).toBe(true);
    const second = screen.getByLabelText("บี (%)");
    await user.clear(second);
    await user.type(second, "40");
    await user.click(button("บันทึก"));
    await waitFor(() => expect(m.shares).toHaveBeenCalled());
    expect(m.shares.mock.calls[0][0]).toMatchObject({ month: "2027-01", items: [{ partnerId: "p0", percent: 60 }, { partnerId: "p1", percent: 40 }] });
  });

  it("มาจากหน้าบัญชี: เปิดระบุคนจ่ายของรายการนั้นทันที", async () => {
    const user = userEvent.setup();
    view({ initialTagId: "t9" });
    await user.selectOptions(screen.getByLabelText("คนจ่ายที่ 1"), "p1");
    await user.click(button("บันทึก"));
    await waitFor(() => expect(m.tag).toHaveBeenCalled());
    expect(m.tag.mock.calls[0][0]).toMatchObject({ targetId: "t9", side: "expense", total: 120, payers: [{ partnerId: "p1", amount: 120, refund: false }] });
  });

  it("ยกเลิกต้องใส่เหตุผล และเลือกได้ว่าเก็บรายการฝั่งร้านไว้", async () => {
    const user = userEvent.setup();
    view();
    await user.click(button("ยกเลิก"));
    expect((button("ยกเลิกรายการนี้") as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByLabelText(/ผิดแค่คนจ่าย/));
    await user.type(screen.getByLabelText(/เหตุผล/), "ผิดคน");
    await user.click(button("ยกเลิกรายการนี้"));
    await waitFor(() => expect(m.voided).toHaveBeenCalledWith({ groupId: "g1", reason: "ผิดคน", removeShopSide: false }));
  });
});
