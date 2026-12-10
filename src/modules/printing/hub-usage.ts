// ร้านนี้ "ใช้ Print Hub จริง" ไหม (แผน Print Hub Reduction v1 — เฟส R1)
//
// ทุกหน้าขายเคยโพล /api/print/queue-health ทุก 25 วิ ทั้งที่ร้านส่วนใหญ่ไม่มี Hub เลย
// (วัด 2026-12-10: งานเข้าคิว Hub 7 วัน = 0) — โพลเฉพาะร้านที่ Hub ยังติดต่อเข้ามาจริงเท่านั้น

import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { parsePrintMode, type StorePrintMode } from "./direct-print-repository";

/** Hub ติดต่อเข้ามาภายในช่วงนี้ = ยังใช้งานอยู่ (agent poll ช้าสุด 60 วิเมื่อปิดใช้) */
export const HUB_ACTIVE_WINDOW_MS = 24 * 60 * 60_000;

export function isHubInUse(input: {
  printMode: StorePrintMode;
  hubLastSeen: string | null | undefined;
  now?: number;
}): boolean {
  if (input.printMode !== "hub") return false;
  if (!input.hubLastSeen) return false;
  const seen = Date.parse(input.hubLastSeen);
  if (!Number.isFinite(seen)) return false;
  return (input.now ?? Date.now()) - seen <= HUB_ACTIVE_WINDOW_MS;
}

/** อ่านไม่ได้ = ไม่ใช้ Hub (แค่ไม่โชว์แถบเตือน ไม่กระทบการพิมพ์) */
export async function getStoreHubInUse(storeId: string): Promise<boolean> {
  try {
    const client = await createSupabaseServiceClient();
    const { data, error } = await client
      .from("stores")
      .select("print_mode, print_hub_last_seen" as "print_hub_last_seen")
      .eq("id", storeId)
      .maybeSingle();
    if (error || !data) return false;
    const row = data as unknown as { print_mode?: unknown; print_hub_last_seen?: string | null };
    return isHubInUse({ printMode: parsePrintMode(row.print_mode), hubLastSeen: row.print_hub_last_seen });
  } catch {
    return false;
  }
}
