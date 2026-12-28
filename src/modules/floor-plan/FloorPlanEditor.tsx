"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import type { Table } from "@/modules/stores/types";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import type { FloorObject, FloorPlan, FloorPlanEditorSnapshot, FloorZone } from "./types";
import { publishFloorPlanAction, saveFloorPlanDraftAction } from "@/app/(dashboard)/settings/tables/floor-plan-actions";
import { FloorPlanCanvas, floorTableName, objectTitle } from "./FloorPlanCanvas";
import { FloorPlanView } from "./FloorPlanView";
import {
  constrainObject, countObjects, createObject, createZone, geometryWarnings, MAX_OBJECTS,
  MAX_ZONES, OBJECT_NAMES, placedTableIds, recordHistory, redoHistory, resizeZone,
  samePlan, startHistory, undoHistory, updateObject, updateZone,
} from "./editor-utils";

export interface FloorPlanEditorProps {
  readonly tables: readonly Table[];
  readonly initialSnapshot: FloorPlanEditorSnapshot;
  /** Optional injection for isolated editor tests; production uses server actions. */
  readonly onSaveDraft?: typeof saveFloorPlanDraftAction;
  readonly onPublish?: typeof publishFloorPlanAction;
}

const ACTION_CLASS = "min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700";
const INPUT_CLASS = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-orange-700";
const PRIMARY_CLASS = "min-h-11 rounded-lg bg-orange-700 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-800 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700";

