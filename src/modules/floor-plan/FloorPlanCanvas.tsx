"use client";

import { useId, type PointerEvent, type Ref } from "react";
import type { FloorObject, FloorZone } from "./types";
import { OBJECT_NAMES } from "./editor-utils";
import { tableDisplayName } from "@/shared/utils/table-name";

export interface FloorPlanTableSummary {
  readonly id: string;
  readonly number?: string | number;
  readonly label?: string | null;
  readonly seats?: number | null;
  readonly status?: string;
  readonly isActive?: boolean;
  readonly unpaidTotal?: number | null;
  readonly unpaidCount?: number | null;
  readonly sessionStartedAt?: string | null;
  readonly expiresAt?: string | null;
  readonly prepPending?: boolean | number | null;
}

const STATUS_META: Record<string, { label: string; fill: string; stroke: string }> = {
  available: { label: "ว่าง", fill: "#dcfce7", stroke: "#15803d" },
  occupied: { label: "มีลูกค้า", fill: "#ffedd5", stroke: "#c2410c" },
  reserved: { label: "จอง", fill: "#ede9fe", stroke: "#6d28d9" },
  cleaning: { label: "กำลังเก็บ", fill: "#e5e7eb", stroke: "#4b5563" },
  inactive: { label: "ไม่เปิดใช้", fill: "#f3f4f6", stroke: "#9ca3af" },
  unknown: { label: "ไม่ทราบสถานะ", fill: "#f8fafc", stroke: "#64748b" },
};

export function tableStatusMeta(table?: FloorPlanTableSummary) {
  if (table?.isActive === false) return STATUS_META.inactive;
  return STATUS_META[table?.status ?? "unknown"] ?? STATUS_META.unknown;
}

export function floorTableName(table?: FloorPlanTableSummary): string {
  return table?.number !== undefined ? `โต๊ะ ${tableDisplayName({ number: table.number, label: table.label })}`
    : table?.label?.trim() || "โต๊ะไม่พบในระบบ";
}

export const floorMoney = (amount: number) => new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(amount);

export function objectTitle(object: FloorObject, table?: FloorPlanTableSummary): string {
  if (object.kind === "table") {
    return `${floorTableName(table)} · ${tableStatusMeta(table).label}${table?.seats != null ? ` · ${table.seats} ที่นั่ง` : ""}${table?.unpaidTotal != null && Number.isFinite(table.unpaidTotal) ? ` · ยอดค้าง ${floorMoney(table.unpaidTotal)}` : ""}`;
  }
  return object.label?.trim() || OBJECT_NAMES[object.kind];
}

const cut = (text: string, length: number) => text.length > length ? `${text.slice(0, length - 1)}…` : text;
function fontFor(width: number, height: number, text: string, ratio: number = 0.28): number {
  return Math.max(1, Math.min(22, height * ratio, width * 0.88 / Math.max(1, text.length * 0.6)));
}

/** Decorative chairs never enlarge the clickable table geometry. Small or odd
 * actual seat counts are shown exactly; very large tables show at most eight
 * glyphs while their complete seat count remains in the accessible details.
 */
function TableChairs({ object, seats }: { object: FloorObject; seats?: number | null }) {
  const count = seats != null && Number.isFinite(seats) ? Math.min(8, Math.max(0, Math.floor(seats))) : 0;
  if (!count) return null;
  const w = object.width;
  const h = object.height;
  const size = Math.max(.2, Math.min(20, Math.min(w, h) * .18));
  const chairWidth = size;
  const chairHeight = size * .65;
  const space = chairHeight * .85;
  const points: Array<{ x: number; y: number; rotation: number }> = [];
  if (object.shape === "round") {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + i * 2 * Math.PI / count;
      points.push({
        x: w / 2 + (w / 2 + space) * Math.cos(angle),
        y: h / 2 + (h / 2 + space) * Math.sin(angle),
        rotation: angle * 180 / Math.PI + 90,
      });
    }
  } else {
    const sides = w >= h ? ["top", "bottom", "left", "right"] : ["left", "right", "top", "bottom"];
    const totals = [0, 0, 0, 0];
    for (let i = 0; i < count; i++) totals[i % 4]++;
    sides.forEach((side, sideIndex) => {
      const n = totals[sideIndex];
      for (let i = 0; i < n; i++) {
        const at = (i + 1) / (n + 1);
        points.push({
          x: side === "left" ? -space : side === "right" ? w + space : w * at,
          y: side === "top" ? -space : side === "bottom" ? h + space : h * at,
          rotation: side === "left" || side === "right" ? 90 : 0,
        });
      }
    });
  }
  return (
    <g aria-hidden="true" pointerEvents="none">
      {points.map((point, i) => (
        <rect key={i} data-floor-chair="" x={-chairWidth / 2} y={-chairHeight / 2}
          width={chairWidth} height={chairHeight} rx={chairHeight / 4}
          fill="#f8fafc" stroke="#64748b" strokeWidth="1.1" vectorEffect="non-scaling-stroke"
          transform={`translate(${point.x} ${point.y}) rotate(${point.rotation})`} />
      ))}
    </g>
  );
}

