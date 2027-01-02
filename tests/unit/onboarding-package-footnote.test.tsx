// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPackageStatus, SetupFootnote } from "@/app/onboarding/SetupFootnote";
import { DEFAULT_BILLING_STATE, type BillingState } from "@/modules/billing/types";

vi.stubGlobal("React", React);
afterEach(cleanup);

const NOW = new Date("2027-01-02T00:00:00Z");
const state = (over: Partial<BillingState>): BillingState => ({
  ...DEFAULT_BILLING_STATE,
  plan: "premium",
  currentPeriodEnd: "2027-02-01T00:00:00Z",
  ...over,
});

describe("ข้อความแพ็กเกจท้ายขั้นเตรียมร้าน", () => {
  it("สถานะตรงกับด่านแพ็กเกจจริง", () => {
    expect(getPackageStatus(null, false, NOW)).toBe("none");
    expect(getPackageStatus(DEFAULT_BILLING_STATE, false, NOW)).toBe("none");
    expect(getPackageStatus(state({ currentPeriodEnd: "2027-01-01T00:00:00Z" }), false, NOW)).toBe("none");
    expect(getPackageStatus(state({}), false, NOW)).toBe("active");
    expect(getPackageStatus(state({ plan: "enterprise", status: "trialing", promoTrial: true }), false, NOW)).toBe("trial");
    expect(
      getPackageStatus(
        state({ plan: "enterprise", status: "trialing", promoTrial: true, currentPeriodEnd: "2027-01-01T00:00:00Z" }),
        false,
        NOW,
      ),
    ).toBe("none");
    expect(getPackageStatus(null, true, NOW)).toBe("active");
  });

  it("ไม่มีแพ็กเกจ: บอกว่าต้องเลือกก่อน และไม่พาไปหน้าพนักงานที่ยังเปิดไม่ได้", () => {
    const { container } = render(<SetupFootnote status="none" canAddStaff />);
    expect(container.textContent).toContain("ต้องเลือกแพ็กเกจก่อน");
    expect(screen.queryByRole("link", { name: "พนักงาน" })).toBeNull();
    expect(screen.getByRole("link", { name: "แพ็กเกจ" }).getAttribute("href")).toBe("/settings/billing");
  });

  it("มีสิทธิ์ใช้งานอยู่: เพิ่มพนักงานภายหลังได้ และไม่บอกว่าเลือกแพ็กเกจเมื่อไรก็ได้", () => {
    for (const status of ["trial", "active"] as const) {
      const { container } = render(<SetupFootnote status={status} canAddStaff />);
      expect(screen.getByRole("link", { name: "พนักงาน" }).getAttribute("href")).toBe("/staff");
      expect(container.textContent).not.toContain("แพ็กเกจทำภายหลังได้");
      expect(container.textContent?.includes("ก่อนหมดช่วงทดลอง")).toBe(status === "trial");
      cleanup();
    }
  });

  it("หน้า /onboarding อ่านสถานะแพ็กเกจจริงและไม่มีข้อความเดิม", () => {
    const page = readFileSync(join(process.cwd(), "src/app/onboarding/page.tsx"), "utf8");
    expect(page).toContain("getPackageStatus(await getOrganizationBillingState(ctx.organizationId)");
    expect(page).not.toContain("เลือกแพ็กเกจทำภายหลังได้");
  });
});
