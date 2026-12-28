"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { FloorPlanCanvas, tableStatusMeta } from "@/modules/floor-plan/FloorPlanCanvas";
import type { FloorObject, FloorZone } from "@/modules/floor-plan/types";
import type { PublicFloorPlanSnapshot } from "./public-floor-plan-types";

export interface PublicFloorPlanBlockProps {
  readonly siteSlug: string;
  readonly title: string;
  readonly editorMode?: boolean;
  readonly preview?: PublicFloorPlanSnapshot | null;
}

export const PUBLIC_FLOOR_PLAN_POLL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 12_000;

const STATUSES = ["available", "occupied", "reserved", "cleaning"] as const;
type PublicStatus = typeof STATUSES[number];
const statusSet: ReadonlySet<string> = new Set(STATUSES);
const kinds: ReadonlySet<string> = new Set(["table", "door", "wall", "bar", "plant", "restroom", "label"]);

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}
function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function shortText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 80;
}
function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

/** Defensive client projection. Never carry arbitrary table/geometry properties
 * into state or the shared map renderer, including arbitrary decor labels.
 * The public route independently applies the authorization and projection.
 */
export function projectPublicFloorPlanSnapshot(raw: unknown): PublicFloorPlanSnapshot | null {
  if (!record(raw) || !record(raw.plan) || !Array.isArray(raw.plan.zones) || raw.plan.zones.length > 20
    || !Array.isArray(raw.tables) || raw.tables.length > 500) return null;

  const tables: PublicFloorPlanSnapshot["tables"] = [];
  const tableIds = new Set<string>();
  for (const table of raw.tables) {
    if (!record(table) || !identifier(table.id) || !shortText(table.number) || tableIds.has(table.id)
      || (table.seats !== null && (!finite(table.seats, 0, 100) || !Number.isInteger(table.seats)))
      || typeof table.status !== "string" || !statusSet.has(table.status)) return null;
    tableIds.add(table.id);
    tables.push({ id: table.id, number: table.number, seats: table.seats as number | null, status: table.status as PublicStatus });
  }

  const zones: FloorZone[] = [];
  const zoneIds = new Set<string>();
  const objectIds = new Set<string>();
  const placedIds = new Set<string>();
  let objectCount = 0;
  for (const zone of raw.plan.zones) {
    if (!record(zone) || !identifier(zone.id) || zoneIds.has(zone.id) || !shortText(zone.name)
      || !finite(zone.width, 100, 5000) || !finite(zone.height, 100, 5000) || !Array.isArray(zone.objects)) return null;
    zoneIds.add(zone.id);
    const objects: FloorObject[] = [];
    for (const object of zone.objects) {
      if (++objectCount > 500 || !record(object) || !identifier(object.id) || objectIds.has(object.id)
        || typeof object.kind !== "string" || !kinds.has(object.kind)
        || !finite(object.width, 1, zone.width) || !finite(object.height, 1, zone.height)
        || !finite(object.x, 0, zone.width) || !finite(object.y, 0, zone.height)
        || object.x + object.width > zone.width || object.y + object.height > zone.height
        || !finite(object.rotation, 0, 360) || object.rotation >= 360) return null;
      objectIds.add(object.id);
      const projected: FloorObject = {
        id: object.id, kind: object.kind as FloorObject["kind"], x: object.x, y: object.y,
        width: object.width, height: object.height, rotation: object.rotation,
      };
      if (object.kind === "table") {
        if (!identifier(object.tableId) || placedIds.has(object.tableId)
          || (object.shape !== undefined && object.shape !== "rect" && object.shape !== "round")) return null;
        placedIds.add(object.tableId);
        if (!tableIds.has(object.tableId)) continue; // never invent a status for a missing table
        objects.push({ ...projected, tableId: object.tableId, ...(object.shape ? { shape: object.shape } : {}) });
      } else if (object.kind !== "label") {
        // Free-form labels are internal editor content, not public floor plan data.
        // Other decor uses the renderer's fixed generic symbol/label.
        objects.push(projected);
      }
    }
    zones.push({ id: zone.id, name: zone.name, width: zone.width, height: zone.height, objects });
  }
  return { plan: { zones }, tables: tables.filter((table) => placedIds.has(table.id)) };
}

