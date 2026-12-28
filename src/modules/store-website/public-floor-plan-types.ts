import type { FloorPlan } from "@/modules/floor-plan/types";

export type PublicTableStatus = "available" | "occupied" | "reserved" | "cleaning";

/** Public projection only. Every ID is synthetic and valid only for this snapshot. */
export interface PublicFloorPlanSnapshot {
  plan: FloorPlan;
  tables: Array<{ id: string; number: string; seats: number | null; status: PublicTableStatus }>;
}
