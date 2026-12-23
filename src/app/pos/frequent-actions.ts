"use server";

import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { FREQUENT_RECENT_ORDERS, rankFrequentProducts, type SoldLine } from "@/modules/pos/frequent-products";
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";

/** รหัสสินค้าที่ร้านขายบ่อยจากบิลล่าสุด — โหลดหลังเปิดหน้าขาย จึงไม่หน่วง POS; อ่านไม่ได้ = ไม่แสดงแถว */
export async function getFrequentProductIdsAction(): Promise<string[]> {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!ctx?.storeId || !resolved.can("pos.use")) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("orders")
    .select("id, order_items(product_id, quantity, voided)")
    .eq("store_id", ctx.storeId)
    .eq("status", "paid")
    .order("paid_at", { ascending: false })
    .limit(FREQUENT_RECENT_ORDERS)
    .overrideTypes<Array<{ id: string; order_items: SoldLine[] }>, { merge: false }>();
  if (error) return [];
  return rankFrequentProducts(data ?? []);
}
