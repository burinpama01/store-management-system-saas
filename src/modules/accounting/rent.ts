import type { SupabaseClient } from "@supabase/supabase-js";
import { RENT_NAME } from "@/modules/costing/break-even";
import type { Database } from "@/server/integrations/supabase/database.types";

export const RENT_EXPENSE_DENIED = "รายจ่ายค่าเช่าดูและบันทึกได้เฉพาะเจ้าของร้านและแอดมิน";

/**
 * รายจ่ายค่าเช่า = หมวดประเภท rent หรือมีคำว่า "ค่าเช่า" ในชื่อหมวด/หมายเหตุ
 * ต้องตรงกับ transactions_rent_admin_only ใน migration 20270105120000
 */
export function isRentExpense(item: { type: string; categoryName: string; costType?: string | null; note?: string | null }): boolean {
  return item.type === "expense"
    && (item.costType === "rent" || item.categoryName.includes(RENT_NAME) || (item.note ?? "").includes(RENT_NAME));
}

/** เงื่อนไข .or() ที่ตัดรายจ่ายค่าเช่าออก — อ่านหมวดไม่ได้ = คืน error ให้ผู้เรียกหยุด ไม่ปล่อยค่าเช่าหลุด */
export async function withoutRentFilter(supabase: SupabaseClient<Database>, storeId: string) {
  const { data, error } = await supabase
    .from("accounting_categories")
    .select("id")
    .eq("store_id", storeId)
    .eq("type", "expense")
    .or(`cost_type.eq.rent,name.like.*${RENT_NAME}*`);
  if (error) return { filter: null, error };
  const ids = (data ?? []).map((row) => row.id);
  const notRent = [
    `category_name.not.like.*${RENT_NAME}*`,
    `or(note.is.null,note.not.like.*${RENT_NAME}*)`,
    ...(ids.length > 0 ? [`category_id.not.in.(${ids.join(",")})`] : []),
  ];
  return { filter: `type.neq.expense,and(${notRent.join(",")})`, error: null };
}
