import { describe, expect, it } from "vitest";
import type { FloorObject, FloorPlan, FloorZone } from "@/modules/floor-plan/types";
import { constrainObject, createObject, createZone, geometryWarnings, normalizeRotation,
  placedTableIds, recordHistory, redoHistory, resizeZone, samePlan, startHistory, undoHistory, updateObject } from "@/modules/floor-plan/editor-utils";
import { validateFloorPlan } from "@/modules/floor-plan/validation";

const TABLE = "00000000-0000-4000-8000-000000000011";
const item: FloorObject = { id: "one", kind: "table", tableId: TABLE, x: 0, y: 0, width: 60, height: 40, rotation: 0 };
const zone: FloorZone = { ...createZone("zone", 0), width: 100, height: 100, objects: [item] };

describe("geometry editor แบบ pure", () => {
  it("ปรับพิกัด ขนาด และหมุนให้ตรงกับ bounds ของ backend", () => {
    const moved = constrainObject({ ...item, x: 500, y: -50, width: 120, rotation: -30 }, zone);
    expect(moved).toMatchObject({ x: 0, y: 0, width: 100, rotation: 330 });
    expect(normalizeRotation(720)).toBe(0);
    const smaller = resizeZone({ ...zone, width: 1000, height: 1000, objects: [{ ...item, x: 950, y: 950 }] }, 100, 100);
    expect(smaller.objects[0]).toMatchObject({ x: 40, y: 60 });
    expect(validateFloorPlan({ zones: [smaller] }, new Set([TABLE])).ok).toBe(true);
  });

  it("นับวัตถุทับซ้อน แต่ขอบติดกันไม่ใช่การทับ และการหมุนยื่นนอกเป็นคำเตือน", () => {
    const wall: FloorObject = { id: "wall", kind: "wall", x: 60, y: 0, width: 20, height: 40, rotation: 0 };
    expect(geometryWarnings({ ...zone, objects: [item, wall] }).overlaps).toEqual([]);
    expect(geometryWarnings({ ...zone, objects: [item, { ...wall, x: 55 }] }).overlaps).toEqual([["one", "wall"]]);
    const rotated = { ...item, rotation: 45 };
    expect(geometryWarnings({ ...zone, objects: [rotated] }).overhangs).toEqual(["one"]);
    expect(validateFloorPlan({ zones: [{ ...zone, objects: [rotated] }] }).ok).toBe(true);
  });

  it("history เป็น immutable, เปลี่ยนกลับหลัง undo แล้วลด redo และไม่สนลำดับ key", () => {
    const initial: FloorPlan = { zones: [zone] };
    const changed = updateObject(initial, zone.id, item.id, { x: 20 });
    const history = recordHistory(startHistory(initial), changed);
    expect(initial.zones[0].objects[0].x).toBe(0);
    expect(undoHistory(history).present).toEqual(initial);
    expect(redoHistory(undoHistory(history)).present).toEqual(changed);
    expect(recordHistory(undoHistory(history), updateObject(initial, zone.id, item.id, { y: 15 })).future).toEqual([]);
    expect(samePlan(initial, { zones: [{ ...zone, objects: [{ ...item, id: item.id }] }] })).toBe(true);
    expect(placedTableIds(changed)).toEqual(new Set([TABLE]));
  });

  it("วาง decor ใหม่ภายในโซนโดยไม่ต้องแก้โต๊ะที่มีอยู่", () => {
    const decor = createObject(zone, "decor", "plant");
    expect(decor.kind).toBe("plant");
    expect(decor.x + decor.width).toBeLessThanOrEqual(zone.width);
    expect(decor.y + decor.height).toBeLessThanOrEqual(zone.height);
    expect(decor.tableId).toBeUndefined();
  });
});
