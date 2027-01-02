/** รายการออกไปซื้อ — ผ่าน RPC เท่านั้น ฐานข้อมูลตรวจบทบาท สาขา แพ็กเกจ และสวิตช์เอง */
import { purchaseErrorMessage } from "@/modules/purchasing/repository";
import type { PurchaseBillInput } from "@/modules/purchasing/types";
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import type { BuySettings, BuySettingsSheet, BuySheet } from "./buy-list";
import { call, restockErrorMessage } from "./restock-repository";

export const loadBuySheet = (storeId: string) => call<BuySheet>("ingredient_buy_sheet", { p_store_id: storeId });
export const loadBuySettings = (storeId: string) => call<BuySettingsSheet>("ingredient_buy_settings", { p_store_id: storeId });

export const saveBuySettings = (storeId: string, input: BuySettings) =>
  call<null>("ingredient_buy_configure", {
    p_store_id: storeId,
    p_enabled: input.enabled,
    p_shared_side: input.sharedSide,
    p_bar_template: input.barTemplateId,
    p_kitchen_template: input.kitchenTemplateId,
  });

/** บิล + ติ๊กรายการในธุรกรรมเดียว · ข้อผิดพลาดมาได้ทั้งจากรายการและจากกติกาบิลซื้อ */
export async function submitBuyBill(
  storeId: string,
  bill: PurchaseBillInput,
  itemIds: string[],
  requestId: string,
): Promise<{ data: { billId: string; status: "pending" | "posted"; negativeResets: number; repeated: boolean }; error: null } | { data: null; error: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RPC ใหม่ยังไม่อยู่ใน database.types
  const db: any = await createSupabaseServerClient();
  const { data, error } = await db.rpc("ingredient_buy_submit", { p_store_id: storeId, p_bill: bill, p_item_ids: itemIds, p_request_id: requestId });
  if (error) {
    const raw = String(error.message ?? "");
    return { data: null, error: /buy_|count_/.test(raw) ? restockErrorMessage(raw) : purchaseErrorMessage(raw) };
  }
  return {
    data: { billId: data?.billId, status: data?.status === "pending" ? "pending" : "posted", negativeResets: Number(data?.negativeResets ?? 0), repeated: data?.repeated === true },
    error: null,
  };
}
