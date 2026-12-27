// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "../setup/react";
import type { Table } from "@/modules/stores/types";
import type { FloorPlan, FloorPlanActionResult, FloorPlanEditorSnapshot } from "@/modules/floor-plan/types";

vi.mock("@/app/(dashboard)/settings/tables/floor-plan-actions", () => ({
  saveFloorPlanDraftAction: vi.fn(),
  publishFloorPlanAction: vi.fn(),
}));
vi.mock("@/app/(dashboard)/settings/tables/TablesManager", () => ({
  TablesManager: () => <div data-testid="existing-table-manager">รายการโต๊ะเดิม พร้อม QR</div>,
}));

import { FloorPlanEditor } from "@/modules/floor-plan/FloorPlanEditor";
import { FloorPlanView } from "@/modules/floor-plan/FloorPlanView";
import { TablesSettingsTabs } from "@/app/(dashboard)/settings/tables/TablesSettingsTabs";

const STORE_ID = "00000000-0000-4000-8000-000000000001";
const TABLE_1 = "00000000-0000-4000-8000-000000000011";
const TABLE_2 = "00000000-0000-4000-8000-000000000012";
const INACTIVE = "00000000-0000-4000-8000-000000000013";
const MISSING = "00000000-0000-4000-8000-000000000014";

