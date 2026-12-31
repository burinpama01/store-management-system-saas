// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeLeaveWorked, leaveToItem } from "@/modules/approvals/items";
import { getQrReadiness, type QrReadinessInput } from "@/modules/qr-ordering/readiness";
import { LineAddDialog } from "@/app/onboarding/LineAddDialog";

vi.mock("@/app/(auth)/register/actions", () => ({ registerOwner: vi.fn() }));
const nav = vi.hoisted(() => ({ path: "/catalog", next: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/(dashboard)/setup-step-actions", () => ({ getSetupNextStepAction: nav.next }));

afterEach(cleanup);
const read = (path: string) => readFileSync(path, "utf8");

const ready: QrReadinessInput = {
  planIncludesQr: true,
  qrOrderingEnabled: true,
  activeStations: 1,
  qrProducts: 3,
  qrProductsWithStation: 3,
  usableTables: 2,
  qrOrderingMode: "table_bound",
  tableOpenPolicy: "staff_only",
};
const failing = (input: QrReadinessInput) => getQrReadiness(input).checks.filter((c) => !c.done).map((c) => c.id);

describe("รายการตรวจ QR พร้อมใช้ (SIM-07)", () => {
  it("ครบทุกข้อ = พร้อม", () => {
    expect(getQrReadiness(ready).ready).toBe(true);
    expect(failing(ready)).toEqual([]);
  });
  it.each([
    [{ qrOrderingEnabled: false }, ["enabled"], "/settings/store"],
    [{ planIncludesQr: false }, ["enabled"], "/settings/billing"],
    [{ activeStations: 0, qrProductsWithStation: 0 }, ["station", "product"], "/settings/kitchen"],
    [{ qrProductsWithStation: 0 }, ["product"], "/catalog"],
  ])("%j → ขาด %j และพาไป %s", (patch, missing, href) => {
    const input = { ...ready, ...patch };
    expect(failing(input)).toEqual(missing);
    expect(getQrReadiness(input).checks.find((c) => !c.done)?.href).toBe(href);
  });
  it("ไม่มีโต๊ะที่เปิดใช้ = ยังไม่พร้อม", () => expect(failing({ ...ready, usableTables: 0 })).toEqual(["table"]));
  it("สินค้าบางรายการไม่ผูกครัว = พร้อมใช้ แต่บอกจำนวนที่ลูกค้าไม่เห็น", () => {
    const r = getQrReadiness({ ...ready, qrProducts: 5 });
    expect(r.ready).toBe(true);
    expect(r.checks.find((c) => c.id === "product")?.hint).toContain("อีก 2 รายการ");
  });
  it("วิธีเปิดโต๊ะตรงกับการตั้งค่าของร้าน", () => {
    expect(getQrReadiness(ready).openTableHint).toContain("เปิดโต๊ะที่ POS");
    expect(getQrReadiness({ ...ready, tableOpenPolicy: "customer_self" }).openTableHint).toContain("ระบบเปิดโต๊ะให้เอง");
    expect(getQrReadiness({ ...ready, qrOrderingMode: "session_printed" }).openTableHint).toContain("QR ในหน้านี้ใช้สั่งไม่ได้");
  });
});

describe("หน้าสมัครบอกข้อเสนอตามแคมเปญจริง (FLOW-08)", () => {
  it("เปิด = บอกวันทดลอง, ปิด = บอกว่าต้องเลือกแพ็กเกจ (Free เข้าใช้ระบบไม่ได้)", async () => {
    const { RegisterForm } = await import("@/app/(auth)/register/RegisterForm");
    const { container, rerender } = render(<RegisterForm trialDays={30} />);
    expect(container.textContent).toContain("ทดลอง Enterprise ฟรี 30 วัน");
    expect(container.textContent).not.toContain("แพ็กเกจ Free");
    rerender(<RegisterForm trialDays={null} />);
    expect(container.textContent).toContain("เลือกแพ็กเกจเพื่อเริ่มใช้งาน");
    expect(container.textContent).not.toContain("แพ็กเกจ Free");
    expect(container.textContent).not.toContain("30 วัน");
  });
  it("หน้าสมัครอ่านแคมเปญเดียวกับหน้าแรก และหน้าเข้าสู่ระบบไม่เขียนข้อเสนอตายตัว", () => {
    expect(read("src/app/(auth)/register/page.tsx")).toContain("getFreeTrialCampaign()");
    expect(read("src/app/(auth)/login/page.tsx")).not.toContain("ฟรี 30 วัน");
  });
});

describe("ชวนเพิ่ม LINE ครั้งเดียว (SIM-14)", () => {
  beforeEach(() => localStorage.clear());
  const dialog = (userId = "u1") => <LineAddDialog open userId={userId} addFriendUrl={null} providerReady />;
  it("กดไว้ภายหลังแล้วเปิดหน้าใหม่ไม่เด้งอีก แต่บัญชีอื่นบนเครื่องเดียวกันยังเห็น", () => {
    const first = render(dialog());
    fireEvent.click(screen.getByText("ไว้ภายหลัง"));
    expect(screen.queryByRole("dialog")).toBeNull();
    first.unmount();
    const second = render(dialog());
    expect(screen.queryByRole("dialog")).toBeNull();
    second.unmount();
    render(dialog("u2"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("แถบขั้นต่อไปของร้านใหม่ (FLOW-07)", () => {
  const step = { href: "/catalog", title: "เพิ่มเมนูสินค้า", desc: "สร้างเมนู", position: 2, total: 5 };
  it("อยู่หน้าของขั้นนั้น = มีทางกลับไปดูทุกขั้น; เปลี่ยนหน้าแล้วพาไปขั้นใหม่; ขายแล้ว = หายไป", async () => {
    const { SetupNextStepBar } = await import("@/app/(dashboard)/SetupNextStepBar");
    nav.path = "/catalog";
    const view = render(<SetupNextStepBar step={step} />);
    expect(screen.getByText("ดูทุกขั้น").getAttribute("href")).toBe("/onboarding");
    nav.next.mockResolvedValueOnce({ ...step, href: "/settings/tables", title: "ตั้งค่าโต๊ะ", position: 3 });
    nav.path = "/stock";
    view.rerender(<SetupNextStepBar step={step} />);
    expect(await screen.findByText(/ขั้นที่ 3\/5: ตั้งค่าโต๊ะ/)).toBeTruthy();
    expect(screen.getByText("ไปขั้นต่อไป").getAttribute("href")).toBe("/settings/tables");
    nav.next.mockResolvedValueOnce(null);
    nav.path = "/reports";
    view.rerender(<SetupNextStepBar step={step} />);
    await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });
  it("ร้านที่ยังไม่มีหมวด กดเพิ่มสินค้าแล้วได้ตั้งหมวดก่อน ไม่ติดที่ช่องหมวดว่าง", () => {
    const manager = read("src/app/(dashboard)/catalog/CatalogManager.tsx");
    expect(manager).toContain('mode === "add-product" && categories.length === 0');
    expect(manager).toContain('{mode === "add-product" && !needsFirstCategory && (');
    // บันทึกหมวดแล้วระหว่างรอฟอร์มสินค้า ปุ่มต้องล็อก ไม่สร้างหมวดซ้ำ
    expect(manager).toContain("disabled={saved}");
  });
  it("หน้าเริ่มต้นถามคำถามก่อนรายการขั้นตอน เมื่อยังไม่เคยตอบ", () => {
    const page = read("src/app/onboarding/page.tsx");
    expect(page.indexOf("profile === null ? <div")).toBeGreaterThan(0);
    expect(page.indexOf("profile === null ? <div")).toBeLessThan(page.indexOf("readiness.steps.map"));
  });
});

describe("ขอลาวันที่กำลังทำงาน (FLOW-06)", () => {
  const TZ = "Asia/Bangkok";
  const today = "2026-12-22";
  const request = { userId: "e1", dateFrom: "2026-12-21", dateTo: "2026-12-23" };
  const rec = (date: string, clockOutAt: string | null, userId = "e1") => ({ userId, date, clockInAt: `${date}T02:02:00Z`, clockOutAt });
  it("บอกเวลาเข้างานวันนี้ แยกจากวันก่อน และไม่ปนคนอื่น", () => {
    const worked = describeLeaveWorked(request, [rec(today, null), rec("2026-12-21", "2026-12-21T11:00:00Z"), rec(today, null, "e2")], today, TZ);
    expect(worked?.today).toBe("09:02 ยังไม่ออกงาน");
    expect(worked?.earlier).toContain("09:02–18:00");
    expect(describeLeaveWorked(request, [rec(today, null, "e2"), rec("2026-12-20", null)], today, TZ)).toBeNull();
  });
  it("ผู้อนุมัติเห็นทั้งในรายการและรายละเอียด", () => {
    const item = leaveToItem(
      { ...request, id: "l1", employeeName: "น้องซี", leaveType: "sick", reason: null, hasImage: false, status: "pending", decidedAt: null, decisionNote: null, createdAt: "2026-12-22T05:00:00Z" },
      "boss",
      TZ,
      null,
      { today: "09:02 ยังไม่ออกงาน", earlier: null },
    );
    expect(item.subtitle).toContain("วันนี้เข้างาน 09:02");
    expect(item.fields).toContainEqual({ label: "วันนี้เข้างาน", value: "09:02 ยังไม่ออกงาน" });
  });
});
