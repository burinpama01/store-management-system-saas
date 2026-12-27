import { describe, expect, it } from "vitest";
import type { FloorObject, FloorPlan } from "@/modules/floor-plan/types";
import { emptyFloorPlan, FLOOR_PLAN_LIMITS, floorPlanRevisionSchema, validateFloorPlan } from "@/modules/floor-plan/validation";

const TABLE_A = "11111111-1111-4111-8111-111111111111";
const TABLE_B = "22222222-2222-4222-8222-222222222222";
const object = (changes: Partial<FloorObject> = {}): FloorObject => ({
  id: "obj1", kind: "table", tableId: TABLE_A, x: 10, y: 20,
  width: 90, height: 90, rotation: 0, shape: "round", ...changes,
});
const plan = (objects: FloorObject[] = [object()]): FloorPlan => ({
  zones: [{ id: "zone1", name: "ห้องหลัก", width: 900, height: 600, objects }],
});
const reject = (value: unknown) => expect(validateFloorPlan(value).ok).toBe(false);

describe("การตรวจรูปแบบผังร้าน", () => {
  it("ยอมรับผังว่างและผังโต๊ะจริงพร้อมสิ่งประกอบ", () => {
    expect(validateFloorPlan(emptyFloorPlan())).toEqual({ ok: true, plan: { zones: [] } });
    const input = plan([object(), object({ kind: "door", id: "obj2", tableId: undefined, shape: "rect" })]);
    expect(validateFloorPlan(input, new Set([TABLE_A])).ok).toBe(true);
  });

  it.each([null, {}, { zones: null }, { zones: [], extra: true }, { zones: [null] }])("ปฏิเสธรูปแบบไม่ถูกต้อง %j", (input) => reject(input));

  it("กัน ID ซ้ำในโซน/วัตถุและโต๊ะซ้ำข้ามโซน", () => {
    const first = plan().zones[0];
    reject({ zones: [first, { ...first, objects: [] }] });
    reject({ zones: [first, { ...first, id: "zone2", objects: [object({ tableId: TABLE_B })] }] });
    reject({ zones: [first, { ...first, id: "zone2", objects: [object({ id: "obj2" })] }] });
    expect(validateFloorPlan({ zones: [first, { ...first, id: "zone2", objects: [object({ id: "obj2", tableId: TABLE_B })] }] }).ok).toBe(true);
  });

  it("โต๊ะอ้างถึง ID เดิมที่เปิดใช้งานในสาขานี้เท่านั้น", () => {
    expect(validateFloorPlan(plan(), new Set([TABLE_B])).ok).toBe(false);
    reject(plan([object({ tableId: undefined })]));
    reject(plan([object({ tableId: "foreign-table" })]));
    reject(plan([object({ tableId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" })]));
    reject(plan([object({ kind: "plant", tableId: TABLE_A })]));
  });

  it.each([
    { x: -1 }, { y: -1 }, { x: 850 }, { y: 550 }, { width: 0 }, { height: 0 },
    { width: 5001 }, { x: Infinity }, { rotation: NaN }, { rotation: -1 }, { rotation: 360 },
    { kind: "unknown" }, { shape: "triangle" }, { id: "" }, { id: "a b" }, { label: "x".repeat(81) },
    { extra: true },
  ])("ปฏิเสธ geometry/enum/field ไม่ถูกต้อง %j", (changes) => reject(plan([object(changes as Partial<FloorObject>)])));

  it("ขนาดโซนและจำนวนวัตถุมีขีดจำกัด", () => {
    const first = plan().zones[0];
    reject({ zones: [{ ...first, width: 99 }] });
    reject({ zones: [{ ...first, height: 5001 }] });
    reject({ zones: [{ ...first, name: "  " }] });
    reject({ zones: [{ ...first, name: "x".repeat(81) }] });
    reject({ zones: Array.from({ length: FLOOR_PLAN_LIMITS.zones + 1 }, (_, i) => ({ ...first, id: `zone${i}`, objects: [] })) });
    const objects = Array.from({ length: 251 }, (_, i) => object({ id: `obj${i}`, kind: "plant", tableId: undefined }));
    reject({ zones: [
      { ...first, objects },
      { ...first, id: "zone2", objects: objects.map((o) => ({ ...o, id: `second${o.id}` })) },
    ] });
  });

  it("รับเฉพาะ revision จำนวนเต็มไม่ติดลบและไม่เกินลิมิต", () => {
    for (const rev of [0, 1, FLOOR_PLAN_LIMITS.maxRevision]) expect(floorPlanRevisionSchema.safeParse(rev).success).toBe(true);
    for (const rev of [-1, NaN, 1.1, 2_147_483_647, "1"]) expect(floorPlanRevisionSchema.safeParse(rev).success).toBe(false);
  });
});
