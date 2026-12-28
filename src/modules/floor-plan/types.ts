/** ผังหน้าร้านเป็นเพียงการจัดวางโต๊ะเดิม ห้ามสร้างหรือแก้โต๊ะ/QR/ออร์เดอร์ผ่านผัง */
export type FloorObjectKind = "table" | "door" | "wall" | "bar" | "plant" | "restroom" | "label";

export interface FloorObject {
  id: string;
  kind: FloorObjectKind;
  tableId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  shape?: "rect" | "round";
  label?: string;
}

export interface FloorZone {
  id: string;
  name: string;
  width: number;
  height: number;
  objects: FloorObject[];
}

export interface FloorPlan {
  zones: FloorZone[];
}

export interface FloorPlanEditorSnapshot {
  storeId: string;
  draft: FloorPlan;
  draftRevision: number;
  published: FloorPlan;
  publishedRevision: number;
  publishedAt: string | null;
}

export interface PublishedFloorPlanSnapshot {
  storeId: string;
  plan: FloorPlan;
  revision: number;
  publishedAt: string | null;
}

export type FloorPlanActionResult =
  | { ok: true; snapshot: FloorPlanEditorSnapshot }
  | { ok: false; error: string; conflict?: boolean };

export type PublishedFloorPlanActionResult =
  | { ok: true; snapshot: PublishedFloorPlanSnapshot }
  | { ok: false; error: string };

export interface SaveFloorPlanDraftInput {
  storeId: string;
  expectedDraftRevision: number;
  plan: FloorPlan;
}

export interface PublishFloorPlanInput {
  storeId: string;
  expectedDraftRevision: number;
  expectedPublishedRevision: number;
}
