// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingNewFeatures } from "@/shared/components/marketing/LandingNewFeatures";
import { LANDING_NEW_FEATURES, landingPlanLabel } from "@/shared/components/marketing/landing-new-features";

vi.stubGlobal("React", React);
afterEach(cleanup);

const items = LANDING_NEW_FEATURES.flatMap((group) => group.items);

describe("ฟีเจอร์ใหม่บนหน้าแรก", () => {
  it("ป้ายแพ็กเกจตรงกับสิทธิ์จริง", () => {
    expect(landingPlanLabel()).toBeNull();
    expect(landingPlanLabel("advancedReports")).toBe("Standard ขึ้นไป");
    expect(landingPlanLabel("byoPaymentGateway")).toBe("Premium ขึ้นไป");
    expect(landingPlanLabel("customerDisplay")).toBe("Enterprise");
    expect(landingPlanLabel("memberPrivileges")).toBe("Enterprise");
  });

  it("ทุกรายการที่มีด่านแพ็กเกจต้องมีป้าย และชื่อไม่ซ้ำ", () => {
    for (const item of items.filter((entry) => entry.requires)) expect(landingPlanLabel(item.requires), item.title).toBeTruthy();
    expect(new Set(items.map((item) => item.title)).size).toBe(items.length);
  });

  it("ระบุเทมเพลตและการตรวจเมนูซ้ำพร้อมด่าน AI", () => {
    const quick = items.find(item => item.title === "เทมเพลตเมนูเริ่มขาย");
    const scan = items.find(item => item.title === "AI สแกนเมนูและตรวจเมนูซ้ำ");
    expect(quick?.detail).toContain("เปอร์เซ็นต์");
    expect(quick?.requires).toBeUndefined();
    expect(scan?.detail).toContain("ข้ามรายการเดิม");
    expect(scan?.requires).toBe("aiVision");
  });

  it("แสดงครบทุกรายการ และไม่โฆษณาของที่ยังไม่ปล่อย", () => {
    const { container } = render(<LandingNewFeatures />);
    for (const item of items) expect(screen.getByRole("heading", { name: item.title })).toBeTruthy();
    expect(container.textContent).not.toMatch(/iPad|iOS|App Store|ใบกำกับภาษี|AI Live|พยากรณ์/);
  });
});
