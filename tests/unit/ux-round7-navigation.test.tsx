// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../setup/react";

const nav = vi.hoisted(() => ({ path: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
vi.mock("@/app/(dashboard)/actions", () => ({ signOut: vi.fn() }));

import { CodCollectPicker } from "@/app/(dashboard)/website/orders/CodControls";
import { SettingsNav } from "@/app/(dashboard)/settings/SettingsNav";
import { SETTINGS_GROUPS, searchSettingsTabs, settingsGroupOf } from "@/app/(dashboard)/settings/settings-groups";
import { buildSettingsTabs } from "@/app/(dashboard)/settings/settings-tabs";
import { matchesProductName, rankFrequentProducts } from "@/modules/pos/frequent-products";
import { MobileNav } from "@/shared/components/MobileNav";
import { SideNav } from "@/shared/components/SideNav";
import { ConfirmDialog, ModalDialog } from "@/shared/components/ui";
import { ROLE_LABELS, roleLabel } from "@/shared/labels/roles";
import { activeNavHref, groupNavItems, mobileMainItems } from "@/shared/navigation/nav-groups";

const item = (href: string, badge?: number) => ({ href, label: href, badge });
const cashier = ["/dashboard", "/pos", "/qr-orders", "/accounting", "/attendance", "/my-leave", "/settings"].map((h) => item(h));
const frame = () => act(async () => { await new Promise((done) => requestAnimationFrame(done)); });

beforeEach(() => {
  nav.path = "/dashboard";
  window.localStorage.clear();
  // jsdom ไม่มี layout: offsetParent เป็น null เสมอ ทำให้ตัวกรอง "มองเห็น" ตัดทุกปุ่มออก
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get() { return this.parentNode; } });
});

describe("จัดกลุ่มเมนู", () => {
  it("เมนูที่ไม่รู้จักกลุ่มไม่หาย และไม่ซ้ำ", () => {
    const items = [...cashier, item("/new-page")];
    const { top, groups, bottom } = groupNavItems(items);
    const all = [...top, ...groups.flatMap((g) => g.items), ...bottom].map((i) => i.href);
    expect(all.toSorted()).toEqual(items.map((i) => i.href).toSorted());
  });

  it("มือถือ: แคชเชียร์เห็นหน้าขายเป็นปุ่มแรก และได้ครบ 4 ปุ่มแม้ขาดบางเมนู", () => {
    expect(mobileMainItems(cashier, "cashier").map((i) => i.href)).toEqual(["/pos", "/qr-orders", "/accounting", "/attendance"]);
    expect(mobileMainItems([item("/dashboard"), item("/pos"), item("/my-leave")], "cashier").map((i) => i.href)).toEqual(["/pos", "/my-leave", "/dashboard"]);
  });

  it("หน้าลูกติดสว่างเฉพาะเมนูที่ตรงที่สุด", () => {
    expect(activeNavHref([item("/website"), item("/website/orders")], "/website/orders/1")).toBe("/website/orders");
  });
});

describe("เมนูแต่ละขนาดจอ", () => {
  it("คอมพิวเตอร์พับกลุ่มได้ จำค่าไว้ และกลุ่มที่พับยังบอกงานค้าง", () => {
    const items = [item("/pos"), item("/approvals", 3), item("/staff")];
    render(<SideNav items={items} />);
    const toggle = screen.getAllByRole("button", { name: /ทีมงาน/ }).find((b) => b.getAttribute("aria-controls") === "nav-group-team")!;
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("3");
    expect(window.localStorage.getItem("storeos.nav.closedGroups")).toBe("team");
  });

  it("แท็บเล็ต: หน้าขายเป็นลิงก์แรก กดครั้งเดียว ส่วนกลุ่มเปิดรายการและ Esc คืนโฟกัส", () => {
    const { container } = render(<SideNav items={cashier} />);
    const rail = container.querySelector<HTMLElement>(".storeos-rail")!;
    expect(within(rail).getAllByRole("link")[0]).toHaveAttribute("href", "/pos");
    const me = within(rail).getByRole("button", { name: "ของฉัน" });
    fireEvent.click(me);
    expect(screen.getByRole("group", { name: "ของฉัน" })).toBeVisible();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "ของฉัน" })).toBeNull();
    expect(me).toHaveFocus();
  });

  it("มือถือ: เมนูที่เหลือและออกจากระบบอยู่ใน “เพิ่มเติม”", () => {
    render(<MobileNav items={cashier} role="cashier" email="a@b.c" />);
    expect(screen.queryByRole("button", { name: "ออกจากระบบ" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มเติม" }));
    const sheet = within(screen.getByRole("dialog", { name: "เมนูเพิ่มเติม" }));
    for (const href of ["/dashboard", "/my-leave", "/settings"]) expect(sheet.getByRole("link", { name: href })).toBeVisible();
    expect(sheet.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
    expect(sheet.getByText(/แคชเชียร์/)).toBeVisible();
  });
});

describe("เมนูตั้งค่า", () => {
  const all = { can: () => true, role: "owner", organizationId: "o" } as unknown as Parameters<typeof buildSettingsTabs>[0];
  const billing = { plan: "enterprise", status: "active" } as unknown as Parameters<typeof buildSettingsTabs>[1];

  it("ทุกหน้าถูกจัดกลุ่มไว้ ไม่มีหน้าไหนตกกลุ่มเริ่มต้นโดยไม่ตั้งใจ", () => {
    const tabs = buildSettingsTabs(all, billing);
    expect(tabs.length).toBeGreaterThan(15);
    const inStore = tabs.filter((t) => settingsGroupOf(t.href) === "store").map((t) => t.href);
    expect(inStore.toSorted()).toEqual(["/settings/branches", "/settings/notifications", "/settings/store", "/settings/team"]);
    expect(SETTINGS_GROUPS).toHaveLength(6);
  });

  it("ค้นได้ทั้งชื่อไทยและชื่ออังกฤษเดิม", () => {
    const tabs = buildSettingsTabs(all, billing);
    expect(searchSettingsTabs(tabs, "Kitchen").map((t) => t.href)).toEqual(["/settings/kitchen"]);
    expect(searchSettingsTabs(tabs, "พร้อมเพย์").map((t) => t.href)).toEqual(["/settings/payments"]);
  });

  it("เปิดกลุ่มของหน้าปัจจุบัน เปลี่ยนกลุ่มได้ ค้นไม่เจอก็บอก และไม่มีลบบัญชี", () => {
    nav.path = "/settings/kitchen";
    render(<SettingsNav tabs={buildSettingsTabs(all, billing)} />);
    expect(screen.getByRole("link", { name: "ครัวและบาร์" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "เงินและภาษี" }));
    expect(screen.getByRole("link", { name: "ข้อมูลภาษี" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ไม่มีจริง" } });
    expect(screen.getByRole("status")).toHaveTextContent("ไม่พบ");
    expect(screen.queryByText(/ลบบัญชี/)).toBeNull();
  });
});

describe("ค้นหาและขายบ่อยใน POS", () => {
  it("พิมพ์บางส่วนของชื่อก็เจอ ไม่สนช่องว่างและตัวพิมพ์", () => {
    expect(matchesProductName("ชาไทย เย็น", "ไทยเย็น")).toBe(true);
    expect(matchesProductName("Iced Latte", "latte")).toBe(true);
    expect(matchesProductName("อเมริกาโน่", "ชา")).toBe(false);
  });

  it("จัดอันดับจากจำนวนชิ้นจริง ไม่นับรายการที่ยกเลิก", () => {
    const line = (product_id: string | null, quantity: number, voided = false) => ({ product_id, quantity, voided });
    expect(
      rankFrequentProducts([{ order_items: [line("a", 1), line("b", 3), line("c", 9, true)] }, { order_items: [line("a", 4), line(null, 9)] }, { order_items: null }]),
    ).toEqual(["a", "b"]);
  });
});

describe("หน้าต่างกลาง", () => {
  function Stack({ dismissible = true, onOuter }: { dismissible?: boolean; onOuter: () => void }) {
    const [open, setOpen] = useState(false);
    const [confirm, setConfirm] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>เปิด</button>
        <ModalDialog open={open} title="นอก" dismissible={dismissible} onClose={() => { onOuter(); setOpen(false); }}>
          <button onClick={() => setConfirm(true)}>ถาม</button>
          <input aria-label="ยอด" data-autofocus />
        </ModalDialog>
        <ConfirmDialog open={confirm} title="ใน" message="?" onConfirm={() => undefined} onCancel={() => setConfirm(false)} />
      </>
    );
  }

  it("โฟกัสช่องที่กำหนด Tab วนในบาน Esc ปิดทีละบาน แล้วคืนโฟกัส", async () => {
    const onOuter = vi.fn();
    render(<Stack onOuter={onOuter} />);
    const opener = screen.getByRole("button", { name: "เปิด" });
    opener.focus();
    fireEvent.click(opener);
    await frame();
    expect(screen.getByLabelText("ยอด")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(screen.getByRole("button", { name: "ปิดหน้าต่าง" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "ถาม" }));
    await frame();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "ใน" })).toBeNull();
    expect(onOuter).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onOuter).toHaveBeenCalledTimes(1);
    expect(opener).toHaveFocus();
  });

  it("แผงรับเงินปลายทางที่ซ้อนบนตั๋ว: Tab ไม่หลุดออก Esc ปิดเฉพาะแผง และปิดไม่ได้ระหว่างบันทึก", async () => {
    const closeTicket = vi.fn();
    const closePicker = vi.fn();
    const view = (picking: boolean, busy = false) => (
      <ModalDialog open title="ตั๋ว" onClose={closeTicket}>
        <button type="button">พิมพ์</button>
        {picking && <CodCollectPicker orderCode="A1" total={100} busy={busy} onPick={vi.fn()} onClose={closePicker} />}
      </ModalDialog>
    );
    const { rerender } = render(view(false));
    rerender(view(true));
    await frame();
    const picker = screen.getByRole("dialog", { name: "รับเงินปลายทาง A1" });
    const buttons = within(picker).getAllByRole("button");
    buttons.at(-1)!.focus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(closePicker).toHaveBeenCalledTimes(1);
    rerender(view(true, true));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(closePicker).toHaveBeenCalledTimes(1);
    expect(closeTicket).not.toHaveBeenCalled();
  });

  it("บานที่บังคับทำให้จบ ไม่มีปุ่มปิดและ Esc ไม่ปิด", async () => {
    const onOuter = vi.fn();
    render(<Stack dismissible={false} onOuter={onOuter} />);
    fireEvent.click(screen.getByRole("button", { name: "เปิด" }));
    await frame();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onOuter).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "ปิดหน้าต่าง" })).toBeNull();
  });
});

it("ชื่อบทบาทเป็นไทยทุกบทบาท และไม่หลุดค่าดิบ", () => {
  for (const label of Object.values(ROLE_LABELS)) expect(label).not.toMatch(/[A-Za-z]/);
  expect(roleLabel("weird_role")).toBe("ผู้ใช้");
});
