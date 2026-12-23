// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";
import { CashSessionPanel } from "@/app/pos/CashSessionPanel";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  signOut: vi.fn(),
  open: vi.fn(),
  close: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock("@/app/(dashboard)/actions", () => ({ signOut: mocks.signOut }));
vi.mock("@/app/pos/cash-actions", () => ({
  openCashSessionAction: mocks.open,
  closeCashSessionAction: mocks.close,
  codCashCloseStateAction: async () => ({ mode: "warn", items: [], error: null }),
  settleCodCashAction: vi.fn(),
  settleRiderCodCashAction: vi.fn(),
}));
vi.mock("@/app/(dashboard)/consignment/operations-actions", () => ({
  getDailyCloseConsignmentAction: async () => ({ data: null, error: null }),
  settleAtDailyCloseAction: vi.fn(),
}));

function panel(exitHref: string | null = "/dashboard", forceOpenPrompt = true) {
  return render(
    <CashSessionPanel
      session={null}
      cashSalesPreview={0}
      cashMovementPreview={0}
      currency="THB"
      forceOpenPrompt={forceOpenPrompt}
      exitHref={exitHref}
    />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.open.mockResolvedValue({ error: null });
  mocks.signOut.mockResolvedValue(undefined);
});

describe("CashSessionPanel exit from forced opening prompt", () => {
  it.each(["/dashboard", "/attendance"])("returns to the permitted route %s without opening a session", (href) => {
    panel(href);
    fireEvent.click(screen.getByRole("button", { name: "กลับจาก POS" }));
    expect(mocks.push).toHaveBeenCalledWith(href);
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.close).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    // Navigation leaves the guard intact until the destination mounts.
    expect(screen.getByRole("heading", { name: "เปิดรอบเงินสด" })).toBeVisible();
  });

  it("offers the existing sign-out action when there is no permitted exit route", async () => {
    panel(null);
    expect(screen.queryByRole("button", { name: "กลับจาก POS" })).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "ออกจากระบบ" })));
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it.each(["/dashboard", null])("blocks exit while opening a session with exit route %s", async (href) => {
    let finish!: (value: { error: string }) => void;
    mocks.open.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    panel(href);
    fireEvent.change(screen.getByRole("spinbutton", { name: "เงินเปิดร้าน" }), { target: { value: "100" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "เปิดรอบ" })));
    const exit = screen.getByRole("button", { name: href ? "กลับจาก POS" : "ออกจากระบบ" });
    expect(exit).toBeDisabled();
    fireEvent.click(exit);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    await act(async () => finish({ error: "เปิดรอบไม่สำเร็จ" }));
    expect(exit).toBeEnabled();
    expect(screen.getByText("เปิดรอบไม่สำเร็จ")).toBeVisible();
  });

  it("keeps ordinary cancellation local to an optional opening prompt", () => {
    panel("/dashboard", false);
    fireEvent.click(screen.getByRole("button", { name: "เปิดรอบเงินสด" }));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("heading", { name: "เปิดรอบเงินสด" })).not.toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("still opens a valid cash session and refreshes after success", async () => {
    panel();
    fireEvent.change(screen.getByRole("spinbutton", { name: "เงินเปิดร้าน" }), { target: { value: "100" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "เปิดรอบ" })));
    expect(mocks.open).toHaveBeenCalledWith(100, "");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "เปิดรอบเงินสด" })).not.toBeInTheDocument();
  });
});

describe("CashSessionPanel closing with a variance", () => {
  const session = { id: "s1", openedAt: "2026-12-22T02:00:00.000Z", openingFloat: 500 } as never;
  function openClose(counted: string) {
    render(
      <CashSessionPanel session={session} cashSalesPreview={300} cashMovementPreview={300} currency="THB" forceOpenPrompt={false} exitHref={null} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ปิดรอบเงินสด" }));
    fireEvent.change(screen.getByLabelText("เงินที่นับได้จริง"), { target: { value: counted } });
  }
  const press = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

  beforeEach(() => mocks.close.mockResolvedValue({ error: "หยุดไว้ก่อน", session: null }));

  it("closes straight away when the count matches", async () => {
    openClose("800");
    await press("ปิดรอบ");
    expect(mocks.close).toHaveBeenCalledWith("s1", 800, "");
  });

  it("asks before closing a small variance and lets staff recount", async () => {
    openClose("790");
    await press("ปิดรอบ");
    expect(mocks.close).not.toHaveBeenCalled();
    expect(screen.getByText("เงินขาด")).toBeVisible();
    await press("กลับไปนับใหม่");
    expect(screen.getByLabelText("เงินที่นับได้จริง")).toHaveValue(790);
    await press("ปิดรอบ");
    await press("ยืนยันปิดรอบ");
    expect(mocks.close).toHaveBeenCalledWith("s1", 790, "");
  });

  it("requires a note from a 100 baht variance", async () => {
    openClose("8000");
    await press("ปิดรอบ");
    expect(screen.getByRole("button", { name: "ยืนยันปิดรอบ" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("หมายเหตุ (ต้องกรอก)"), { target: { value: "ลืมถอนเงิน" } });
    await press("ยืนยันปิดรอบ");
    expect(mocks.close).toHaveBeenCalledWith("s1", 8000, "ลืมถอนเงิน");
  });
});