function ObjectShape({ object, table, selected }: { object: FloorObject; table?: FloorPlanTableSummary; selected: boolean }) {
  const { kind, width: w, height: h } = object;
  const strokeWidth = Math.min(2.5, Math.max(1, Math.min(w, h) / 22));
  if (kind === "table") {
    const meta = tableStatusMeta(table);
    const title = cut(floorTableName(table), 24);
    const unpaidTotal = table?.unpaidTotal;
    const unpaid = unpaidTotal != null && Number.isFinite(unpaidTotal) ? floorMoney(unpaidTotal) : undefined;
    const amount = unpaid ? `ค้าง ${unpaid}` : undefined;
    const textWidth = object.rotation % 180 === 0 ? w : Math.min(w, h);
    const textHeight = object.rotation % 180 === 0 ? h : Math.min(w, h);
    const hasSecondLine = textHeight >= 28;
    const common = {
      fill: meta.fill,
      stroke: selected ? "#0f172a" : meta.stroke,
      strokeWidth: selected ? strokeWidth + 2 : strokeWidth,
      strokeDasharray: table === undefined || table.isActive === false ? "5 3" : undefined,
      vectorEffect: "non-scaling-stroke" as const,
    };
    return <>
      <TableChairs object={object} seats={table?.seats} />
      {object.shape === "round"
        ? <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...common} />
        : <rect width={w} height={h} rx={Math.min(12, w / 8, h / 8)} {...common} />}
      {/* Keep table labels upright even if furniture is rotated in the plan. */}
      <g transform={`rotate(${-object.rotation} ${w / 2} ${h / 2})`}>
        <text x={w / 2} y={hasSecondLine ? h / 2 - textHeight * .10 : h / 2} textAnchor="middle" dominantBaseline="central"
          fill="#0f172a" fontWeight="600" fontSize={fontFor(textWidth, textHeight, title, hasSecondLine ? 0.25 : 0.4)}>{title}</text>
        {hasSecondLine ? (
          <text x={w / 2} y={h / 2 + textHeight * .16} textAnchor="middle" dominantBaseline="central"
            fill={unpaidTotal != null && unpaidTotal > 0 ? "#991b1b" : "#334155"}
            fontWeight={unpaidTotal != null && unpaidTotal > 0 ? "700" : "500"}
            fontSize={fontFor(textWidth, textHeight, amount ?? meta.label, 0.20)}
          >{amount ?? meta.label}</text>
        ) : null}
      </g>
    </>;
  }
  const label = cut(object.label?.trim() || OBJECT_NAMES[kind], 24);
  const decorClass: Record<Exclude<FloorObject["kind"], "table">, { fill: string; stroke: string; mark?: string }> = {
    door: { fill: "#fef3c7", stroke: "#a16207", mark: "ประตู" },
    wall: { fill: "#475569", stroke: "#334155" },
    bar: { fill: "#e7e5e4", stroke: "#57534e", mark: "เคาน์เตอร์" },
    plant: { fill: "#dcfce7", stroke: "#15803d" },
    restroom: { fill: "#dbeafe", stroke: "#1d4ed8", mark: "WC" },
    label: { fill: "transparent", stroke: "transparent" },
  };
  const meta = decorClass[kind];
  const outline = selected ? "#c2410c" : meta.stroke;
  if (kind === "plant") {
    return <>
      <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={meta.fill}
        stroke={outline} strokeWidth={selected ? 3 : strokeWidth} vectorEffect="non-scaling-stroke" />
      <circle cx={w / 2} cy={h / 2} r={Math.min(w, h) / 5} fill="#15803d" />
    </>;
  }
  return <>
    <rect width={w} height={h} rx={kind === "wall" ? 0 : Math.min(6, w / 10, h / 10)}
      fill={meta.fill} stroke={outline} strokeDasharray={kind === "label" && selected ? "4 3" : undefined}
      strokeWidth={selected ? 3 : strokeWidth} vectorEffect="non-scaling-stroke" />
    {kind === "wall" && !object.label ? null : (
      <text x={w / 2} y={h / 2} textAnchor="middle" dominantBaseline="central"
        fill={kind === "wall" ? "#ffffff" : "#334155"} fontSize={fontFor(w, h, object.label ? label : meta.mark ?? label, 0.40)}
        fontWeight="500">{object.label ? label : meta.mark ?? label}</text>
    )}
  </>;
}