function table(id: string, number: string, isActive = true): Table {
  return { id, number, isActive, qrEnabled: true, storeId: STORE_ID, organizationId: "org",
    status: "available", seats: 4, createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z" };
}
const tables = [table(TABLE_1, "1"), table(TABLE_2, "2"), table(INACTIVE, "3", false)];

function snapshot(draft: FloorPlan = { zones: [] }, overrides: Partial<FloorPlanEditorSnapshot> = {}): FloorPlanEditorSnapshot {
  return { storeId: STORE_ID, draft, draftRevision: 0, published: { zones: [] }, publishedRevision: 0, publishedAt: null, ...overrides };
}
const oneZone: FloorPlan = { zones: [{
  id: "zone-a", name: "ในร้าน", width: 800, height: 500, objects: [
    { id: "obj-1", kind: "table", tableId: TABLE_1, x: 12, y: 12, width: 100, height: 80, rotation: 0, shape: "rect" },
  ],
}] };

function setNumber(label: string, value: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

function setText(label: string, value: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe("Floor Plan editor — ฉบับร่างและเผยแพร่", () => {
  it("เพิ่มโซนและโต๊ะเดิม แก้รูปทรงและพิกัด บันทึกก่อนเผยแพร่ตาม revision", async () => {
    const start = snapshot();
    let saved: FloorPlan = start.draft;
    const save = vi.fn(async (input: Parameters<NonNullable<React.ComponentProps<typeof FloorPlanEditor>["onSaveDraft"]>>[0]): Promise<FloorPlanActionResult> => {
      saved = input.plan;
      return { ok: true, snapshot: snapshot(saved, { draftRevision: 1 }) };
    });
    const publish = vi.fn(async (): Promise<FloorPlanActionResult> => ({
      ok: true, snapshot: snapshot(saved, { draftRevision: 1, published: saved, publishedRevision: 1, publishedAt: "2027-01-01T10:00:00Z" }),
    }));
    render(<FloorPlanEditor tables={tables} initialSnapshot={start} onSaveDraft={save} onPublish={publish} />);
    expect(screen.getByRole("button", { name: "เผยแพร่แปลน" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มโซน" }));
    setText("ชื่อโซน", "สวน");
    fireEvent.click(screen.getByRole("button", { name: "+ โต๊ะ 1" }));
    expect(screen.queryByRole("button", { name: "+ โต๊ะ 1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ โต๊ะ 3" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("รูปทรงโต๊ะ"), { target: { value: "round" } });
    setNumber("ตำแหน่ง X", "7000");
    setNumber("มุมหมุน (องศา)", "90");
    expect(screen.getByLabelText("ตำแหน่ง X")).toHaveValue(700);
    expect(screen.getByRole("button", { name: "เผยแพร่แปลน" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกฉบับร่าง" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toMatchObject({
      storeId: STORE_ID, expectedDraftRevision: 0,
      plan: { zones: [{ name: "สวน", objects: [{ tableId: TABLE_1, shape: "round", x: 700, rotation: 90 }] }] },
    });
    expect(publish).not.toHaveBeenCalled();
    await screen.findByText("บันทึกฉบับร่างแล้ว ยังไม่เปลี่ยนแปลนที่ POS");
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่แปลน" }));
    const dialog = screen.getByRole("dialog");
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "เผยแพร่" }));
    await waitFor(() => expect(publish).toHaveBeenCalledWith({ storeId: STORE_ID, expectedDraftRevision: 1, expectedPublishedRevision: 0 }));
    expect(await screen.findByText("เผยแพร่แปลนแล้ว POS จะใช้แปลนฉบับนี้")).toBeInTheDocument();
  });

  it("เลิกทำ/ทำซ้ำ และย้ายโต๊ะข้ามโซนโดยไม่สร้างโต๊ะซ้ำ", () => {
    render(<FloorPlanEditor tables={tables} initialSnapshot={snapshot(oneZone)} />);
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มโซน" }));
    expect(screen.queryByRole("button", { name: "+ โต๊ะ 1" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ในร้าน" }));
    fireEvent.click(screen.getByRole("button", { name: /โต๊ะ 1 · ว่าง/ }));
    fireEvent.change(screen.getByLabelText("ย้ายไปโซน"), { target: { value: (screen.getByLabelText("ย้ายไปโซน") as HTMLSelectElement).options[1].value } });
    expect(screen.getByRole("button", { name: /โต๊ะ 1 · ว่าง/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "นำวัตถุออกจากแปลน" }));
    expect(screen.getByRole("button", { name: "+ โต๊ะ 1" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "เลิกทำ" }));
    expect(screen.queryByRole("button", { name: "+ โต๊ะ 1" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ทำซ้ำ" }));
    expect(screen.getByRole("button", { name: "+ โต๊ะ 1" })).toBeInTheDocument();
  });

  it("ลากโต๊ะตาม logical coordinates และเลิกทำได้เป็นครั้งเดียว", () => {
    render(<FloorPlanEditor tables={tables} initialSnapshot={snapshot(oneZone)} />);
    const svg = screen.getByRole("group", { name: "แปลนโซน ในร้าน" }) as unknown as SVGSVGElement;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON() {},
    });
    const object = screen.getByRole("button", { name: /โต๊ะ 1 · ว่าง/ });
    fireEvent.pointerDown(object, { pointerId: 7, button: 0, clientX: 20, clientY: 45 });
    fireEvent.pointerMove(svg, { pointerId: 7, clientX: 40, clientY: 55 });
    fireEvent.pointerUp(svg, { pointerId: 7, clientX: 60, clientY: 65 });
    expect(screen.getByLabelText("ตำแหน่ง X")).toHaveValue(92);
    expect(screen.getByLabelText("ตำแหน่ง Y")).toHaveValue(52);
    fireEvent.click(screen.getByRole("button", { name: "เลิกทำ" }));
    expect(screen.getByLabelText("ตำแหน่ง X")).toHaveValue(12);
    expect(screen.getByLabelText("ตำแหน่ง Y")).toHaveValue(12);
    expect(screen.getByRole("button", { name: "เลิกทำ" })).toBeDisabled();
  });

  it("แจ้งวัตถุซ้อนกันโดยไม่ห้ามบันทึก และให้ลบตำแหน่งโต๊ะที่ปิดใช้งาน", () => {
    const draft: FloorPlan = {
      zones: [{ ...oneZone.zones[0], objects: [
        ...oneZone.zones[0].objects,
        { id: "inactive", kind: "table", tableId: INACTIVE, x: 12, y: 12, width: 100, height: 80, rotation: 0 },
        { id: "wall", kind: "wall", x: 12, y: 12, width: 100, height: 80, rotation: 0 },
      ] }],
    };
    render(<FloorPlanEditor tables={tables} initialSnapshot={snapshot(draft)} />);
    expect(screen.getByRole("alert")).toHaveTextContent("1 จุด");
    fireEvent.click(screen.getByRole("button", { name: /โต๊ะ 3 · ไม่เปิดใช้/ }));
    fireEvent.click(screen.getByRole("button", { name: "นำวัตถุออกจากแปลน" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/วัตถุทับกัน 1 คู่/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "บันทึกฉบับร่าง" })).toBeEnabled();
  });

  it("revision conflict ไม่เขียนทับและเก็บฉบับที่แก้อยู่", async () => {
    const save = vi.fn(async (): Promise<FloorPlanActionResult> => ({ ok: false, conflict: true, error: "ผังร้านถูกแก้ไขแล้ว" }));
    render(<FloorPlanEditor tables={tables} initialSnapshot={snapshot(oneZone)} onSaveDraft={save} />);
    fireEvent.click(screen.getByRole("button", { name: "+ ต้นไม้" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึกฉบับร่าง" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ผังร้านถูกแก้ไขแล้ว");
    expect(screen.getByRole("button", { name: "ต้นไม้" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ ประตู" }));
    expect(screen.getByRole("button", { name: "บันทึกฉบับร่าง" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("โปรดเปิดหน้าใหม่");
  });
});

describe("Floor Plan viewer — แปลนเผยแพร่สำหรับ POS", () => {
  it("สถานะแสดงจากโต๊ะจริง ยอดค้างแยกจากสถานะ เลือกโต๊ะไม่พิมพ์อัตโนมัติ", () => {
    const select = vi.fn();
    const print = vi.fn();
    render(<FloorPlanView plan={oneZone} tables={[{ ...tables[0], unpaidTotal: 245.5, unpaidCount: 2 }]}
      onSelectTable={select} onQuickPrint={print} />);
    const tableNode = screen.getByRole("button", { name: /โต๊ะ 1 · ว่าง · 4 ที่นั่ง · ยอดค้าง/ });
    expect(tableNode).toBeInTheDocument();
    fireEvent.keyDown(tableNode, { key: "Enter" });
    expect(select).toHaveBeenCalledWith(TABLE_1);
    expect(print).not.toHaveBeenCalled();
    expect(screen.getByText(/^ยอดค้าง.*245\.50$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "พิมพ์เร็ว" }));
    expect(print).toHaveBeenCalledWith(TABLE_1);
  });

  it("เก้าอี้ทั้งโต๊ะกลมและสี่เหลี่ยมเป็นเพียงภาพประกอบ ไม่ขยายพื้นที่กดและจำกัด 8 จุด", () => {
    const plan: FloorPlan = { zones: [{ ...oneZone.zones[0], objects: [
      ...oneZone.zones[0].objects,
      { id: "round", kind: "table", tableId: TABLE_2, x: 200, y: 0, width: 90, height: 90, rotation: 0, shape: "round" },
    ] }] };
    const select = vi.fn();
    render(<FloorPlanView plan={plan} tables={[{ ...tables[0], seats: 4 }, { ...tables[1], seats: 12 }]} onSelectTable={select} />);
    const map = screen.getByRole("group", { name: "แปลนโซน ในร้าน" });
    const rect = within(map).getByRole("button", { name: /โต๊ะ 1.*4 ที่นั่ง/ });
    const round = within(map).getByRole("button", { name: /โต๊ะ 2.*12 ที่นั่ง/ });
    expect(rect.querySelectorAll("[data-floor-chair]")).toHaveLength(4);
    expect(round.querySelectorAll("[data-floor-chair]")).toHaveLength(8);
    const chairs = round.querySelector('[pointer-events="none"]');
    expect(chairs).toHaveAttribute("aria-hidden", "true");
    expect(within(map).getAllByRole("button")).toHaveLength(2);
  });

  it("ซ่อนโต๊ะ inactive/หายไป และไม่มีปุ่มพิมพ์ถ้าไม่ได้ส่ง callback", () => {
    const all: FloorPlan = { zones: [{ ...oneZone.zones[0], objects: [
      ...oneZone.zones[0].objects,
      { id: "obj-2", kind: "table", tableId: INACTIVE, x: 150, y: 0, width: 80, height: 80, rotation: 0 },
      { id: "obj-3", kind: "table", tableId: MISSING, x: 250, y: 0, width: 80, height: 80, rotation: 0 },
    ] }] };
    const select = vi.fn();
    render(<FloorPlanView plan={all} tables={tables} onSelectTable={select} />);
    const map = screen.getByRole("group", { name: "แปลนโซน ในร้าน" });
    expect(within(map).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(map).getByRole("button"));
    expect(screen.queryByRole("button", { name: "พิมพ์เร็ว" })).not.toBeInTheDocument();
    expect(screen.queryByText(/ยอดค้าง/)).not.toBeInTheDocument();
  });

  it("เมื่อเปิด map จากรายการโต๊ะ เริ่มจากโซนที่มีโต๊ะที่ถูกเลือก", () => {
    const plan: FloorPlan = { zones: [
      { id: "empty", name: "สวน", width: 400, height: 200, objects: [] },
      oneZone.zones[0],
    ] };
    render(<FloorPlanView plan={plan} tables={tables} selectedTableId={TABLE_1} onSelectTable={vi.fn()} />);
    expect(screen.getByRole("group", { name: "แปลนโซน ในร้าน" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "สวน" }));
    expect(screen.getByRole("group", { name: "แปลนโซน สวน" })).toBeInTheDocument();
  });

  it("ไม่มีแปลนให้ใช้รายการโต๊ะเดิม และเปลี่ยนโซนด้วยปุ่มได้", () => {
    const { rerender } = render(<FloorPlanView plan={{ zones: [] }} tables={tables} />);
    expect(screen.getByText(/ใช้รายการโต๊ะตามปกติ/)).toBeInTheDocument();
    const secondZone = { id: "zone-b", name: "สวน", width: 400, height: 300, objects: [] };
    rerender(<FloorPlanView plan={{ zones: [...oneZone.zones, secondZone] }} tables={tables} />);
    fireEvent.click(screen.getByRole("button", { name: "สวน" }));
    expect(screen.getByRole("group", { name: "แปลนโซน สวน" })).toBeInTheDocument();
    expect(screen.getByText("โซนนี้ยังไม่มีโต๊ะที่เปิดใช้งาน")).toBeInTheDocument();
  });
});

describe("ตั้งค่าโต๊ะ — ไม่รบกวนรายการเดิมและ QR", () => {
  it("เก็บ draft เมื่อสลับแท็บและคง QR manager ไว้สำหรับพิมพ์", () => {
    render(<TablesSettingsTabs tables={tables} storeSlug="cafe" baseUrl="https://example.com" floorPlan={snapshot()} />);
    const original = screen.getByTestId("existing-table-manager");
    expect(original.parentElement).toHaveClass("block");
    fireEvent.click(screen.getByRole("button", { name: "แปลนร้าน" }));
    expect(original.parentElement).toHaveClass("hidden", "print:block");
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มโซน" }));
    fireEvent.click(screen.getByRole("button", { name: "จัดการโต๊ะและ QR" }));
    fireEvent.click(screen.getByRole("button", { name: "แปลนร้าน" }));
    expect(screen.getByRole("button", { name: "โซน 1" })).toBeInTheDocument();
  });

  it("โหลดแปลนล้มเหลวแล้วรายการโต๊ะเดิมยังอยู่", () => {
    render(<TablesSettingsTabs tables={tables} storeSlug="cafe" baseUrl="https://example.com" floorPlan={null} />);
    expect(screen.getByTestId("existing-table-manager")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "แปลนร้าน" }));
    expect(screen.getByRole("alert")).toHaveTextContent("การจัดการโต๊ะและ QR ยังใช้งานได้ตามปกติ");
  });
});