const SAMPLE: PublicFloorPlanSnapshot = {
  plan: { zones: [
    {
      id: "sample-zone-1", name: "โซนในร้าน", width: 600, height: 360,
      objects: [
        { id: "sample-bar", kind: "bar", x: 20, y: 12, width: 160, height: 48, rotation: 0 },
        { id: "sample-plant", kind: "plant", x: 525, y: 15, width: 45, height: 45, rotation: 0 },
        { id: "sample-object-1", kind: "table", tableId: "sample-table-1", x: 90, y: 100, width: 120, height: 95, rotation: 0, shape: "round" },
        { id: "sample-object-2", kind: "table", tableId: "sample-table-2", x: 345, y: 100, width: 130, height: 90, rotation: 0, shape: "rect" },
        { id: "sample-object-3", kind: "table", tableId: "sample-table-3", x: 90, y: 240, width: 130, height: 80, rotation: 0, shape: "rect" },
        { id: "sample-object-4", kind: "table", tableId: "sample-table-4", x: 345, y: 230, width: 100, height: 100, rotation: 0, shape: "round" },
      ],
    },
    {
      id: "sample-zone-2", name: "โซนสวน", width: 400, height: 260,
      objects: [
        { id: "sample-object-5", kind: "table", tableId: "sample-table-5", x: 95, y: 70, width: 115, height: 115, rotation: 0, shape: "round" },
        { id: "sample-plant-2", kind: "plant", x: 300, y: 40, width: 55, height: 55, rotation: 0 },
      ],
    },
  ] },
  tables: [
    { id: "sample-table-1", number: "1", seats: 4, status: "available" },
    { id: "sample-table-2", number: "2", seats: 6, status: "occupied" },
    { id: "sample-table-3", number: "3", seats: 4, status: "reserved" },
    { id: "sample-table-4", number: "4", seats: 2, status: "cleaning" },
    { id: "sample-table-5", number: "5", seats: 4, status: "available" },
  ],
};

type LiveState =
  | { kind: "loading" }
  | { kind: "ready"; snapshot: PublicFloorPlanSnapshot; checkedAt: number }
  | { kind: "unavailable" }
  | { kind: "off" };

const CARD_STYLE: CSSProperties = {
  background: "var(--w-surface, #fff)",
  color: "var(--w-text, #182029)",
  borderRadius: "var(--w-radius, 12px)",
  padding: 16,
  minWidth: 0,
  maxWidth: "100%",
  overflowWrap: "anywhere",
};
const OUTLINE_STYLE = "1px solid color-mix(in srgb, var(--w-text, #182029) 20%, transparent)";
const BUTTON_STYLE: CSSProperties = {
  minHeight: 44,
  padding: "7px 13px",
  borderRadius: "var(--w-radius, 12px)",
  border: OUTLINE_STYLE,
  background: "var(--w-surface, #fff)",
  color: "inherit",
  cursor: "pointer",
  fontFamily: "inherit",
  fontWeight: 500,
  fontSize: 14,
};

function FloorStatusContent({ snapshot }: { snapshot: PublicFloorPlanSnapshot }) {
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const zone = snapshot.plan.zones.find((item) => item.id === selectedZoneId) ?? snapshot.plan.zones[0];
  const byId = new Map(snapshot.tables.map((table) => [table.id, table]));
  const placed = zone?.objects.flatMap((object) => {
    const table = object.kind === "table" && object.tableId ? byId.get(object.tableId) : undefined;
    return table ? [table] : [];
  }) ?? [];
  if (!zone) return <p style={{ margin: 0, fontSize: 14 }}>ยังไม่มีแปลนร้านที่แสดงได้</p>;

  return (
    <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
      <div role="group" aria-label="เลือกโซน"
        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {snapshot.plan.zones.map((item) => (
          <button key={item.id} type="button" aria-pressed={zone.id === item.id}
            onClick={() => setSelectedZoneId(item.id)}
            className="focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              ...BUTTON_STYLE,
              ...(zone.id === item.id ? { border: "2px solid var(--w-primary, #405849)", fontWeight: 700 } : {}),
              overflowWrap: "anywhere", maxWidth: "100%",
            }}
          >{item.name}</button>
        ))}
      </div>
      <FloorPlanCanvas zone={zone} tables={snapshot.tables} />
      <div aria-label="คำอธิบายสถานะโต๊ะ" style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 13 }}>
        {STATUSES.map((status) => {
          const meta = tableStatusMeta({ id: status, status });
          return <span key={status} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: "50%", background: meta.fill, border: `1px solid ${meta.stroke}` }} />
            {meta.label}
          </span>;
        })}
      </div>
      {placed.length ? (
        <ul role="list" aria-label={`โต๊ะในโซน ${zone.name}`} style={{
          display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
          listStyle: "none", margin: 0, padding: 0,
        }}>
          {placed.map((table) => {
            const meta = tableStatusMeta(table);
            return (
              <li key={table.id} style={{
                border: OUTLINE_STYLE, borderRadius: "var(--w-radius, 12px)", padding: "10px 12px",
                display: "grid", gap: 5, minWidth: 0, overflowWrap: "anywhere",
              }}>
                <p style={{ fontWeight: 700, margin: 0 }}>โต๊ะ {table.number}</p>
                {table.seats !== null ? <p style={{ fontSize: 13, margin: 0 }}>{table.seats} ที่นั่ง</p> : null}
                <span style={{
                  justifySelf: "start", fontSize: 12, borderRadius: 99, padding: "2px 9px", color: "#0f172a",
                  background: meta.fill, border: `1px solid ${meta.stroke}`,
                }}>{meta.label}</span>
              </li>
            );
          })}
        </ul>
      ) : <p style={{ fontSize: 14, margin: 0 }}>ยังไม่มีข้อมูลสถานะโต๊ะในโซนนี้</p>}
    </div>
  );
}

