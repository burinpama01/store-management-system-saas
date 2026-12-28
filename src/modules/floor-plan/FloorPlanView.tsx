"use client";

import { useState } from "react";
import type { FloorPlan } from "./types";
import { FloorPlanCanvas, floorMoney, floorTableName, tableStatusMeta, type FloorPlanTableSummary } from "./FloorPlanCanvas";

export type { FloorPlanTableSummary } from "./FloorPlanCanvas";

export interface FloorPlanViewProps {
  readonly plan: FloorPlan;
  readonly tables: readonly FloorPlanTableSummary[];
  readonly selectedTableId?: string | null;
  readonly onSelectTable?: (id: string) => void;
  readonly onQuickPrint?: (id: string) => void;
  readonly className?: string;
}

function sessionTime(value?: string | null): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
}

/** Published plan reader. It never mutates plan, table state, or print state. */
export function FloorPlanView({ plan, tables, selectedTableId, onSelectTable, onQuickPrint, className }: FloorPlanViewProps) {
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const selectedId = selectedTableId === undefined ? localSelected : selectedTableId;
  const selectedZone = selectedId ? plan.zones.find((item) => item.objects.some((object) =>
    object.kind === "table" && object.tableId === selectedId,
  )) : undefined;
  const zone = plan.zones.find((item) => item.id === activeZoneId) ?? selectedZone ?? plan.zones[0];
  if (!zone) return (
    <div className={`rounded-xl border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-600 ${className ?? ""}`}>
      ยังไม่มีแปลนร้านที่เผยแพร่ โปรดใช้รายการโต๊ะตามปกติ
    </div>
  );
  const byId = new Map(tables.filter((table) => table.isActive !== false).map((table) => [table.id, table]));
  const placed = zone.objects.flatMap((object) => {
    const table = object.kind === "table" && object.tableId ? byId.get(object.tableId) : undefined;
    return table ? [table] : [];
  });
  const selected = placed.find((table) => table.id === selectedId);
  function chooseTable(id: string) {
    if (!byId.has(id)) return;
    setLocalSelected(id);
    onSelectTable?.(id);
  }
  const canSelect = Boolean(onSelectTable || onQuickPrint);
  const time = sessionTime(selected?.sessionStartedAt);
  const expires = sessionTime(selected?.expiresAt);
  return (
    <section className={`min-w-0 space-y-3 ${className ?? ""}`} aria-label="แปลนร้าน">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="เลือกโซน">
        {plan.zones.map((item) => (
          <button type="button" key={item.id}
            aria-pressed={item.id === zone.id}
            onClick={() => setActiveZoneId(item.id)}
            className={`min-h-11 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-orange-600 ${item.id === zone.id ? "border-orange-700 bg-orange-50 text-orange-900" : "border-gray-300 bg-white text-gray-700"}`}
          >{item.name}</button>
        ))}
      </div>
      <FloorPlanCanvas zone={zone} tables={tables} selectedTableId={selectedId}
        onSelectTable={canSelect ? chooseTable : undefined} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600" aria-label="คำอธิบายสถานะโต๊ะ">
        {["available", "occupied", "reserved", "cleaning"].map((status) => {
          const meta = tableStatusMeta({ id: status, status });
          return <span key={status} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-full border" aria-hidden="true"
              style={{ backgroundColor: meta.fill, borderColor: meta.stroke }} />{meta.label}
          </span>;
        })}
      </div>
      {selected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 p-3">
          <div className="min-w-0">
            <p className="font-semibold text-gray-900">{floorTableName(selected)} <span className="text-xs font-normal text-gray-600">· {tableStatusMeta(selected).label}</span></p>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-700">
              {selected.seats != null ? <span>{selected.seats} ที่นั่ง</span> : null}
              {selected.unpaidTotal != null && Number.isFinite(selected.unpaidTotal)
                ? <span className={selected.unpaidTotal > 0 ? "font-semibold text-red-800" : undefined}>ยอดค้าง {floorMoney(selected.unpaidTotal)}</span> : null}
              {selected.unpaidCount != null ? <span>{selected.unpaidCount} รายการค้าง</span> : null}
              {time ? <span>เปิดโต๊ะ {time}</span> : null}
              {expires ? <span>หมดเวลา {expires}</span> : null}
              {selected.prepPending ? <span className="font-semibold text-amber-900">มีรายการรอเตรียม{typeof selected.prepPending === "number" ? ` ${selected.prepPending}` : ""}</span> : null}
            </div>
          </div>
          {onQuickPrint ? (
            <button type="button" onClick={() => onQuickPrint(selected.id)}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-orange-700 px-4 text-sm font-semibold text-white hover:bg-orange-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M6 9V3h12v6M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M6 14h12v7H6z" />
                <path d="M18 12h1" />
              </svg>
              พิมพ์เร็ว
            </button>
          ) : null}
        </div>
      ) : null}
      {placed.length === 0 ? (
        <p className="text-sm text-gray-600">โซนนี้ยังไม่มีโต๊ะที่เปิดใช้งาน</p>
      ) : canSelect ? (
        <details className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <summary className="min-h-7 cursor-pointer font-medium text-gray-700">รายการโต๊ะในโซน ({placed.length})</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {placed.map((table) => (
              <button key={table.id} type="button" onClick={() => chooseTable(table.id)}
                aria-pressed={selectedId === table.id}
                className="min-h-11 rounded-lg border border-gray-300 px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-orange-600"
              >
                <span className="block font-medium text-gray-900">{floorTableName(table)}</span>
                <span className="block text-xs text-gray-600">{tableStatusMeta(table).label}
                  {table.unpaidTotal != null && Number.isFinite(table.unpaidTotal) ? ` · ยอดค้าง ${floorMoney(table.unpaidTotal)}` : ""}
                </span>
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
