"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { activeNavHref, groupNavItems, navBadgeTotal, navIcon, type NavGroup, type NavItem } from "@/shared/navigation/nav-groups";
import { NavIcon } from "@/shared/navigation/nav-icons";

export function NavBadge({ count, dot = false }: { count: number; dot?: boolean }) {
  if (count <= 0) return null;
  const text = count > 99 ? "99+" : String(count);
  return (
    <span
      className={
        dot
          ? "absolute left-1/2 top-0.5 ml-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white"
          : "ml-auto rounded-full bg-red-600 px-1.5 text-xs font-bold leading-5 text-white"
      }
    >
      <span className="sr-only">รอดำเนินการ </span>
      {text}
    </span>
  );
}

export function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate?: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
        active
          ? "bg-[var(--tenant-primary-soft)] font-bold text-[var(--tenant-primary-strong)]"
          : "text-[var(--ink-2)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
      }`}
    >
      <NavIcon name={navIcon(item.href)} />
      <span className="min-w-0">{item.label}</span>
      <NavBadge count={item.badge ?? 0} />
    </Link>
  );
}

// กลุ่มที่พับไว้ — จำต่อเครื่อง (อ่าน/เขียนไม่ได้ = เปิดทุกกลุ่ม)
const CLOSED_KEY = "storeos.nav.closedGroups";
const CLOSED_EVENT = "storeos:nav-closed-groups";
const readClosed = () => {
  try {
    return window.localStorage.getItem(CLOSED_KEY) ?? "";
  } catch {
    return "";
  }
};
const subscribeClosed = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener(CLOSED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CLOSED_EVENT, onChange);
  };
};
const writeClosed = (ids: string[]) => {
  try {
    window.localStorage.setItem(CLOSED_KEY, ids.join(","));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CLOSED_EVENT));
};

/** คอมพิวเตอร์ (≥1280): ทุกกลุ่มในที่เดียว พับแต่ละกลุ่มได้ */
function DesktopNav({ items, activeHref }: { items: NavItem[]; activeHref: string | null }) {
  const closed = useSyncExternalStore(subscribeClosed, readClosed, () => "").split(",").filter(Boolean);
  const { top, groups, bottom } = groupNavItems(items);
  const link = (item: NavItem) => <NavLink key={item.href} item={item} active={item.href === activeHref} />;

  return (
    <nav aria-label="เมนูหลัก" className="hidden min-h-0 flex-1 overflow-y-auto px-3 pb-3 xl:block">
      {top.map(link)}
      {groups.map((group) => {
        const isClosed = closed.includes(group.id);
        const hasActive = group.items.some((item) => item.href === activeHref);
        return (
          <div key={group.id} className="mt-1">
            <button
              type="button"
              aria-expanded={!isClosed}
              aria-controls={`nav-group-${group.id}`}
              onClick={() => writeClosed(isClosed ? closed.filter((id) => id !== group.id) : [...closed, group.id])}
              className={`flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-xs! font-extrabold! hover:bg-[var(--surface-muted)] ${
                isClosed && hasActive ? "text-[var(--tenant-primary-strong)]" : "text-[var(--muted)]"
              }`}
            >
              {group.label}
              {isClosed && <NavBadge count={navBadgeTotal(group.items)} />}
              <NavIcon name="chevron" className={`ml-auto h-4 w-4 transition-transform ${isClosed ? "-rotate-90" : ""}`} />
            </button>
            <div id={`nav-group-${group.id}`} hidden={isClosed}>
              {group.items.map(link)}
            </div>
          </div>
        );
      })}
      {bottom.length > 0 && <div className="mt-2 border-t border-[var(--border)] pt-2">{bottom.map(link)}</div>}
    </nav>
  );
}

// ! = ชนะกฎ button { font: inherit } ใน globals.css (อยู่นอก layer)
const RAIL_ITEM =
  "relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-md px-0.5 py-1 text-center text-[11px]! font-semibold! leading-tight! transition-colors";
const railTone = (active: boolean) =>
  active
    ? "bg-[var(--tenant-primary-soft)] text-[var(--tenant-primary-strong)]"
    : "text-[var(--ink-2)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]";

/** แท็บเล็ต (768–1279): แถบ 64px ไอคอนพร้อมชื่อ — POS กดครั้งเดียว กลุ่มอื่นเปิดรายการข้าง ๆ */
function TabletRail({ items, activeHref }: { items: NavItem[]; activeHref: string | null }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const pinned = items.filter((item) => item.href === "/pos");
  const { top, groups, bottom } = groupNavItems(items.filter((item) => item.href !== "/pos"));
  const openGroup = groups.find((group) => group.id === openId) ?? null;

  useEffect(() => {
    if (!openId) return;
    flyoutRef.current?.querySelector<HTMLElement>("a")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenId(null);
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openId]);

  const railLink = (item: NavItem) => (
    <Link
      key={item.href}
      href={item.href}
      onClick={() => setOpenId(null)}
      aria-current={item.href === activeHref ? "page" : undefined}
      className={`${RAIL_ITEM} ${railTone(item.href === activeHref)}`}
    >
      <NavIcon name={navIcon(item.href)} />
      <span className="max-w-full">{item.label}</span>
      <NavBadge count={item.badge ?? 0} dot />
    </Link>
  );
  const railGroup = (group: NavGroup) => {
    if (group.items.length === 1) return railLink(group.items[0]);
    const isOpen = group.id === openId;
    return (
      <button
        key={group.id}
        type="button"
        aria-expanded={isOpen}
        aria-controls="nav-flyout"
        onClick={(event) => {
          triggerRef.current = event.currentTarget;
          setOpenId(isOpen ? null : group.id);
        }}
        className={`${RAIL_ITEM} ${railTone(isOpen || group.items.some((item) => item.href === activeHref))}`}
      >
        <NavIcon name={group.icon} />
        <span className="max-w-full">{group.label}</span>
        <NavBadge count={navBadgeTotal(group.items)} dot />
      </button>
    );
  };

  return (
    <>
      <nav aria-label="เมนูหลัก" className="storeos-rail min-h-0 flex-1 overflow-y-auto pb-2 xl:hidden">
        {[...pinned, ...top].map(railLink)}
        {groups.map(railGroup)}
        {bottom.map(railLink)}
      </nav>
      {openGroup && (
        <div className="xl:hidden">
          <div className="fixed inset-0 left-16 z-40 bg-black/20" aria-hidden="true" onClick={() => setOpenId(null)} />
          <div
            id="nav-flyout"
            ref={flyoutRef}
            role="group"
            aria-label={openGroup.label}
            className="fixed inset-y-0 left-16 z-40 w-60 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] p-3 shadow-xl"
          >
            <p className="px-3 pb-2 pt-1 text-base font-extrabold text-[var(--ink)]">{openGroup.label}</p>
            {openGroup.items.map((item) => (
              <NavLink key={item.href} item={item} active={item.href === activeHref} onNavigate={() => setOpenId(null)} />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** เมนูในแถบข้าง — คอมพิวเตอร์กับแท็บเล็ตเป็นคนละรูปแบบ (มือถือใช้ MobileNav) */
export function SideNav({ items }: { items: NavItem[] }) {
  const activeHref = activeNavHref(items, usePathname());
  return (
    <>
      <DesktopNav items={items} activeHref={activeHref} />
      <TabletRail items={items} activeHref={activeHref} />
    </>
  );
}
