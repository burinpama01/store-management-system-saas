import "server-only";
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { listKitchenStations } from "./kitchen-stations";

/** ตัวเลขที่รายการตรวจ QR ต้องใช้ — นับอย่างเดียว ไม่ดึงแถวสินค้า (null = อ่านไม่ได้) */
export async function loadQrMenuCounts(
  storeId: string,
): Promise<{ activeStations: number; qrProducts: number; qrProductsWithStation: number } | null> {
  const stations = await listKitchenStations(storeId);
  if (stations.error) return null;
  const stationIds = stations.data.map((s) => s.id);
  const supabase = await createSupabaseServerClient();
  // เงื่อนไขเดียวกับ listPublicMenu
  const visible = () =>
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId)
      .eq("is_active", true)
      .eq("available_for_qr", true)
      .eq("out_of_stock", false);
  const [all, routed] = await Promise.all([
    visible(),
    stationIds.length > 0 ? visible().in("kitchen_station_id", stationIds) : Promise.resolve({ count: 0, error: null }),
  ]);
  if (all.error || routed.error) return null;
  return { activeStations: stationIds.length, qrProducts: all.count ?? 0, qrProductsWithStation: routed.count ?? 0 };
}
