import { z } from "zod";
import type { FloorPlan } from "./types";

export const FLOOR_PLAN_LIMITS = {
  zones: 20,
  objects: 500,
  zoneMin: 100,
  zoneMax: 5000,
  idMax: 80,
  textMax: 80,
  bytes: 1024 * 1024,
  maxRevision: 2_147_483_646,
} as const;

export const FLOOR_PLAN_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const uuidSchema = z.string().regex(FLOOR_PLAN_UUID);
const dimensions = z.number().finite().min(FLOOR_PLAN_LIMITS.zoneMin).max(FLOOR_PLAN_LIMITS.zoneMax);
const coordinate = z.number().finite().min(0).max(FLOOR_PLAN_LIMITS.zoneMax);
const objectDimension = z.number().finite().min(1).max(FLOOR_PLAN_LIMITS.zoneMax);
const text = z.string().max(FLOOR_PLAN_LIMITS.textMax);
const objectSchema = z.object({
  id: idSchema,
  kind: z.enum(["table", "door", "wall", "bar", "plant", "restroom", "label"]),
  tableId: uuidSchema.optional(),
  x: coordinate,
  y: coordinate,
  width: objectDimension,
  height: objectDimension,
  rotation: z.number().finite().min(0).lt(360),
  shape: z.enum(["rect", "round"]).optional(),
  label: text.optional(),
}).strict();

const zoneSchema = z.object({
  id: idSchema,
  name: text.refine((value) => value.trim().length > 0),
  width: dimensions,
  height: dimensions,
  objects: z.array(objectSchema).max(FLOOR_PLAN_LIMITS.objects),
}).strict();

const floorPlanSchema = z.object({
  zones: z.array(zoneSchema).max(FLOOR_PLAN_LIMITS.zones),
}).strict();

export type FloorPlanValidationResult = { ok: true; plan: FloorPlan } | { ok: false; error: string };

/** ตรวจรูปแบบและความสัมพันธ์ข้ามโซน; ข้อมูลโต๊ะจริงจะถูกตรวจซ้ำใน transaction ของ SQL */
export function validateFloorPlan(value: unknown, activeTableIds?: ReadonlySet<string>): FloorPlanValidationResult {
  const parsed = floorPlanSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: "รูปแบบผังร้านไม่ถูกต้อง" };
  const zoneIds = new Set<string>();
  const objectIds = new Set<string>();
  const tableIds = new Set<string>();
  let objectCount = 0;

  for (const zone of parsed.data.zones) {
    if (zoneIds.has(zone.id)) return { ok: false, error: "รหัสโซนซ้ำกัน" };
    zoneIds.add(zone.id);
    for (const object of zone.objects) {
      if (++objectCount > FLOOR_PLAN_LIMITS.objects) return { ok: false, error: "จำนวนวัตถุในผังร้านเกินกำหนด" };
      if (objectIds.has(object.id)) return { ok: false, error: "รหัสวัตถุซ้ำกัน" };
      objectIds.add(object.id);

      // x,y คือมุมบนซ้ายของกล่องจัดวาง (ก่อนหมุน); พิกัดหมุนเก็บแยกจากขนาดกล่อง
      if (object.x + object.width > zone.width || object.y + object.height > zone.height) {
        return { ok: false, error: "วัตถุอยู่นอกขอบเขตโซน" };
      }
      if (object.kind === "table") {
        if (object.tableId === undefined) return { ok: false, error: "กรุณาเลือกโต๊ะเดิมในร้าน" };
        if (tableIds.has(object.tableId)) return { ok: false, error: "โต๊ะเดียวกันถูกวางซ้ำในผังร้าน" };
        if (activeTableIds && !activeTableIds.has(object.tableId)) return { ok: false, error: "โต๊ะไม่อยู่ในร้านหรือไม่ได้เปิดใช้งาน" };
        tableIds.add(object.tableId);
      } else if (object.tableId !== undefined) {
        return { ok: false, error: "วัตถุที่ไม่ใช่โต๊ะห้ามอ้างอิงโต๊ะ" };
      }
    }
  }
  if (new TextEncoder().encode(JSON.stringify(parsed.data)).length > FLOOR_PLAN_LIMITS.bytes) {
    return { ok: false, error: "ข้อมูลผังร้านมีขนาดใหญ่เกินกำหนด" };
  }
  return { ok: true, plan: parsed.data };
}

export const floorPlanRevisionSchema = z.number().int().min(0).max(FLOOR_PLAN_LIMITS.maxRevision);
export const floorPlanStoreIdSchema = uuidSchema;

export function emptyFloorPlan(): FloorPlan {
  return { zones: [] };
}
