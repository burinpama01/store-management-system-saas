import "server-only";
import { unstable_cache } from "next/cache";
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { getReadinessSnapshot } from "./repository";
import { getStoreReadiness } from "./readiness";
import { getStepCopy } from "./step-copy";
import type { StoreSetupProfile } from "./setup-profile";

export interface SetupNextStep {
  href: string;
  title: string;
  desc: string;
  /** ลำดับขั้นที่กำลังทำ (เริ่มที่ 1) */
  position: number;
  total: number;
}

const NOT_SOLD_YET = "not_sold_yet";

/**
 * ร้านเคยขายจริงแล้วหรือยัง — layout ถามทุกหน้า จึงแคชเฉพาะคำตอบ "ขายแล้ว" (ไม่มีวันกลับเป็นยังไม่ขาย)
 * ยังไม่ขาย = โยน error ซึ่ง unstable_cache ไม่เก็บ ร้านใหม่จึงได้ค่าล่าสุดเสมอ
 * storeId มาจาก ctx ที่ตรวจสิทธิ์แล้ว จึงอ่านด้วย service client ได้
 */
async function hasSold(storeId: string): Promise<boolean> {
  try {
    return await unstable_cache(
      async () => {
        const supabase = await createSupabaseServiceClient();
        const { data, error } = await supabase.from("orders").select("id").eq("store_id", storeId).eq("status", "paid").limit(1);
        if (error) throw new Error("read_failed");
        if ((data ?? []).length === 0) throw new Error(NOT_SOLD_YET);
        return true;
      },
      ["store-has-sold", storeId],
      { revalidate: 86_400 },
    )();
  } catch (e) {
    return !(e instanceof Error && e.message === NOT_SOLD_YET); // อ่านไม่ได้ = ไม่รบกวนด้วยแถบเตรียมร้าน
  }
}

/** ขั้นถัดไปของร้านที่ยังไม่เคยขาย (null = ขายแล้ว ครบแล้ว หรืออ่านไม่ได้) */
export async function loadSetupNextStep(
  storeId: string,
  organizationId: string,
  profile: StoreSetupProfile | null,
): Promise<SetupNextStep | null> {
  if (await hasSold(storeId)) return null;
  const snapshot = await getReadinessSnapshot(storeId, organizationId);
  if (!snapshot.data) return null;
  const readiness = getStoreReadiness(snapshot.data, profile ?? { usesTables: true, needsPrinting: true });
  if (!readiness.nextStep) return null;
  const copy = getStepCopy(readiness.nextStep, profile?.businessMode ?? null);
  return {
    href: copy.href,
    title: copy.title,
    desc: copy.desc,
    position: readiness.steps.findIndex((s) => s.id === readiness.nextStep) + 1,
    total: readiness.steps.length,
  };
}
