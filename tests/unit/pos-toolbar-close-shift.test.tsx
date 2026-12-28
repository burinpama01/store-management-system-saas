// @vitest-environment jsdom
// ปุ่ม "ปิดรอบเงินสด" ต้องกดถึงเสมอบนจอโน้ตบุ๊ก
//
// อาการเดิม (StoreOS POS บน Windows, 1366px): ป้ายสแตนด์บายเสียงของ Launcher ทำให้กลุ่มปุ่มเสียง
// กว้าง ~811px ช่องปุ่มหน้าขายเหลือ ~201px และเป็น justify-end + overflow-x-auto ปุ่มปิดรอบ
// จึงล้นไปทางซ้ายซึ่งเลื่อนไปหาไม่ได้. jsdom ไม่คำนวณ layout จึงยึดสัญญาของคลาสที่ทำให้ไม่ล้น
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "../setup/react";
import { POS_TOPBAR_ACTIONS_ID } from "@/modules/pos/topbar-slot";
import { UnifiedPosWorkspace } from "@/app/pos/unified/UnifiedPosWorkspace";
import { ConnectionBadge } from "@/shared/components/ConnectionBadge";
import { VoiceStandbyControl } from "@/shared/components/VoiceStandbyControl";

vi.mock("@/app/pos/floor-plan-pos-actions",()=>({loadPosFloorPlanAction:vi.fn().mockResolvedValue({ok:false,error:"ยังไม่มีผัง"})}));
vi.mock("@/app/pos/unified/KitchenQueuePanel", () => ({ KitchenQueuePanel: () => null }));
vi.mock("@/app/pos/unified/BillsPanel", () => ({ BillsPanel: () => null }));
vi.mock("@/modules/printing/PrintQueueAlert", () => ({ PrintQueueAlert: () => null }));

const terminal = readFileSync(join(process.cwd(), "src/app/pos/PosTerminal.tsx"), "utf8").replace(/\r\n/g, "\n");
const voiceButton = readFileSync(join(process.cwd(), "src/shared/components/VoiceCommandButton.tsx"), "utf8");

function toolbar() {
  render(
    <UnifiedPosWorkspace storeId="s1" storeName="ร้าน" tables={[]} sell={<div />} kitchenInitialItems={[]} />,
  );
  const slot = document.getElementById(POS_TOPBAR_ACTIONS_ID)!;
  return { slot, row: slot.parentElement! };
}

describe("แถบหัว POS บนจอโน้ตบุ๊ก — ปุ่มปิดรอบเงินสดไม่หลุดจอ", () => {
  it("แถบหัวขึ้นแถวใหม่ได้ทุกความกว้าง (ห้ามบังคับแถวเดียว)", () => {
    const { row } = toolbar();
    expect(row).toHaveClass("flex-wrap");
    expect(row.className).not.toContain("flex-nowrap");
  });

  it("ช่องปุ่มหน้าขายไม่หดบนจอ sm ขึ้นไป และไม่ชิดขวาแบบที่ส่วนล้นเลื่อนไปหาไม่ได้", () => {
    const { slot } = toolbar();
    expect(slot).toHaveClass("sm:flex-none", "sm:max-w-full");
    expect(slot.className).not.toMatch(/(^|[\s:])justify-end(\s|$)/);
    expect(slot.className).not.toContain("sm:basis-0");
  });

  it("แถบหัวของ POS เดี่ยวใช้ justify แบบ safe (ล้นแล้วยังเลื่อนถึงปุ่มแรก)", () => {
    const header = terminal.match(/<header className="(topbar [^"]*)"/)?.[1] ?? "";
    expect(header).toContain("justify-end-safe");
    expect(header).not.toMatch(/justify-end(\s|$)/);
  });

  it("ปุ่มปิดรอบอยู่ในช่องปุ่มเสมอ ส่วนปุ่มเครื่องพิมพ์ย่อเป็นไอคอนแต่ยังมีชื่อ", () => {
    const actions = terminal.slice(terminal.indexOf("const posActionButtons"), terminal.indexOf("const posActions ="));
    expect(actions).toContain("<CashSessionPanel");
    expect(actions).toContain('aria-label="เชื่อมต่อเครื่องพิมพ์"');
    expect(actions).toContain('title="เชื่อมต่อเครื่องพิมพ์"');
    expect(actions).toContain('topbarHost ? "hidden 2xl:inline" : "hidden sm:inline"');
  });

  it("ข้อความยาวของกลุ่มเสียงโชว์เฉพาะจอกว้าง — คำใบ้คำปลุกยังอ่านได้จาก title", () => {
    render(<VoiceStandbyControl state="standby" />);
    const status = screen.getByTestId("voice-standby-status");
    expect(status.title).toContain("Hello StoreOS");
    const hint = screen.getByText(/· พูดว่า/);
    expect(hint).toHaveClass("hidden", "min-[1920px]:inline");
    expect(hint.className).not.toContain("lg:inline");
    expect(voiceButton).toContain('<span className="sr-only 2xl:not-sr-only">ความเป็นส่วนตัว / วิธีใช้</span>');
  });

  it("ป้ายออฟไลน์ยังโชว์บนจอโน้ตบุ๊ก แม้ป้าย \"เชื่อมต่อปกติ\" ถูกซ่อน", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<ConnectionBadge className="hidden 2xl:inline-flex" />);
    expect(screen.getByText("ออฟไลน์ — บันทึกไม่ได้")).not.toHaveClass("hidden");
    online.mockRestore();
  });

  it("ปุ่มหัวแผงออร์เดอร์ขึ้นแถวใหม่ได้ ไม่ล้นขอบแผง 320px", () => {
    const start = terminal.lastIndexOf("<div className=", terminal.indexOf("onClick={onOpenTickets}"));
    const group = terminal.slice(start, terminal.indexOf(">", start));
    expect(group).toContain("flex-wrap");
    expect(group).toContain("min-w-0");
    expect(group).not.toContain("shrink-0");
  });
});
