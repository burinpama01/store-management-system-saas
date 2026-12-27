// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";
import {
  PublicFloorPlanBlock, PUBLIC_FLOOR_PLAN_POLL_MS, projectPublicFloorPlanSnapshot,
} from "@/modules/store-website/PublicFloorPlanBlock";
import type { PublicFloorPlanSnapshot } from "@/modules/store-website/public-floor-plan-types";

function example(number = "A1", status: PublicFloorPlanSnapshot["tables"][number]["status"] = "available"): PublicFloorPlanSnapshot {
  return {
    plan: { zones: [
      { id: "zone-1", name: "ในร้าน", width: 500, height: 350, objects: [
        { id: "object-1", kind: "table", tableId: "table-1", x: 80, y: 80, width: 100, height: 100, rotation: 0, shape: "round" },
        { id: "object-3", kind: "bar", x: 200, y: 0, width: 180, height: 50, rotation: 0 },
      ] },
      { id: "zone-2", name: "สวน", width: 400, height: 300, objects: [
        { id: "object-2", kind: "table", tableId: "table-2", x: 50, y: 50, width: 120, height: 90, rotation: 0, shape: "rect" },
      ] },
    ] },
    tables: [
      { id: "table-1", number, seats: 4, status },
      { id: "table-2", number: "B2", seats: null, status: "reserved" },
    ],
  };
}

function response(value: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: vi.fn(async () => value) } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const fetchMock = vi.fn<typeof fetch>();
let visibility: DocumentVisibilityState;
let ownVisibility: PropertyDescriptor | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  ownVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(() => {
  if (ownVisibility) Object.defineProperty(document, "visibilityState", ownVisibility);
  else Reflect.deleteProperty(document, "visibilityState");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function settle() {
  await act(async () => { await Promise.resolve(); });
}
async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
async function visible(value: DocumentVisibilityState) {
  visibility = value;
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
}
function list() { return screen.getByRole("list", { name: /โต๊ะในโซน/ }); }
const title = "สถานะโต๊ะ";
function toggle() { return screen.getByRole("button", { name: /(?:ดู|ซ่อน)ผังและสถานะโต๊ะ/ }); }
function open() { fireEvent.click(toggle()); }


describe("ตัวอย่าง Website Editor — ไม่มีการดึงสถานะจริง", () => {
  it("ใช้ข้อมูลสมมติที่มีป้ายกำกับชัดเจน เปลี่ยนโซนได้และไม่เกิดคำสั่งโต๊ะ/พิมพ์", async () => {
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} editorMode />);
    open();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/ข้อมูลสมมติ.*ไม่ใช่สถานะโต๊ะจริง/)).toBeInTheDocument();
    expect(within(list()).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByRole("group", { name: "แปลนโซน โซนในร้าน" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "แปลนโซน โซนในร้าน" })).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "โซนสวน" }));
    expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "รีเฟรชสถานะโต๊ะ" })).not.toBeInTheDocument();
    expect(screen.getByText(/ไม่ใช่การจองหรือการยืนยันโต๊ะ/)).toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ใช้ preview ที่ส่งมาโดยตัดรายละเอียดส่วนตัวและข้อความตกแต่งอิสระออก", async () => {
    const raw = example();
    const preview = {
      ...raw,
      tables: raw.tables.map((table) => ({ ...table, label: "ชื่อภายใน SECRET", customerName: "ข้อมูลลูกค้า SECRET", qrUrl: "https://secret.example/qr", unpaidTotal: 12345 })),
      plan: { zones: raw.plan.zones.map((zone) => ({ ...zone, objects: [
        ...zone.objects.map((object) => ({ ...object, label: "ป้ายภายใน SECRET" })),
        ...(zone.id === "zone-1" ? [{ id: "private-label", kind: "label", x: 1, y: 1, width: 50, height: 20, rotation: 0, label: "หมายเหตุ SECRET" }] : []),
      ] })) },
    } as PublicFloorPlanSnapshot;
    const projected = projectPublicFloorPlanSnapshot(preview);
    expect(projected).not.toBeNull();
    expect(JSON.stringify(projected)).not.toMatch(/SECRET|unpaidTotal|qrUrl|private-label/);
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} editorMode preview={preview} />);
    open();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/ไม่ใช่สถานะสด/)).toBeInTheDocument();
    expect(within(list()).getByText("โต๊ะ A1")).toBeInTheDocument();
    expect(screen.queryByText(/SECRET|12345/)).not.toBeInTheDocument();
  });
});

