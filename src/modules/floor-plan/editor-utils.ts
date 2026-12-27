// Pure immutable editing and geometry helpers. All position values are in the
// logical units of their zone; x/y are the unrotated rectangle's top-left.
import type { FloorObject, FloorPlan, FloorZone } from "./types";

export const MAX_ZONES = 20;
export const MAX_OBJECTS = 500;
const MIN_ZONE_SIZE = 100;
const MAX_ZONE_SIZE = 5000;
const HISTORY_LIMIT = 60;

export const OBJECT_NAMES: Record<FloorObject["kind"], string> = {
  table: "โต๊ะ",
  door: "ประตู",
  wall: "ผนัง",
  bar: "เคาน์เตอร์",
  plant: "ต้นไม้",
  restroom: "ห้องน้ำ",
  label: "ป้ายข้อความ",
};

export interface FloorPlanHistory {
  past: FloorPlan[];
  present: FloorPlan;
  future: FloorPlan[];
}

export function samePlan(a: FloorPlan, b: FloorPlan): boolean {
  return a === b || (a.zones.length === b.zones.length && a.zones.every((zone, index) => {
    const otherZone = b.zones[index];
    return zone.id === otherZone.id && zone.name === otherZone.name
      && zone.width === otherZone.width && zone.height === otherZone.height
      && zone.objects.length === otherZone.objects.length && zone.objects.every((object, objectIndex) => {
        const other = otherZone.objects[objectIndex];
        return object.id === other.id && object.kind === other.kind && object.tableId === other.tableId
          && object.x === other.x && object.y === other.y && object.width === other.width
          && object.height === other.height && object.rotation === other.rotation
          && object.shape === other.shape && object.label === other.label;
      });
  }));
}

export function startHistory(plan: FloorPlan): FloorPlanHistory {
  return { past: [], present: plan, future: [] };
}

export function recordHistory(history: FloorPlanHistory, next: FloorPlan): FloorPlanHistory {
  if (samePlan(history.present, next)) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

export function undoHistory(history: FloorPlanHistory): FloorPlanHistory {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future].slice(0, HISTORY_LIMIT),
  };
}

