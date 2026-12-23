"use server";

import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { loadSetupNextStep, type SetupNextStep } from "@/modules/onboarding/next-step";
import { getStore } from "@/modules/stores/repository";

/** ขั้นเตรียมร้านถัดไป — แถบ "ขั้นต่อไป" ถามซ้ำเมื่อเปลี่ยนหน้า เพราะ layout ไม่ถูกโหลดใหม่ */
export async function getSetupNextStepAction(): Promise<SetupNextStep | null> {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!ctx || !resolved.can("settings.manage_store")) return null;
  const store = await getStore(ctx.storeId);
  return loadSetupNextStep(ctx.storeId, ctx.organizationId, store.data?.setupProfile ?? null);
}