describe("Website Floor Plan — disclosure", () => {
  it("พับเริ่มต้นและไม่ fetch หรือ poll จนกว่าจะกดเปิด", async () => {
    fetchMock.mockResolvedValue(response(example()));
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(toggle().getAttribute("aria-controls")!)).toHaveAttribute("hidden");
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 3);
    expect(fetchMock).not.toHaveBeenCalled();
    open();
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    await settle();
    expect(list()).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 3);
    await visible("hidden");
    await visible("visible");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("พับระหว่าง fetch ยกเลิก request และเปิดใหม่ไม่แสดงข้อมูลเก่า", async () => {
    const pending = deferred<Response>();
    const fresh = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise).mockReturnValueOnce(fresh.promise);
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    const signal = fetchMock.mock.calls[0][1]?.signal;
    fireEvent.click(toggle());
    expect(signal?.aborted).toBe(true);
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    open();
    expect(screen.getByRole("status")).toHaveTextContent("กำลังตรวจสอบ");
    await act(async () => pending.resolve(response(example("STALE"))));
    expect(screen.queryByText("โต๊ะ STALE")).not.toBeInTheDocument();
    await act(async () => fresh.resolve(response(example("FRESH"))));
    expect(within(list()).getByText("โต๊ะ FRESH")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ตัวอย่าง editor พับเริ่มต้น เปิดและพับได้โดยไม่โหลดสถานะจริง", async () => {
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} editorMode />);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/ข้อมูลสมมติ/)).not.toBeInTheDocument();
    open();
    expect(screen.getByText(/ข้อมูลสมมติ/)).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(screen.queryByText(/ข้อมูลสมมติ/)).not.toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Website Floor Plan — polling และไม่แสดงสถานะเก่า", () => {
  it("โหลด API สาธารณะ no-store, แสดงสถานะและจำนวนที่นั่งหลายโซน", async () => {
    fetchMock.mockResolvedValue(response(example()));
    render(<PublicFloorPlanBlock siteSlug="my-cafe" title={title} />);
    open();
    expect(screen.getByRole("status")).toHaveTextContent("กำลังตรวจสอบ");
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/store-website/my-cafe/table-status", expect.objectContaining({
      method: "GET", cache: "no-store", credentials: "omit", signal: expect.any(AbortSignal),
    }));
    expect(within(list()).getByText("โต๊ะ A1")).toBeInTheDocument();
    expect(within(list()).getByText("4 ที่นั่ง")).toBeInTheDocument();
    expect(within(list()).getByText("ว่าง")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "สวน" }));
    expect(within(list()).getByText("โต๊ะ B2")).toBeInTheDocument();
    expect(within(list()).getByText("จอง")).toBeInTheDocument();
    expect(within(list()).queryByText(/ที่นั่ง/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("หลัง 30 วินาทีอัปเดตสถานะ และเมื่อ 503 ลบข้อมูลเดิมทันที แล้วลองใหม่ตามรอบ", async () => {
    fetchMock.mockResolvedValueOnce(response(example())).mockResolvedValueOnce(response(example("A1", "occupied")))
      .mockResolvedValueOnce(response({}, 503)).mockResolvedValueOnce(response(example("A1", "cleaning")));
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await settle();
    expect(within(list()).getByText("ว่าง")).toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    expect(within(list()).getByText("มีลูกค้า")).toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ไม่สามารถตรวจสอบสถานะโต๊ะได้ชั่วคราว");
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    expect(within(list()).getByText("กำลังเก็บ")).toBeInTheDocument();
  });

  it("404/off ซ่อน block และหยุด polling แม้กลับมาเปิดแท็บเดิม", async () => {
    fetchMock.mockResolvedValueOnce(response(example())).mockResolvedValueOnce(response({}, 404));
    const { container } = render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await settle();
    expect(list()).toBeInTheDocument();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    expect(container).toBeEmptyDOMElement();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 3);
    await visible("hidden");
    await visible("visible");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ฉบับที่โหลดจาก slug เดิมไม่แสดงหรือโหลดทับ slug ใหม่", async () => {
    const old = deferred<Response>();
    const next = deferred<Response>();
    fetchMock.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const { rerender } = render(<PublicFloorPlanBlock siteSlug="old-cafe" title={title} />);
    open();
    const firstSignal = fetchMock.mock.calls[0][1]?.signal;
    rerender(<PublicFloorPlanBlock siteSlug="new-cafe" title={title} />);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    open();
    expect(firstSignal?.aborted).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("กำลังตรวจสอบ");
    await act(async () => old.resolve(response(example("OLD-PRIVATE"))));
    expect(screen.queryByText("โต๊ะ OLD-PRIVATE")).not.toBeInTheDocument();
    await act(async () => next.resolve(response(example("NEW-ONLY"))));
    expect(within(list()).getByText("โต๊ะ NEW-ONLY")).toBeInTheDocument();
    expect(fetchMock.mock.calls[1][0]).toBe("/api/store-website/new-cafe/table-status");
  });

  it("เมื่อแก้ไข slug ใหม่หลังโหลดแล้ว ลบ snapshot เดิมทันที และยกเลิกเมื่อ unmount", async () => {
    const next = deferred<Response>();
    fetchMock.mockResolvedValueOnce(response(example("OLD"))).mockReturnValueOnce(next.promise);
    const { rerender, unmount } = render(<PublicFloorPlanBlock siteSlug="old" title={title} />);
    open();
    await settle();
    expect(within(list()).getByText("โต๊ะ OLD")).toBeInTheDocument();
    rerender(<PublicFloorPlanBlock siteSlug="new" title={title} />);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    open();
    expect(screen.queryByText("โต๊ะ OLD")).not.toBeInTheDocument();
    const signal = fetchMock.mock.calls[1][1]?.signal;
    unmount();
    expect(signal?.aborted).toBe(true);
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("หยุดเบื้องหลัง ยกเลิก request ที่ค้าง และตรวจสอบใหม่เมื่อกลับมาเปิด", async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(response(example())).mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(response(example("A1", "occupied")));
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await settle();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    const signal = fetchMock.mock.calls[1][1]?.signal;
    await visible("hidden");
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
    await act(async () => pending.resolve(response(example("STALE"))));
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await visible("visible");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(within(list()).getByText("มีลูกค้า")).toBeInTheDocument();
    expect(screen.queryByText("โต๊ะ STALE")).not.toBeInTheDocument();
  });

  it("ไม่ fetch ตั้งแต่ mount ถ้า document ซ่อนอยู่", async () => {
    visibility = "hidden";
    fetchMock.mockResolvedValue(response(example()));
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
    await visible("visible");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(list()).toBeInTheDocument();
  });

  it("manual refresh ยกเลิกรอบที่ค้าง ล้างข้อมูลเก่า และไม่ยอมให้ response เก่ากลับมา", async () => {
    const stale = deferred<Response>();
    const fresh = deferred<Response>();
    fetchMock.mockResolvedValueOnce(response(example("FIRST"))).mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise);
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await settle();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    const signal = fetchMock.mock.calls[1][1]?.signal;
    fireEvent.click(screen.getByRole("button", { name: "รีเฟรชสถานะโต๊ะ" }));
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByText("โต๊ะ FIRST")).not.toBeInTheDocument();
    await act(async () => stale.resolve(response(example("STALE"))));
    expect(screen.queryByText("โต๊ะ STALE")).not.toBeInTheDocument();
    await act(async () => fresh.resolve(response(example("FRESH"))));
    expect(within(list()).getByText("โต๊ะ FRESH")).toBeInTheDocument();
  });

  it("timeout ตัดข้อมูลเก่าและไม่แสดงผลตอบกลับที่มาทีหลัง", async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(response(example())).mockReturnValueOnce(pending.promise);
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await settle();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    const signal = fetchMock.mock.calls[1][1]?.signal;
    await advance(12_000);
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ไม่สามารถตรวจสอบ");
    await act(async () => pending.resolve(response(example("LATE"))));
    expect(screen.queryByText("โต๊ะ LATE")).not.toBeInTheDocument();
  });

  it("ผลตอบกลับผิดรูปแบบหรือ network error ไม่สร้างสถานะโต๊ะเอง", async () => {
    fetchMock.mockResolvedValueOnce(response(example())).mockResolvedValueOnce(response({ plan: { zones: [] }, tables: [{ id: "bad" }] }))
      .mockRejectedValueOnce(new Error("network"));
    render(<PublicFloorPlanBlock siteSlug="cafe" title={title} />);
    open();
    await settle();
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ไม่สามารถตรวจสอบ");
    await advance(PUBLIC_FLOOR_PLAN_POLL_MS);
    expect(screen.queryByRole("list", { name: /โต๊ะในโซน/ })).not.toBeInTheDocument();
  });
});
