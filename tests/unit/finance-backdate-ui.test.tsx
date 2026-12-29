// @vitest-environment jsdom
import "../setup/react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
const m=vi.hoisted(()=>({decide:vi.fn(),refresh:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>({refresh:m.refresh})}));
vi.mock("@/app/(dashboard)/accounting/actions",()=>({decideFinanceBackdateAction:m.decide}));
import { FinanceBackdatePanel } from "@/app/(dashboard)/accounting/FinanceBackdatePanel";
import type { FinanceBackdateRequest } from "@/modules/accounting/backdate-requests";
const row:FinanceBackdateRequest={id:"req",requested_by:"employee",type:"expense",category_id:"cat",category_name:"วัตถุดิบ",date:"2026-12-24",amount:80,payment_method:"cash",note:"น้ำแข็ง",reason:"ลืมลงบัญชี",status:"pending",decision_note:null,created_at:"2026-12-29T06:00:00Z"};
beforeEach(()=>{m.decide.mockReset();m.refresh.mockReset();m.decide.mockResolvedValue({error:null});});
describe("finance backdate review panel",()=>{
  it("requester sees pending but cannot approve",()=>{
    render(<FinanceBackdatePanel rows={[row]} error={null} canApprove={false}/>);
    expect(screen.getByText(/รออนุมัติ — ยังไม่ลงบัญชี/)).toBeTruthy();
    expect(screen.queryByRole("button",{name:"อนุมัติ"})).toBeNull();
  });
  it("owner explicitly confirms before calling approval",async()=>{
    render(<FinanceBackdatePanel rows={[row]} error={null} canApprove/>);
    fireEvent.click(screen.getByRole("button",{name:"อนุมัติ"}));
    expect(m.decide).not.toHaveBeenCalled();
    expect((screen.getByRole("button",{name:"ยืนยัน"}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio",{name:/เงินสดไปแล้วในอดีต/}));
    fireEvent.click(screen.getByRole("button",{name:"ยืนยัน"}));
    await waitFor(()=>expect(m.decide).toHaveBeenCalledWith("req","approve","","historical"));
    await waitFor(()=>expect(m.refresh).toHaveBeenCalledTimes(1));
  });
  it("rejection offers a decision note and does not autoapprove",async()=>{
    render(<FinanceBackdatePanel rows={[row]} error={null} canApprove/>);
    fireEvent.click(screen.getByRole("button",{name:"ปฏิเสธ"}));
    fireEvent.change(screen.getByPlaceholderText("หมายเหตุผู้อนุมัติ (ไม่บังคับ)"),{target:{value:"ตรวจแล้วไม่ตรง"}});
    fireEvent.click(screen.getByRole("button",{name:"ยืนยัน"}));
    await waitFor(()=>expect(m.decide).toHaveBeenCalledWith("req","reject","ตรวจแล้วไม่ตรง",undefined));
  });
});