function id(): string {
  return globalThis.crypto?.randomUUID?.() ?? `floor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
function round(value: number): number { return Math.round(value * 10) / 10; }

/** Keep intermediate input text local, committing one meaningful history entry on blur/Enter. */
function NumberField({ label, value, min, max, onCommit }: {
  label: string; value: number; min: number; max: number; onCommit: (value: number) => void;
}) {
  const [local, setLocal] = useState<string | null>(null);
  const cancel = useRef(false);
  return (
    <label className="block min-w-0 text-xs font-medium text-gray-600">
      {label}
      <input className={INPUT_CLASS} type="number" min={min} max={max} step="any"
        value={local ?? String(round(value))}
        onChange={(event) => setLocal(event.currentTarget.value)}
        onBlur={() => {
          if (!cancel.current && local !== null && local.trim()) {
            const next = Number(local);
            if (Number.isFinite(next)) onCommit(Math.max(min, Math.min(max, next)));
          }
          cancel.current = false;
          setLocal(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { cancel.current = true; event.currentTarget.blur(); }
          else if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        }}
      />
    </label>
  );
}

function TextField({ label, value, required = false, onCommit }: {
  label: string; value: string; required?: boolean; onCommit: (value: string) => void;
}) {
  const [local, setLocal] = useState<string | null>(null);
  const cancel = useRef(false);
  return (
    <label className="block min-w-0 text-xs font-medium text-gray-600">
      {label}
      <input className={INPUT_CLASS} type="text" maxLength={80} required={required}
        value={local ?? value} onChange={(event) => setLocal(event.currentTarget.value)}
        onBlur={() => {
          const next = local?.trim();
          if (!cancel.current && next !== undefined && (!required || next)) onCommit(next);
          cancel.current = false;
          setLocal(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { cancel.current = true; event.currentTarget.blur(); }
          else if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        }}
      />
    </label>
  );
}

interface DragState {
  pointerId: number;
  zoneId: string;
  object: FloorObject;
  startX: number;
  startY: number;
}

function canvasPoint(svg: SVGSVGElement, zone: FloorZone, clientX: number, clientY: number) {
  const rect = svg.getBoundingClientRect();
  const scale = Math.min(rect.width / zone.width, rect.height / zone.height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  // SVG uses xMidYMid meet; account for the letterboxed whitespace.
  const left = rect.left + (rect.width - zone.width * scale) / 2;
  const top = rect.top + (rect.height - zone.height * scale) / 2;
  return { x: (clientX - left) / scale, y: (clientY - top) / scale };
}

type Busy = "save" | "publish" | null;

export function FloorPlanEditor({
  tables, initialSnapshot, onSaveDraft = saveFloorPlanDraftAction, onPublish = publishFloorPlanAction,
}: FloorPlanEditorProps) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [history, setHistory] = useState(() => startHistory(initialSnapshot.draft));
  const plan = history.present;
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const busyRef = useRef<Busy>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [confirmZoneId, setConfirmZoneId] = useState<string | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [preview, setPreview] = useState<FloorObject | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const zone = plan.zones.find((item) => item.id === activeZoneId) ?? plan.zones[0];
  const selected = zone?.objects.find((object) => object.id === selectedObjectId);
  const byId = useMemo(() => new Map(tables.map((table) => [table.id, table])), [tables]);
  const activeIds = useMemo(() => new Set(tables.filter((table) => table.isActive).map((table) => table.id)), [tables]);
  const placed = useMemo(() => placedTableIds(plan), [plan]);
  const unplaced = tables.filter((table) => table.isActive && !placed.has(table.id));
  const stale = plan.zones.flatMap((item) => item.objects.filter((object) =>
    object.kind === "table" && (!object.tableId || !activeIds.has(object.tableId)),
  ));
  const geometryByZone = useMemo(() => new Map(plan.zones.map((item) => [item.id, geometryWarnings(item)])), [plan]);
  const warnings = zone ? geometryByZone.get(zone.id) : undefined;
  const totalOverlaps = [...geometryByZone.values()].reduce((sum, item) => sum + item.overlaps.length, 0);
  const totalOverhangs = [...geometryByZone.values()].reduce((sum, item) => sum + item.overhangs.length, 0);
  const dirty = !samePlan(plan, snapshot.draft);
  const unpublished = !samePlan(snapshot.draft, snapshot.published);
  const disabled = busy !== null || preview !== null || Boolean(confirmZoneId) || confirmPublish;
  const maxObjects = countObjects(plan) >= MAX_OBJECTS;

  const renderZone = zone && preview
    ? { ...zone, objects: zone.objects.map((object) => object.id === preview.id ? preview : object) }
    : zone;

  function record(change: (current: FloorPlan) => FloorPlan) {
    if (busyRef.current) return;
    setHistory((current) => recordHistory(current, change(current.present)));
    setMessage(null);
    if (!conflict) setError(null);
  }

  function addZone() {
    const newId = id();
    record((current) => current.zones.length < MAX_ZONES
      ? { ...current, zones: [...current.zones, createZone(newId, current.zones.length)] }
      : current);
    setActiveZoneId(newId);
    setSelectedObjectId(null);
  }

  function chooseZone(zoneId: string) {
    setActiveZoneId(zoneId);
    setSelectedObjectId(null);
  }

  function removeZone(zoneId: string) {
    record((current) => ({ ...current, zones: current.zones.filter((item) => item.id !== zoneId) }));
    setConfirmZoneId(null);
    setActiveZoneId(null);
    setSelectedObjectId(null);
  }

  function addObject(kind: FloorObject["kind"], tableId?: string) {
    if (!zone || disabled) return;
    const objectId = id();
    record((current) => {
      if (countObjects(current) >= MAX_OBJECTS
        || (kind === "table" && (!tableId || !activeIds.has(tableId) || placedTableIds(current).has(tableId)))) return current;
      return updateZone(current, zone.id, (item) => ({
        ...item, objects: [...item.objects, createObject(item, objectId, kind, tableId)],
      }));
    });
    setSelectedObjectId(objectId);
  }

  function editObject(changes: Partial<FloorObject>) {
    if (!zone || !selected) return;
    record((current) => updateObject(current, zone.id, selected.id, changes));
  }

  function removeObject() {
    if (!zone || !selected) return;
    record((current) => updateZone(current, zone.id, (item) => ({
      ...item, objects: item.objects.filter((object) => object.id !== selected.id),
    })));
    setSelectedObjectId(null);
  }

  function moveToZone(targetId: string) {
    if (!zone || !selected || targetId === zone.id) return;
    const sourceId = zone.id;
    const objectId = selected.id;
    record((current) => {
      const original = current.zones.find((item) => item.id === sourceId)?.objects.find((object) => object.id === objectId);
      const target = current.zones.find((item) => item.id === targetId);
      if (!original || !target) return current;
      const without = updateZone(current, sourceId, (item) => ({
        ...item, objects: item.objects.filter((object) => object.id !== objectId),
      }));
      return updateZone(without, targetId, (item) => ({
        ...item, objects: [...item.objects, constrainObject(original, item)],
      }));
    });
    setActiveZoneId(targetId);
  }

  function startDrag(event: PointerEvent<SVGGElement>, object: FloorObject) {
    if (busyRef.current || !zone || !svgRef.current || dragRef.current || event.button !== 0) return;
    const point = canvasPoint(svgRef.current, zone, event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    setSelectedObjectId(object.id);
    dragRef.current = { pointerId: event.pointerId, zoneId: zone.id, object, startX: point.x, startY: point.y };
    setPreview(object);
    try { svgRef.current.setPointerCapture(event.pointerId); } catch { /* keyboard/numeric controls remain available */ }
  }

  function dragObject(event: PointerEvent<SVGSVGElement>): FloorObject | null {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !zone || zone.id !== drag.zoneId || !svgRef.current) return null;
    const point = canvasPoint(svgRef.current, zone, event.clientX, event.clientY);
    if (!point) return null;
    return constrainObject({
      ...drag.object,
      x: round(drag.object.x + point.x - drag.startX),
      y: round(drag.object.y + point.y - drag.startY),
    }, zone);
  }

  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const next = dragObject(event);
    if (next) setPreview(next);
  }

  function pointerEnd(event: PointerEvent<SVGSVGElement>, cancelled: boolean) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = cancelled ? null : dragObject(event) ?? preview;
    dragRef.current = null;
    setPreview(null);
    try { svgRef.current?.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    if (next && (next.x !== drag.object.x || next.y !== drag.object.y)) {
      record((current) => updateObject(current, drag.zoneId, drag.object.id, { x: next.x, y: next.y }));
    }
  }

  async function persist(kind: Exclude<Busy, null>) {
    if (busyRef.current || dragRef.current || stale.length || conflict || (kind === "publish" && (dirty || !unpublished))) return;
    busyRef.current = kind;
    setBusy(kind);
    setError(null);
    setMessage(null);
    setConflict(false);
    try {
      const result = kind === "save"
        ? await onSaveDraft({ storeId: snapshot.storeId, expectedDraftRevision: snapshot.draftRevision, plan })
        : await onPublish({
          storeId: snapshot.storeId,
          expectedDraftRevision: snapshot.draftRevision,
          expectedPublishedRevision: snapshot.publishedRevision,
        });
      if (!result.ok) {
        setError(result.error);
        setConflict(Boolean(result.conflict));
      } else {
        setSnapshot(result.snapshot);
        setHistory((current) => ({ ...current, present: result.snapshot.draft }));
        setMessage(kind === "save" ? "บันทึกฉบับร่างแล้ว ยังไม่เปลี่ยนแปลนที่ POS" : "เผยแพร่แปลนแล้ว POS จะใช้แปลนฉบับนี้");
      }
    } catch {
      setError("ไม่สามารถบันทึกหรือเผยแพร่แปลนได้ กรุณาลองอีกครั้ง");
    } finally {
      busyRef.current = null;
      setBusy(null);
      setConfirmPublish(false);
    }
  }

  return (
    <section className="min-w-0 space-y-4 print:hidden" aria-label="ตัวแก้ไขแปลนร้าน">
      <ConfirmDialog open={!!confirmZoneId} title="นำโซนออกจากแปลน"
        message="วัตถุในโซนนี้จะถูกนำออกจากฉบับร่าง โต๊ะจริงและ QR ของร้านจะไม่ถูกลบ สามารถย้อนกลับด้วยปุ่มเลิกทำได้"
        confirmLabel="นำโซนออก" danger
        onConfirm={() => { if (confirmZoneId) removeZone(confirmZoneId); }}
        onCancel={() => setConfirmZoneId(null)} />
      <ConfirmDialog open={confirmPublish} title="เผยแพร่แปลนร้าน"
        message="ฉบับร่างที่บันทึกแล้วจะเป็นแปลนใหม่ที่ POS ใช้งาน ไม่เปลี่ยนเลขโต๊ะ ออร์เดอร์ หรือ QR เดิม"
        confirmLabel="เผยแพร่" loading={busy === "publish"}
        onConfirm={() => persist("publish")} onCancel={() => { if (!busyRef.current) setConfirmPublish(false); }} />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">แปลนร้าน (Floor Plan)</h2>
          <p className="mt-1 text-xs text-gray-600">จัดวางโต๊ะเดิมและองค์ประกอบในร้านเป็น 2 มิติ แปลนร่างไม่กระทบ POS จนกว่าจะเผยแพร่</p>
          <p className="mt-2 text-xs text-gray-700" aria-live="polite">
            {dirty ? "มีการแก้ไขที่ยังไม่บันทึก" : `ฉบับร่าง v${snapshot.draftRevision}`}
            {" · "}{snapshot.publishedAt ? `เผยแพร่แล้ว v${snapshot.publishedRevision}` : "ยังไม่เผยแพร่"}
            {unpublished && !dirty ? " · มีฉบับร่างใหม่" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={disabled || !history.past.length} className={ACTION_CLASS}
            onClick={() => { setHistory(undoHistory); setMessage(null); if (!conflict) setError(null); }}>เลิกทำ</button>
          <button type="button" disabled={disabled || !history.future.length} className={ACTION_CLASS}
            onClick={() => { setHistory(redoHistory); setMessage(null); if (!conflict) setError(null); }}>ทำซ้ำ</button>
          <button type="button" disabled={disabled || !dirty || stale.length > 0 || conflict} className={ACTION_CLASS}
            onClick={() => persist("save")}>{busy === "save" ? "กำลังบันทึก..." : "บันทึกฉบับร่าง"}</button>
          <button type="button" disabled={disabled || dirty || !unpublished || stale.length > 0 || conflict} className={PRIMARY_CLASS}
            onClick={() => setConfirmPublish(true)}>{busy === "publish" ? "กำลังเผยแพร่..." : "เผยแพร่แปลน"}</button>
        </div>
      </div>
      {message ? <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{message}</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}
        {conflict ? " โปรดเปิดหน้าใหม่เพื่อตรวจสอบข้อมูลล่าสุดก่อนบันทึกต่อ ฉบับที่คุณแก้ยังอยู่บนหน้านี้" : ""}
      </p> : null}
      {stale.length > 0 ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
        มีตำแหน่งโต๊ะที่ไม่เปิดใช้งานหรือไม่อยู่ในระบบ {stale.length} จุด กรุณานำตำแหน่งเหล่านี้ออกจากแปลนก่อนบันทึกหรือเผยแพร่
      </p> : null}

      <fieldset disabled={disabled} className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="โซนในแปลน">
          {plan.zones.map((item) => (
            <button key={item.id} type="button" aria-pressed={zone?.id === item.id}
              className={`${ACTION_CLASS} ${zone?.id === item.id ? "border-orange-700 bg-orange-50 text-orange-900" : ""}`}
              onClick={() => chooseZone(item.id)}>{item.name}</button>
          ))}
          <button type="button" className={ACTION_CLASS} disabled={plan.zones.length >= MAX_ZONES} onClick={addZone}>+ เพิ่มโซน</button>
        </div>

        {!zone || !renderZone ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-600">
            เริ่มจากเพิ่มโซน แล้วนำโต๊ะที่มีอยู่มาวางบนแปลน
          </div>
        ) : (
          <>
            <div className="grid items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4" key={zone.id}>
              <TextField label="ชื่อโซน" value={zone.name} required
                onCommit={(name) => record((current) => updateZone(current, zone.id, (item) => ({ ...item, name })))} />
              <NumberField label="ความกว้างโซน" min={100} max={5000} value={zone.width}
                onCommit={(width) => record((current) => updateZone(current, zone.id, (item) => resizeZone(item, width, item.height)))} />
              <NumberField label="ความสูงโซน" min={100} max={5000} value={zone.height}
                onCommit={(height) => record((current) => updateZone(current, zone.id, (item) => resizeZone(item, item.width, height)))} />
              <button type="button" className={`${ACTION_CLASS} text-red-700`} onClick={() => setConfirmZoneId(zone.id)}>นำโซนออก</button>
            </div>
            <p className="text-xs text-gray-600">การลดขนาดโซนอาจปรับพิกัดและขนาดวัตถุให้อยู่ในขอบเขต สามารถเลิกทำได้</p>

            <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,19rem)]">
              <div className="min-w-0 space-y-2">
                <FloorPlanCanvas zone={renderZone} tables={tables} selectedObjectId={selectedObjectId}
                  showInvalidTables showGrid svgRef={svgRef}
                  onSelectObject={(objectId) => { if (!busyRef.current) setSelectedObjectId(objectId); }}
                  onObjectPointerDown={startDrag}
                  onPointerMove={pointerMove} onPointerUp={(event) => pointerEnd(event, false)}
                  onPointerCancel={(event) => pointerEnd(event, true)} />
                <p className="text-xs text-gray-600">ลากวัตถุเพื่อย้าย หรือเลือกแล้วกรอกตำแหน่งและขนาดด้านข้าง ตัวเลขใช้หน่วยเดียวกับโซน</p>
                {totalOverlaps || totalOverhangs ? (
                  <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                    คำเตือนการจัดวางทั้งแปลน:
                    {totalOverlaps ? ` วัตถุทับกัน ${totalOverlaps} คู่` : ""}
                    {totalOverhangs ? ` วัตถุที่หมุนยื่นนอกโซน ${totalOverhangs} จุด` : ""}
                    {" (ยังบันทึกและเผยแพร่ได้)"}
                    {plan.zones.length > 1 && warnings ? ` · โซนนี้ทับกัน ${warnings.overlaps.length} คู่ และยื่นนอก ${warnings.overhangs.length} จุด` : ""}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2" role="group" aria-label="เพิ่มองค์ประกอบ">
                  {(Object.keys(OBJECT_NAMES) as FloorObject["kind"][]).filter((kind) => kind !== "table").map((kind) => (
                    <button key={kind} type="button" className={ACTION_CLASS} disabled={maxObjects}
                      onClick={() => addObject(kind)}>+ {OBJECT_NAMES[kind]}</button>
                  ))}
                </div>
                {maxObjects ? <p className="text-sm text-amber-800">ถึงจำนวนสูงสุด {MAX_OBJECTS} วัตถุแล้ว</p> : null}
              </div>

              <aside className="space-y-3 rounded-xl border border-gray-200 bg-white p-3" aria-label="ปรับวัตถุ">
                <label className="block text-xs font-medium text-gray-600">
                  เลือกวัตถุจากรายการ
                  <select className={INPUT_CLASS} value={selected?.id ?? ""} onChange={(event) => setSelectedObjectId(event.target.value || null)}>
                    <option value="">— ยังไม่ได้เลือก —</option>
                    {zone.objects.map((object) => <option key={object.id} value={object.id}>{objectTitle(object, object.tableId ? byId.get(object.tableId) : undefined)}</option>)}
                  </select>
                </label>
                {selected ? (
                  <div className="space-y-3" key={selected.id}>
                    <h3 className="text-sm font-semibold text-gray-900">{objectTitle(selected, selected.tableId ? byId.get(selected.tableId) : undefined)}</h3>
                    <div className="grid grid-cols-2 gap-2">
                      <NumberField label="ตำแหน่ง X" min={0} max={zone.width - selected.width} value={selected.x} onCommit={(x) => editObject({ x })} />
                      <NumberField label="ตำแหน่ง Y" min={0} max={zone.height - selected.height} value={selected.y} onCommit={(y) => editObject({ y })} />
                      <NumberField label="ความกว้างวัตถุ" min={1} max={zone.width} value={selected.width} onCommit={(width) => editObject({ width })} />
                      <NumberField label="ความสูงวัตถุ" min={1} max={zone.height} value={selected.height} onCommit={(height) => editObject({ height })} />
                    </div>
                    <NumberField label="มุมหมุน (องศา)" min={0} max={359.9} value={selected.rotation} onCommit={(rotation) => editObject({ rotation })} />
                    {selected.kind === "table" ? (
                      <label className="block text-xs font-medium text-gray-600">รูปทรงโต๊ะ
                        <select className={INPUT_CLASS} value={selected.shape ?? "rect"}
                          onChange={(event) => editObject({ shape: event.target.value === "round" ? "round" : "rect" })}>
                          <option value="rect">สี่เหลี่ยม</option><option value="round">กลม</option>
                        </select>
                      </label>
                    ) : <TextField label="ข้อความกำกับวัตถุ" value={selected.label ?? ""} onCommit={(label) => editObject({ label })} />}
                    {plan.zones.length > 1 ? (
                      <label className="block text-xs font-medium text-gray-600">ย้ายไปโซน
                        <select className={INPUT_CLASS} value={zone.id} onChange={(event) => moveToZone(event.target.value)}>
                          {plan.zones.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                        </select>
                      </label>
                    ) : null}
                    <button type="button" className={`${ACTION_CLASS} w-full text-red-700`} onClick={removeObject}>นำวัตถุออกจากแปลน</button>
                  </div>
                ) : <p className="text-sm text-gray-600">เลือกวัตถุบนแปลนหรือรายการด้านบนเพื่อปรับตำแหน่ง รูปทรง และขนาด</p>}
              </aside>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3">
              <h3 className="text-sm font-semibold text-gray-900">โต๊ะที่ยังไม่วางในแปลน ({unplaced.length})</h3>
              <p className="mt-1 text-xs text-gray-600">ใช้โต๊ะเดิมจากรายการร้านเท่านั้น โต๊ะหนึ่งตัวอยู่ได้หนึ่งตำแหน่ง</p>
              {unplaced.length ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {unplaced.map((table) => (
                    <button key={table.id} type="button" className={`${ACTION_CLASS} text-left`} disabled={maxObjects}
                      onClick={() => addObject("table", table.id)}>+ {floorTableName(table)}</button>
                  ))}
                </div>
              ) : <p className="mt-3 text-sm text-gray-600">ไม่มีโต๊ะที่เปิดใช้งานรอจัดวาง</p>}
            </div>
          </>
        )}
      </fieldset>
      {snapshot.publishedAt ? (
        <details className="rounded-xl border border-gray-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-gray-700">ดูแปลนที่เผยแพร่ใน POS</summary>
          <div className="mt-3"><FloorPlanView plan={snapshot.published} tables={tables} /></div>
        </details>
      ) : null}
    </section>
  );
}
