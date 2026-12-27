"use server";

import { revalidatePath } from "next/cache";
import {
  floorPlanErrorMessage,
  getPublishedFloorPlan,
  publishFloorPlan,
  saveFloorPlanDraft,
} from "@/modules/floor-plan/repository";
import type {
  FloorPlanActionResult,
  PublishFloorPlanInput,
  PublishedFloorPlanActionResult,
  SaveFloorPlanDraftInput,
} from "@/modules/floor-plan/types";

export async function saveFloorPlanDraftAction(input: SaveFloorPlanDraftInput): Promise<FloorPlanActionResult> {
  try {
    const result = await saveFloorPlanDraft(input);
    if (result.ok) revalidatePath("/settings/tables", "page");
    return result;
  } catch (error) {
    return { ok: false, error: floorPlanErrorMessage(error, "บันทึกร่างไม่สำเร็จ กรุณาลองใหม่") };
  }
}

export async function publishFloorPlanAction(input: PublishFloorPlanInput): Promise<FloorPlanActionResult> {
  try {
    const result = await publishFloorPlan(input);
    if (result.ok) {
      revalidatePath("/settings/tables", "page");
      revalidatePath("/pos", "layout");
    }
    return result;
  } catch (error) {
    return { ok: false, error: floorPlanErrorMessage(error, "เผยแพร่ผังร้านไม่สำเร็จ กรุณาลองใหม่") };
  }
}

export async function getPublishedFloorPlanAction(input: { storeId: string }): Promise<PublishedFloorPlanActionResult> {
  try {
    return { ok: true, snapshot: await getPublishedFloorPlan(input?.storeId) };
  } catch (error) {
    return { ok: false, error: floorPlanErrorMessage(error, "โหลดผังร้านไม่สำเร็จ กรุณาลองใหม่") };
  }
}