function Disclaimer() {
  return <p style={{ fontSize: 12, lineHeight: 1.5, margin: "12px 0 0" }}>
    สถานะโต๊ะเป็นข้อมูลเพื่อประกอบการตัดสินใจ อาจเปลี่ยนแปลงได้ ไม่ใช่การจองหรือการยืนยันโต๊ะ
  </p>;
}

function LiveFloorPlanBlock({ siteSlug, onOff }: { siteSlug: string; onOff: () => void }) {
  const [state, setState] = useState<LiveState>({ kind: "loading" });
  const refreshRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let disposed = false;
    let off = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    interface Request {
      controller: AbortController;
      timeout?: ReturnType<typeof setTimeout>;
    }
    let active: Request | null = null;
    const isVisible = () => document.visibilityState !== "hidden";
    const isCurrent = (request: Request) => !disposed && active === request && !request.controller.signal.aborted && isVisible();

    function cancel() {
      if (pollTimer !== undefined) clearTimeout(pollTimer);
      pollTimer = undefined;
      if (active) {
        if (active.timeout !== undefined) clearTimeout(active.timeout);
        active.controller.abort();
        active = null;
      }
    }

    function schedule() {
      if (disposed || off || !isVisible()) return;
      pollTimer = setTimeout(() => void load(false), PUBLIC_FLOOR_PLAN_POLL_MS);
    }

    async function load(clear = false) {
      if (disposed || off || !isVisible()) return;
      cancel();
      const request: Request = { controller: new AbortController() };
      active = request;
      if (clear) setState({ kind: "loading" });
      request.timeout = setTimeout(() => {
        if (!isCurrent(request)) return;
        active = null;
        request.controller.abort();
        setState({ kind: "unavailable" });
        schedule();
      }, REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/store-website/${encodeURIComponent(siteSlug)}/table-status`, {
          method: "GET", cache: "no-store", credentials: "omit", signal: request.controller.signal,
        });
        if (!isCurrent(request)) return;
        if (response.status === 404) {
          // Explicitly disabled/unpublished. Do not continue polling this mounted block.
          off = true;
          setState({ kind: "off" });
          onOff();
          return;
        }
        if (!response.ok) throw new Error("unavailable");
        const raw: unknown = await response.json();
        if (!isCurrent(request)) return;
        const snapshot = projectPublicFloorPlanSnapshot(raw);
        if (!snapshot) throw new Error("invalid snapshot");
        setState({ kind: "ready", snapshot, checkedAt: Date.now() });
      } catch {
        if (isCurrent(request)) setState({ kind: "unavailable" });
      } finally {
        if (active === request) {
          if (request.timeout !== undefined) clearTimeout(request.timeout);
          active = null;
          schedule();
        }
      }
    }

    function onVisibility() {
      if (!isVisible()) {
        cancel();
        if (!off) setState({ kind: "loading" });
      } else if (!off) {
        void load(true);
      }
    }

    refreshRef.current = () => void load(true);
    document.addEventListener("visibilitychange", onVisibility);
    if (isVisible()) void load();
    return () => {
      disposed = true;
      cancel();
      refreshRef.current = () => undefined;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [siteSlug, onOff]);

  if (state.kind === "off") return null;
  const refresh = state.kind !== "loading" ? (
    <button type="button" className="focus-visible:outline-2 focus-visible:outline-offset-2"
      style={BUTTON_STYLE} onClick={() => refreshRef.current()}>รีเฟรชสถานะโต๊ะ</button>
  ) : null;
  const checkedAt = state.kind === "ready" ? new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit",
  }).format(new Date(state.checkedAt)) : null;

  return (
    <>
      {state.kind === "loading" ? <p role="status" style={{ fontSize: 14, margin: 0 }}>กำลังตรวจสอบสถานะโต๊ะ...</p> : null}
      {state.kind === "unavailable" ? (
        <div style={{ display: "grid", justifyItems: "start", gap: 8 }}>
          <p role="status" style={{ fontSize: 14, margin: 0 }}>ไม่สามารถตรวจสอบสถานะโต๊ะได้ชั่วคราว กรุณาลองใหม่หรือสอบถามทางร้าน</p>
          {refresh}
        </div>
      ) : null}
      {state.kind === "ready" ? (
        <>
          <FloorStatusContent snapshot={state.snapshot} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
            <p style={{ fontSize: 12, margin: 0 }}>ตรวจสอบล่าสุด {checkedAt} น.</p>
            {refresh}
          </div>
        </>
      ) : null}
      <Disclaimer />
    </>
  );
}

/** Unmount the live content while collapsed: no initial request, polling, or
 * retained table snapshot until the visitor deliberately opens the disclosure.
 * A keyed shell also resets expansion/off state when slug or mode changes.
 */
function CollapsibleFloorPlanBlock({ siteSlug, title, editorMode, preview }: PublicFloorPlanBlockProps) {
  const [open, setOpen] = useState(false);
  const [off, setOff] = useState(false);
  const onOff = useCallback(() => setOff(true), []);
  const headingId = `public-floor-title-${useId()}`;
  const contentId = `public-floor-content-${useId()}`;
  if (off) return null;

  return (
    <section aria-labelledby={headingId} style={CARD_STYLE}>
      <h2 style={{ margin: 0, fontSize: 18 }}>
        <button type="button" aria-expanded={open} aria-controls={contentId}
          onClick={() => setOpen((value) => !value)}
          className="focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{
            ...BUTTON_STYLE, width: "100%", display: "flex", gap: 12,
            alignItems: "center", justifyContent: "space-between", textAlign: "start",
            fontSize: 16, fontWeight: 700,
          }}>
          <span style={{ display: "grid", gap: 3, minWidth: 0, overflowWrap: "anywhere" }}>
            <span id={headingId}>{title.trim() || "สถานะโต๊ะในร้าน"}</span>
            <span style={{ fontSize: 13, fontWeight: 400 }}>{open ? "ซ่อนผังและสถานะโต๊ะ" : "ดูผังและสถานะโต๊ะ"}</span>
          </span>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
            style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : undefined }}>
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </h2>
      <div id={contentId} hidden={!open} style={{ marginTop: open ? 12 : 0 }}>
        {open ? editorMode ? <EditorFloorPlanPreview preview={preview} /> :
          <LiveFloorPlanBlock siteSlug={siteSlug} onOff={onOff} /> : null}
      </div>
    </section>
  );
}

function EditorFloorPlanPreview({ preview }: Pick<PublicFloorPlanBlockProps, "preview">) {
  const sample = preview == null;
  const snapshot = sample ? SAMPLE : projectPublicFloorPlanSnapshot(preview);
  return (
    <>
      <p style={{ margin: "0 0 12px", fontWeight: 600, fontSize: 13 }}>
        {sample ? "ข้อมูลสมมติสำหรับตัวอย่างเท่านั้น ไม่ใช่สถานะโต๊ะจริง" : "ตัวอย่างแปลนสำหรับจัดหน้าเว็บไซต์ ไม่ใช่สถานะสด"}
      </p>
      {snapshot ? <FloorStatusContent snapshot={snapshot} /> : <p style={{ fontSize: 14, margin: 0 }}>ยังไม่สามารถแสดงตัวอย่างแปลนได้</p>}
      <Disclaimer />
    </>
  );
}

export function PublicFloorPlanBlock(props: PublicFloorPlanBlockProps) {
  if (!props.editorMode && !props.siteSlug.trim()) return null;
  return <CollapsibleFloorPlanBlock key={`${props.editorMode ? "editor" : "public"}:${props.siteSlug}`} {...props} />;
}