interface FloorPlanCanvasProps {
  zone: FloorZone;
  tables: readonly FloorPlanTableSummary[];
  selectedObjectId?: string | null;
  selectedTableId?: string | null;
  /** Editor only: stale/inactive placements must remain visible for removal. */
  showInvalidTables?: boolean;
  showGrid?: boolean;
  svgRef?: Ref<SVGSVGElement>;
  onSelectObject?: (id: string) => void;
  onSelectTable?: (id: string) => void;
  onObjectPointerDown?: (event: PointerEvent<SVGGElement>, object: FloorObject) => void;
  onPointerMove?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerCancel?: (event: PointerEvent<SVGSVGElement>) => void;
}

/** Shared, dependency-free 2D geometry renderer for both editor and POS. */
export function FloorPlanCanvas({
  zone, tables, selectedObjectId, selectedTableId, showInvalidTables = false, showGrid = false,
  svgRef, onSelectObject, onSelectTable, onObjectPointerDown, onPointerMove, onPointerUp, onPointerCancel,
}: FloorPlanCanvasProps) {
  const gridId = `floor-grid-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const byId = new Map(tables.map((table) => [table.id, table]));
  const gridStep = Math.max(10, Math.round(Math.min(zone.width, zone.height) / 20));
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50" style={{ height: "clamp(15rem, 48vw, 34rem)" }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${zone.width} ${zone.height}`}
        preserveAspectRatio="xMidYMid meet"
        className="block h-full w-full"
        role="group"
        aria-label={`แปลนโซน ${zone.name}`}
        style={onObjectPointerDown ? { touchAction: "none", userSelect: "none" } : undefined}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
      >
        {showGrid ? (
          <defs>
            <pattern id={gridId} patternUnits="userSpaceOnUse" width={gridStep} height={gridStep}>
              <path d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`} fill="none" stroke="#e2e8f0" strokeWidth="1" />
            </pattern>
          </defs>
        ) : null}
        <rect width={zone.width} height={zone.height} fill="#ffffff" />
        {showGrid ? <rect width={zone.width} height={zone.height} fill={`url(#${gridId})`} /> : null}
        {zone.objects.map((object) => {
          const table = object.kind === "table" && object.tableId ? byId.get(object.tableId) : undefined;
          if (!showInvalidTables && object.kind === "table" && (!table || table.isActive === false)) return null;
          const activate = onSelectObject ? () => onSelectObject(object.id)
            : table && table.isActive !== false && onSelectTable ? () => onSelectTable(table.id) : undefined;
          const selected = selectedObjectId === object.id
            || Boolean(object.tableId && selectedTableId === object.tableId);
          const label = objectTitle(object, table);
          return (
            <g key={object.id}
              transform={`translate(${object.x} ${object.y}) rotate(${object.rotation} ${object.width / 2} ${object.height / 2})`}
              role={activate ? "button" : "img"}
              tabIndex={activate ? 0 : undefined}
              aria-label={label}
              aria-pressed={activate ? selected : undefined}
              data-object-id={object.id}
              data-table-id={object.kind === "table" ? object.tableId : undefined}
              className={activate ? "cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700" : undefined}
              style={onObjectPointerDown ? { cursor: "grab" } : undefined}
              onClick={activate}
              onKeyDown={activate ? (event) => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); }
              } : undefined}
              onPointerDown={onObjectPointerDown ? (event) => onObjectPointerDown(event, object) : undefined}
            >
              <title>{label}</title>
              <ObjectShape object={object} table={table} selected={selected} />
            </g>
          );
        })}
        <rect width={zone.width} height={zone.height} fill="none" stroke="#cbd5e1" vectorEffect="non-scaling-stroke" pointerEvents="none" />
      </svg>
    </div>
  );
}
