/**
 * โหลดยอดแยกบาร์กับครัวผ่าน RPC get_side_sales
 * RPC ตรวจสิทธิ์ reports.view เอง และไม่ส่งต้นทุนให้คนที่ต่ำกว่าผู้จัดการ
 */
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { logSystemEvent } from "@/modules/system/event-log";
import { parseSideSales, sidesMatchTotal, type SideSales } from "./side-sales";

export async function getSideSales(
  scope: { organizationId: string; storeId: string; userId?: string },
  dateFrom: string,
  dateTo: string,
): Promise<{ data: SideSales | null; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  const startedAt = Date.now();
  const { data, error } = await supabase.rpc("get_side_sales", {
    p_store_id: scope.storeId,
    p_date_from: dateFrom,
    p_date_to: dateTo,
  });
  const durationMs = Date.now() - startedAt;
  const log = (level: "info" | "warn" | "error", message: string, errorCode?: string) =>
    logSystemEvent({
      level,
      source: "reports.insights",
      action: "getSideSales",
      message,
      organizationId: scope.organizationId,
      storeId: scope.storeId,
      actorUserId: scope.userId,
      errorCode,
      durationMs,
      context: { dateFrom, dateTo },
    }).catch(() => undefined);

  if (error) {
    await log("error", `โหลดยอดแยกบาร์กับครัวไม่สำเร็จ: ${error.message}`, error.code);
    return { data: null, error: "โหลดยอดแยกบาร์กับครัวไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
  }
  const parsed = parseSideSales(data);
  // ไม่เก็บตัวเลขยอดขายใน log — บอกแค่ว่าตรงหรือไม่
  if (!sidesMatchTotal(parsed)) await log("error", "ยอดแยกฝั่งรวมกันไม่เท่ายอดร้าน");
  else if (durationMs > 5000) await log("warn", "รายงานแยกบาร์กับครัวโหลดช้า");
  return { data: parsed, error: null };
}
