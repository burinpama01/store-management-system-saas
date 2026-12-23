"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ModalDialog } from "@/shared/components/ui";
import { activeNavHref, groupNavItems, mobileMainItems, navBadgeTotal, navIcon, type NavItem } from "@/shared/navigation/nav-groups";
import { NavIcon } from "@/shared/navigation/nav-icons";
import { AccountLinks } from "./AccountMenu";
import { NavBadge, NavLink } from "./SideNav";

// ! = ชนะกฎ button { font: inherit } ใน globals.css (อยู่นอก layer)
const TAB = "relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-[11px]! font-semibold! leading-tight!";

/** มือถือ: 4 เมนูหลักตามบทบาท + "เพิ่มเติม" (เมนูที่เหลือแบ่งกลุ่ม และออกจากระบบ) */
export function MobileNav({ items, role, email }: { items: NavItem[]; role: string; email: string }) {
  const [open, setOpen] = useState(false);
  const activeHref = activeNavHref(items, usePathname());
  const main = mobileMainItems(items, role);
  const rest = items.filter((item) => !main.includes(item));
  const { top, groups, bottom } = groupNavItems(rest);
  const restActive = rest.some((item) => item.href === activeHref);
  const tone = (active: boolean) => (active ? "text-[var(--tenant-primary-strong)]" : "text-[var(--ink-2)]");
  const link = (item: NavItem) => (
    <NavLink key={item.href} item={item} active={item.href === activeHref} onNavigate={() => setOpen(false)} />
  );

  return (
    <>
      <nav
        aria-label="เมนูหลัก"
        className="flex shrink-0 border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {main.map((item) => {
          const active = item.href === activeHref;
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={`${TAB} ${tone(active)}`}>
              <NavIcon name={navIcon(item.href)} className="h-6 w-6" />
              <span className="max-w-full">{item.label}</span>
              <NavBadge count={item.badge ?? 0} dot />
            </Link>
          );
        })}
        <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={`${TAB} ${tone(restActive)}`}>
          <NavIcon name="more" className="h-6 w-6" />
          <span>เพิ่มเติม</span>
          <NavBadge count={navBadgeTotal(rest)} dot />
        </button>
      </nav>
      <ModalDialog open={open} title="เมนูเพิ่มเติม" placement="sheet" onClose={() => setOpen(false)}>
        {top.map(link)}
        {groups.map((group) => (
          <section key={group.id} aria-label={group.label}>
            <h3 className="px-3 pb-1 text-xs font-extrabold text-[var(--muted)]">{group.label}</h3>
            {group.items.map(link)}
          </section>
        ))}
        {bottom.length > 0 && <div className="border-t border-[var(--border)] pt-2">{bottom.map(link)}</div>}
        <div className="border-t border-[var(--border)] pt-3">
          <AccountLinks email={email} role={role} />
        </div>
      </ModalDialog>
    </>
  );
}