export function redoHistory(history: FloorPlanHistory): FloorPlanHistory {
  if (!history.future.length) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: history.future[0],
    future: history.future.slice(1),
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;

export function normalizeRotation(value: number): number {
  return ((finite(value, 0) % 360) + 360) % 360;
}

export function constrainObject(object: FloorObject, zone: Pick<FloorZone, "width" | "height">): FloorObject {
  // Match backend storage bounds (unrotated rectangle). Rotation is rendered
  // about the center; decor/table overlap and rotated overhang are advisory.
  const width = clamp(finite(object.width, 1), 1, zone.width);
  const height = clamp(finite(object.height, 1), 1, zone.height);
  const x = clamp(finite(object.x, 0), 0, zone.width - width);
  const y = clamp(finite(object.y, 0), 0, zone.height - height);
  return {
    ...object,
    width,
    height,
    // Floating point subtraction near a boundary can round a hair outside.
    x: x + width <= zone.width ? x : Math.max(0, x - Number.EPSILON * zone.width),
    y: y + height <= zone.height ? y : Math.max(0, y - Number.EPSILON * zone.height),
    rotation: normalizeRotation(object.rotation),
  };
}

export function updateZone(plan: FloorPlan, zoneId: string, change: (zone: FloorZone) => FloorZone): FloorPlan {
  return { ...plan, zones: plan.zones.map((zone) => zone.id === zoneId ? change(zone) : zone) };
}

export function resizeZone(zone: FloorZone, width: number, height: number): FloorZone {
  const size = {
    width: clamp(finite(width, zone.width), MIN_ZONE_SIZE, MAX_ZONE_SIZE),
    height: clamp(finite(height, zone.height), MIN_ZONE_SIZE, MAX_ZONE_SIZE),
  };
  return { ...zone, ...size, objects: zone.objects.map((object) => constrainObject(object, size)) };
}

export function updateObject(plan: FloorPlan, zoneId: string, objectId: string, changes: Partial<FloorObject>): FloorPlan {
  return updateZone(plan, zoneId, (zone) => ({
    ...zone,
    objects: zone.objects.map((object) => object.id === objectId
      ? constrainObject({ ...object, ...changes }, zone)
      : object),
  }));
}

export function placedTableIds(plan: FloorPlan): Set<string> {
  return new Set(plan.zones.flatMap((zone) =>
    zone.objects.flatMap((object) => object.kind === "table" && object.tableId ? [object.tableId] : []),
  ));
}

export function countObjects(plan: FloorPlan): number {
  return plan.zones.reduce((sum, zone) => sum + zone.objects.length, 0);
}

export function createZone(id: string, index: number): FloorZone {
  return { id, name: `โซน ${index + 1}`, width: 800, height: 500, objects: [] };
}

const DEFAULT_DIMS: Record<FloorObject["kind"], readonly [number, number]> = {
  table: [100, 80], door: [75, 24], wall: [150, 20], bar: [170, 65],
  plant: [50, 50], restroom: [100, 60], label: [140, 45],
};

export function createObject(zone: FloorZone, id: string, kind: FloorObject["kind"], tableId?: string): FloorObject {
  const [w, h] = DEFAULT_DIMS[kind];
  const width = Math.min(w, zone.width);
  const height = Math.min(h, zone.height);
  const candidate: FloorObject = {
    id, kind, x: 12, y: 12, width, height, rotation: 0,
    ...(kind === "table" ? { tableId, shape: "rect" as const } : {}),
    ...(kind === "label" ? { label: OBJECT_NAMES.label } : {}),
  };
  // Try a free grid position first, without changing any other object.
  for (let y = 12; y + height <= zone.height; y += height + 12) {
    for (let x = 12; x + width <= zone.width; x += width + 12) {
      const item = { ...candidate, x, y };
      if (!zone.objects.some((other) => other.kind !== "label" && polygonsOverlap(corners(item), corners(other)))) return item;
    }
  }
  return constrainObject(candidate, zone);
}

type Point = readonly [number, number];
const EPSILON = 1e-7;

function corners(object: FloorObject): Point[] {
  const cx = object.x + object.width / 2;
  const cy = object.y + object.height / 2;
  const radians = object.rotation * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const transform = (x: number, y: number): Point => [
    cx + x * cos - y * sin,
    cy + x * sin + y * cos,
  ];
  const hw = object.width / 2;
  const hh = object.height / 2;
  // Approximate ellipses with a convex 16-gon. Touching edges aren't overlaps.
  if (object.kind === "table" && object.shape === "round") {
    return Array.from({ length: 16 }, (_, i) => {
      const a = i * Math.PI / 8;
      return transform(hw * Math.cos(a), hh * Math.sin(a));
    });
  }
  return [transform(-hw, -hh), transform(hw, -hh), transform(hw, hh), transform(-hw, hh)];
}

function polygonsOverlap(a: Point[], b: Point[]): boolean {
  const bounds = (p: Point[]) => ({
    minX: Math.min(...p.map(([x]) => x)), maxX: Math.max(...p.map(([x]) => x)),
    minY: Math.min(...p.map(([, y]) => y)), maxY: Math.max(...p.map(([, y]) => y)),
  });
  const aa = bounds(a); const bb = bounds(b);
  if (aa.maxX <= bb.minX + EPSILON || bb.maxX <= aa.minX + EPSILON
    || aa.maxY <= bb.minY + EPSILON || bb.maxY <= aa.minY + EPSILON) return false;
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i];
      const q = polygon[(i + 1) % polygon.length];
      const normal: Point = [p[1] - q[1], q[0] - p[0]];
      const projection = (v: Point) => v[0] * normal[0] + v[1] * normal[1];
      const pa = a.map(projection);
      const pb = b.map(projection);
      if (Math.max(...pa) <= Math.min(...pb) + EPSILON || Math.max(...pb) <= Math.min(...pa) + EPSILON) return false;
    }
  }
  return true;
}

export interface FloorGeometryWarnings {
  overlaps: Array<[string, string]>;
  overhangs: string[];
}

/** Pure advisory checks; they neither change data nor prevent save/publish. */
export function geometryWarnings(zone: FloorZone): FloorGeometryWarnings {
  const objects = zone.objects.filter((object) => object.kind !== "label");
  const polygons = objects.map((object) => corners(object));
  const overlaps: Array<[string, string]> = [];
  const overhangs: string[] = [];
  for (let i = 0; i < objects.length; i++) {
    if (polygons[i].some(([x, y]) => x < -EPSILON || y < -EPSILON || x > zone.width + EPSILON || y > zone.height + EPSILON)) {
      overhangs.push(objects[i].id);
    }
    for (let j = i + 1; j < objects.length; j++) {
      if (polygonsOverlap(polygons[i], polygons[j])) overlaps.push([objects[i].id, objects[j].id]);
    }
  }
  return { overlaps, overhangs };
}
