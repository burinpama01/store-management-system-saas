"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import type { FeatureKey } from "@/modules/billing/types";
import { NavIcon } from "@/shared/navigation/nav-icons";
import { SETTINGS_GROUPS, searchSettingsTabs, settingsGroupOf, type SettingsGroupId } from "./settings-groups";

export interface SettingsTab {
  href: string;
  label: string;
  featureKey?: FeatureKey;
}

// ! = ชนะกฎ button { font: inherit } ใน globals.css (อยู่นอก layer)
const CHIP = "inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-sm! font-bold! transition-colors";
const chipTone = (active: boolean) =>
  active
    ? "bg-white text-[var(--tenant-primary-strong)] shadow-xs"
    : "text-[var(--color-text-secondary)] hover:bg-white/70 hover:text-[var(--color-text-primary)]";

/** เมนูตั้งค่า: เลือกกลุ่ม → หน้าในกลุ่ม, ค้นหาข้ามกลุ่มได้; มือถือย่อเป็นปุ่มเดียวจนกว่าจะกดเปลี่ยนหน้า */
export function SettingsNav({ tabs }: { tabs: SettingsTab[] }) {
  const pathname = usePathname();
  const active = tabs.find((tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`)) ?? null;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // กลุ่มที่กดดูอยู่ ผูกกับหน้าที่กด — เปลี่ยนหน้าแล้วกลับไปตามหน้าที่เปิดเอง
  const [picked, setPicked] = useState<{ path: string; group: SettingsGroupId } | null>(null);
  const groups = SETTINGS_GROUPS.filter((group) => tabs.some((tab) => settingsGroupOf(tab.href) === group.id));
  const groupId = picked?.path === pathname ? picked.group : active ? settingsGroupOf(active.href) : groups[0]?.id;
  const group = groups.find((item) => item.id === groupId);
  const searching = query.trim() !== "";
  const shown = searching ? searchSettingsTabs(tabs, query) : tabs.filter((tab) => settingsGroupOf(tab.href) === groupId);

  function handleNavigate() {
    setOpen(false);
    setQuery("");
  }

  return (
    <nav aria-label="เมนูตั้งค่า" className="panel-muted mb-5 p-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="settings-nav-panel"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm! font-bold! text-[var(--color-text-primary)] md:hidden"
      >
        <span className="min-w-0 flex-1">{active ? active.label : "เลือกหน้าตั้งค่า"}</span>
        <span className="shrink-0 text-xs text-[var(--color-text-secondary)]">{open ? "ปิด" : "เปลี่ยนหน้า"}</span>
        <NavIcon name="chevron" className={`h-4 w-4 ${open ? "rotate-180" : ""}`} />
      </button>
      <div id="settings-nav-panel" className={`${open ? "block" : "hidden"} space-y-1 md:block`}>
        <div className="flex flex-col gap-1 md:flex-row md:items-center">
          <label className="relative block md:order-last md:ml-auto md:w-56">
            <span className="sr-only">ค้นหาหน้าตั้งค่า</span>
            <NavIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="ค้นหาการตั้งค่า"
              className="min-h-11 w-full rounded-md border border-[var(--border)] bg-white pl-9 pr-3 text-sm"
            />
          </label>
          {!searching && (
            <div role="group" aria-label="กลุ่มการตั้งค่า" className="flex flex-wrap gap-1">
              {groups.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === groupId}
                  onClick={() => setPicked({ path: pathname, group: item.id })}
                  className={`${CHIP} ${chipTone(item.id === groupId)}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          role="group"
          aria-label={searching ? "ผลการค้นหา" : `หน้าในกลุ่ม${group?.label ?? ""}`}
          className="flex flex-wrap gap-1 border-t border-[var(--border)] pt-1"
        >
          {shown.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              onClick={handleNavigate}
              aria-current={tab === active ? "page" : undefined}
              className={`${CHIP} ${chipTone(tab === active)}`}
            >
              {tab.label}
            </Link>
          ))}
          {searching && shown.length === 0 && (
            <p role="status" className="px-3 py-3 text-sm text-[var(--color-text-secondary)]">
              ไม่พบการตั้งค่า “{query.trim()}”
            </p>
          )}
        </div>
      </div>
    </nav>
  );
}
