// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LAUNCHER_VERSION } from "@/modules/launcher/version";

vi.mock("@/app/(dashboard)/settings/receipt/print-mode-actions", () => ({
  savePrintModeAction: vi.fn(),
}));
import { PrintModeCard } from "@/app/(dashboard)/settings/receipt/PrintModeCard";

vi.stubGlobal("React", React);
afterEach(cleanup);

describe("ดาวน์โหลดโปรแกรมในการตั้งค่าเครื่องพิมพ์", () => {
  it.each(["direct", "hub"] as const)("คงลิงก์โปรแกรมพิมพ์ตรงและตัวช่วยเดิมในโหมด %s", (mode) => {
    render(<PrintModeCard mode={mode} canEdit />);
    const helper = screen.getByRole("link", { name: `ดาวน์โหลดตัวช่วยติดตั้งบน Windows (v${LAUNCHER_VERSION})` });
    const direct = screen.getByRole("link", { name: "ดาวน์โหลดโปรแกรม StoreOS POS สำหรับ Windows" });
    expect(helper.getAttribute("href")).toBe("/download/windows-launcher");
    expect(direct.getAttribute("href")).toBe("/download/pos-launcher");
    expect(screen.getByText("สำหรับเครื่องที่ยังใช้ StoreOS Launcher หรือ Print Hub เดิม ไม่จำเป็นสำหรับร้านที่ใช้โปรแกรม StoreOS POS พิมพ์ตรง")).toBeTruthy();
  });
});
