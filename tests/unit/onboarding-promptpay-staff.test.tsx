// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaffSetupSection } from "@/app/onboarding/StaffSetupSection";
import { SetupProfileForm } from "@/app/onboarding/SetupProfileForm";
import { getStaffSetupSnapshot, hasQrPayment } from "@/modules/onboarding/repository";
import { getStaffSetup, hasPaySet } from "@/modules/onboarding/staff-setup";
import { getStepCopy } from "@/modules/onboarding/step-copy";

const h = vi.hoisted(() => ({ db: vi.fn(), ops: vi.fn(), save: vi.fn() }));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: h.db, createSupabaseServiceClient: h.db }));
vi.mock("@/modules/operations/repository", () => ({ isOperationsEnabled: h.ops }));
vi.mock("@/app/onboarding/actions", () => ({ saveSetupProfileAction: h.save }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const read = (path: string) => readFileSync(path, "utf8");
type Reply = { data?: unknown; error?: { message: string } | null; count?: number };

/** ฐานข้อมูลจำลอง: จำตัวกรองทุกตัวที่ใช้กับแต่ละตาราง */
function fakeDb(replies: Record<string, Reply>) {
  const filters: Record<string, unknown[][]> = {};
  const from = (table: string) => {
    filters[table] = [];
    const reply = { data: null, error: null, ...replies[table] };
    const query: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(reply).then(resolve),
      maybeSingle: async () => reply,
    };
    for (const method of ["select", "eq", "in", "is", "not"]) {
      query[method] = (...args: unknown[]) => {
        filters[table].push([method, ...args]);
        return query;
      };
    }
    return query;
  };
  return { client: { from } as never, filters };
}

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

describe("ขั้นพร้อมเพย์: ร้านรับเงินด้วย QR ได้หรือยัง", () => {
  it("มีเลขพร้อมเพย์ = พร้อม และไม่ต้องถาม Beam ต่อ", async () => {
    const { client, filters } = fakeDb({ receipt_settings: { data: { promptpay_id: "0800000000" } } });
    expect(await hasQrPayment(client, "s1", "o1")).toBe(true);
    expect(filters.receipt_settings).toContainEqual(["eq", "store_id", "s1"]);
    expect(filters.receipt_settings).toContainEqual(["eq", "organization_id", "o1"]);
    expect(filters.payment_provider_configs).toBeUndefined();
  });

  it.each([[null], [{ promptpay_id: null }], [{ promptpay_id: "  " }]])("ไม่มีเลข (%j) และไม่ได้เปิด Beam = ยังไม่พร้อม", async (data) => {
    const { client } = fakeDb({ receipt_settings: { data }, payment_provider_configs: { count: 0 } });
    expect(await hasQrPayment(client, "s1", "o1")).toBe(false);
  });

  it("ร้านที่ใช้ Beam อย่างเดียวไม่ติดขั้นนี้ และนับเฉพาะ Beam ที่เปิดอยู่ของร้านตัวเอง", async () => {
    const { client, filters } = fakeDb({ payment_provider_configs: { count: 1 } });
    expect(await hasQrPayment(client, "s1", "o1")).toBe(true);
    expect(filters.payment_provider_configs).toEqual(
      expect.arrayContaining([
        ["eq", "store_id", "s1"],
        ["eq", "organization_id", "o1"],
        ["eq", "provider_key", "beam"],
        ["eq", "is_enabled", true],
        ["is", "disabled_at", null],
      ]),
    );
  });

  it("อ่านไม่ได้ = โยน error ไม่ใช่ตอบว่ายังไม่ได้ตั้ง", async () => {
    const receipt = fakeDb({ receipt_settings: { error: { message: "boom" } } });
    await expect(hasQrPayment(receipt.client, "s1", "o1")).rejects.toThrow("boom");
    const beam = fakeDb({ payment_provider_configs: { error: { message: "beam down" } } });
    await expect(hasQrPayment(beam.client, "s1", "o1")).rejects.toThrow("beam down");
  });

  it("พาไปหน้าที่กรอกเลขได้จริง และใช้ชื่อเมนูเดียวกับแท็บตั้งค่า", () => {
    const copy = getStepCopy("promptpay", null);
    expect(copy.href).toBe("/settings/receipt");
    expect(read("src/app/(dashboard)/settings/settings-tabs.ts")).toContain('href: "/settings/receipt", label: "เครื่องพิมพ์"');
    expect(read("src/app/(dashboard)/settings/receipt/ReceiptSettingsForm.tsx")).toContain("หมายเลข PromptPay");
    expect(copy.nudge).toContain("ตั้งค่า > เครื่องพิมพ์");
    for (const file of ["src/app/pos/PosTerminal.tsx", "src/app/pos/TableBillModal.tsx"]) {
      expect(read(file)).not.toContain("ตั้งค่า › ใบเสร็จ");
    }
  });

  it("cron ถามเฉพาะร้านที่ยังไม่เคยขาย และอ่านไม่ได้ = ไม่เตือน", () => {
    const cron = read("src/app/api/notifications/cron/activation/route.ts");
    expect(cron).toContain("paidOrders > 0 || (await hasQrPayment(supabase, store.id, store.organization_id).catch(() => true))");
  });
});

describe("ขั้นของพนักงาน", () => {
  const status = (s: Parameters<typeof getStaffSetup>[0]) => getStaffSetup(s).steps.map((step) => step.status);

  it("เริ่มจากศูนย์ แล้วเสร็จทีละขั้นตามข้อมูลจริง", () => {
    expect(status({ staff: 0, staffWithPay: 0, checklistEnabled: false })).toEqual(["pending", "pending", "pending"]);
    expect(status({ staff: 2, staffWithPay: 1, checklistEnabled: false })).toEqual(["complete", "pending", "pending"]);
    expect(status({ staff: 2, staffWithPay: 2, checklistEnabled: true })).toEqual(["complete", "complete", "complete"]);
    expect(getStaffSetup({ staff: 2, staffWithPay: 1, checklistEnabled: false }).steps[1].desc).toContain("1 จาก 2 คน");
  });

  it("ค่าจ้างนับเฉพาะช่องของประเภทที่เลือก และ 0 = ยังไม่ได้ตั้ง", () => {
    const zero = { monthly_salary: 0, daily_rate: 0, hourly_rate: 0 };
    expect(hasPaySet({ ...zero, pay_type: "daily", daily_rate: 400 })).toBe(true);
    expect(hasPaySet({ ...zero, pay_type: "monthly", daily_rate: 400 })).toBe(false);
    expect(hasPaySet({ ...zero, pay_type: "hourly" })).toBe(false);
  });

  it("นับเฉพาะสาขานี้ ไม่นับเจ้าของ และไม่ส่งค่าจ้างออกไป", async () => {
    const { client, filters } = fakeDb({
      memberships: { data: [{ user_id: "a" }, { user_id: "b" }] },
      employee_profiles: {
        data: [
          { user_id: "a", pay_type: "daily", monthly_salary: 0, daily_rate: 400, hourly_rate: 0 },
          { user_id: "owner", pay_type: "monthly", monthly_salary: 1, daily_rate: 0, hourly_rate: 0 },
        ],
      },
    });
    h.db.mockResolvedValue(client);
    h.ops.mockResolvedValue(true);
    expect(await getStaffSetupSnapshot("s1", "o1")).toEqual({
      data: { staff: 2, staffWithPay: 1, checklistEnabled: true },
      error: null,
    });
    for (const table of ["memberships", "employee_profiles"]) {
      expect(filters[table]).toContainEqual(["eq", "store_id", "s1"]);
      expect(filters[table]).toContainEqual(["eq", "organization_id", "o1"]);
    }
    expect(filters.memberships).toContainEqual(["in", "role", ["admin", "manager", "cashier", "staff"]]);
  });

  it("อ่านไม่ได้ = คืน error ไม่ใช่บอกว่าไม่มีพนักงาน", async () => {
    h.db.mockResolvedValue(fakeDb({ memberships: { error: { message: "denied" } } }).client);
    h.ops.mockResolvedValue(false);
    expect(await getStaffSetupSnapshot("s1", "o1")).toEqual({ data: null, error: "denied" });
  });

  it("หน้าจอแสดงครบ 3 ขั้นพร้อมลิงก์ และบอกทางเมื่ออ่านไม่ได้", () => {
    const view = render(<StaffSetupSection setup={getStaffSetup({ staff: 1, staffWithPay: 0, checklistEnabled: false })} />);
    expect(screen.getByRole("heading").textContent).toContain("1/3");
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/staff", "/staff", "/settings/operations"]);
    view.rerender(<StaffSetupSection setup={null} />);
    expect(screen.getByText(/โหลดสถานะพนักงานไม่สำเร็จ/)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/staff");
  });

  it("แสดงเฉพาะร้านที่ตอบว่ามีพนักงานและคนที่เพิ่มพนักงานได้ และลิงก์พาไปหน้าที่มีปุ่มเพิ่มจริง", () => {
    const page = read("src/app/onboarding/page.tsx");
    expect(page).toContain('resolved.can("users.manage") && resolved.can("attendance.manage")');
    expect(page).toContain("profile?.hasStaff && canAddStaff ?");
    expect(page).not.toContain('href="/settings/team"');
    expect(read("src/app/(dashboard)/staff/StaffManager.tsx")).toContain("เพิ่มพนักงานใหม่");
    expect(read("src/app/(dashboard)/settings/team/TeamSettings.tsx")).toContain('href="/staff"');
  });
});

describe("แบบคำถาม 5 ข้อ", () => {
  const initial = { businessMode: "" as const, usesTables: true, needsPrinting: true, takesPromptPay: true, hasStaff: false, hasProfile: false };

  it("บันทึกคำตอบพร้อมเพย์และพนักงานไปด้วย และเปลี่ยนประเภทร้านไม่ทับสองข้อนี้", async () => {
    h.save.mockResolvedValue({ ok: true, error: null });
    render(<SetupProfileForm canManage initial={initial} />);
    fireEvent.click(screen.getByText("มีพนักงาน"));
    fireEvent.click(screen.getByText("ไม่รับ (เช่น เงินสดอย่างเดียว)"));
    fireEvent.click(screen.getByText("ร้านขายของ/ขายส่ง"));
    fireEvent.click(screen.getByText("บันทึกคำตอบ"));
    await vi.waitFor(() =>
      expect(h.save).toHaveBeenCalledWith({
        businessMode: "retail",
        usesTables: false,
        needsPrinting: true,
        takesPromptPay: false,
        hasStaff: true,
      }),
    );
  });
});
