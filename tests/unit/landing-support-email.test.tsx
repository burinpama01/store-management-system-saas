// @vitest-environment jsdom
import React from "react";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketingFooter } from "@/shared/components/marketing/MarketingShell";

vi.stubGlobal("React", React);
afterEach(cleanup);

describe("อีเมลติดต่อท้ายหน้าแรก", () => {
  it("แสดงอีเมลและกดแล้วเปิดแอปเมล", () => {
    render(<MarketingFooter showSupportEmail />);
    const link = screen.getByRole("link", { name: /support@burindev\.com/ });
    expect(link.getAttribute("href")).toBe("mailto:support@burindev.com");
    expect(screen.getByRole("link", { name: "นโยบายความเป็นส่วนตัว" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "ข้อกำหนดการใช้บริการ" })).toBeTruthy();
  });

  it("หน้าแรกเปิดใช้อีเมลติดต่อ", () => {
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("<MarketingFooter showSupportEmail />");
  });

  it("หน้าอื่นที่ใช้ท้ายหน้าร่วมกันไม่เปลี่ยน", () => {
    render(<MarketingFooter />);
    expect(screen.queryByText(/support@burindev\.com/)).toBeNull();
  });
});
