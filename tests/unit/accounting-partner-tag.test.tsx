// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "../setup/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/(dashboard)/accounting/actions", () => ({ createAccountingCategoryAction: vi.fn(), createTransactionAction: vi.fn(), deleteTransactionAction: vi.fn(), getTransactionPhotosAction: vi.fn() }));

import { AccountingManager } from "@/app/(dashboard)/accounting/AccountingManager";
import type { Transaction } from "@/modules/accounting/types";

const tx = (id: string, paymentMethod: "cash" | "transfer", note: string, type: "income" | "expense" = "expense") =>
  ({ id, storeId: "s", organizationId: "o", type, categoryId: "c", categoryName: "ของใช้", amount: 100, paymentMethod, note, date: "2026-12-31", createdByUserId: "u" }) as unknown as Transaction;
const show = (canTagPartner: boolean) =>
  render(
    <AccountingManager
      storeId="s" canAttachBill={false} billsRequired={false} canManage canRecord canViewTotals canViewRent
      initialTransactions={[tx("t1", "transfer", "หุ้นส่วนออก"), tx("t2", "transfer", "ค่าโฆษณา"), tx("t3", "cash", "น้ำแข็ง"), tx("t4", "transfer", "รับโอน", "income")]} totalCount={4}
      photoCounts={{ t1: 2 }} partnerPayers={canTagPartner ? { t1: ["เอ", "บี"] } : {}} canTagPartner={canTagPartner}
      categories={[]} summary={{ totalIncome: 0, totalExpense: 0, netCashflow: 0 } as never} cashBalance={0} today="2026-12-31" dateFrom="2026-12-01" dateTo="2026-12-31" typeFilter="all" page={1}
    />,
  );
const row = (note: string) => within(screen.getByText(note).closest("tr")!);

describe("หน้าบัญชี: ระบุว่าหุ้นส่วนคนไหนจ่าย", () => {
  it("เจ้าของเห็นลิงก์เฉพาะรายจ่ายแบบโอนที่ยังไม่ระบุ และเห็นชื่อคนจ่ายของรายการที่ระบุแล้ว", () => {
    show(true);
    expect(row("หุ้นส่วนออก").getByText("จ่ายโดย เอ, บี")).toBeTruthy();
    expect(row("ค่าโฆษณา").getByText("หุ้นส่วนจ่าย?").getAttribute("href")).toBe("/partners?tag=t2");
    for (const note of ["หุ้นส่วนออก", "น้ำแข็ง", "รับโอน"]) expect(row(note).queryByText("หุ้นส่วนจ่าย?")).toBeNull();
    expect(screen.getByText("เปิดสมุดหุ้นส่วน")).toBeTruthy();
  });
  it("คนที่ดูสมุดหุ้นส่วนไม่ได้ ไม่เห็นคำว่าหุ้นส่วนจากระบบเลย", () => {
    show(false);
    for (const text of ["หุ้นส่วนจ่าย?", "เปิดสมุดหุ้นส่วน", /จ่ายโดย/]) expect(screen.queryByText(text)).toBeNull();
  });
  it("ปุ่มดูรูปใบเสร็จไม่อยู่ในกล่องที่ตัดข้อความ (หมายเหตุยาวเคยดันปุ่มหายจนกดไม่ได้)", () => {
    show(true);
    expect(screen.getByRole("button", { name: "ดูรูป (2)" }).closest(".truncate")).toBeNull();
  });
});
