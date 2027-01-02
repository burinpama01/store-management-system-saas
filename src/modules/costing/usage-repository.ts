/**
 * การใช้วัตถุดิบตามสูตร — Supabase queries (client ของผู้ใช้ → RLS ระดับ manager)
 * การจดทำโดย trigger ในฐานข้อมูลเท่านั้น โค้ดฝั่งเว็บอ่านรายงานและตั้งสวิตช์/ฝั่ง
 */
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { isStockSide, isUsageMode, type OwnUseReport, type StockSide, type UsageMode, type UsageReport, type UsageStation, type UsageStatus, type WasteReport } from "./usage";

// ตาราง/RPC ใหม่ยังไม่อยู่ใน database.types (แบบเดียวกับ inventory/repository.ts)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = any;

type Result<T> = { data: T; error: null } | { data: null; error: string };

const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));

function usageErrorMessage(raw: string | undefined | null): string {
  const message = raw ?? "";
  if (message.includes("only owner/admin")) return "เปิด/ปิดได้เฉพาะเจ้าของหรือแอดมิน";
  if (message.includes("requires inventory")) return "เปิดคลังวัตถุดิบของสาขานี้ก่อน จึงจะตัดยอดจากการขายได้";
  if (message.includes("stockManagement")) return "แพ็กเกจปัจจุบันยังไม่รวมระบบสต็อก";
  return "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง";
}

export async function loadUsageSetup(storeId: string): Promise<
  Result<{ status: UsageStatus; stations: UsageStation[]; madeProducts: Array<{ id: string; stationId: string | null }> }>
> {
  const db: LooseClient = await createSupabaseServerClient();
  const [storeRes, stationRes, productRes, passRes] = await Promise.all([
    db.from("stores").select("recipe_stock_mode, recipe_usage_started_at, recipe_usage_ended_at, recipe_deduct_started_at, inventory_enabled").eq("id", storeId).maybeSingle(),
    db.from("kitchen_stations").select("id, name, stock_side").eq("store_id", storeId).eq("is_active", true).order("sort_order").order("name"),
    db.from("products").select("id, kitchen_station_id").eq("store_id", storeId).eq("is_active", true).eq("sourcing_mode", "made").limit(2000),
    db.from("prepaid_pass_plans").select("sale_product_id").eq("store_id", storeId).limit(500),
  ]);
  const error = storeRes.error ?? stationRes.error ?? productRes.error ?? passRes.error;
  if (error || !storeRes.data) return { data: null, error: usageErrorMessage(error?.message) };
  // สินค้าที่ใช้ขายแพ็กล่วงหน้าไม่ได้ใช้ของในวันขาย — ไม่ต้องมีสูตร
  /* eslint-disable @typescript-eslint/no-explicit-any -- แถวดิบจาก PostgREST */
  const passProducts = new Set((passRes.data ?? []).map((row: any) => row.sale_product_id));
  return {
    data: {
      status: {
        enabled: storeRes.data.recipe_stock_mode !== "off",
        mode: isUsageMode(storeRes.data.recipe_stock_mode) ? storeRes.data.recipe_stock_mode : "off",
        inventoryEnabled: storeRes.data.inventory_enabled === true,
        deductStartedAt: storeRes.data.recipe_deduct_started_at ?? null,
        startedAt: storeRes.data.recipe_usage_started_at ?? null,
        endedAt: storeRes.data.recipe_usage_ended_at ?? null,
      },
      stations: (stationRes.data ?? []).map((row: any) => ({
        id: row.id,
        name: row.name,
        side: isStockSide(row.stock_side) ? row.stock_side : null,
      })),
      madeProducts: (productRes.data ?? [])
        .filter((row: any) => !passProducts.has(row.id))
        .map((row: any) => ({ id: row.id, stationId: row.kitchen_station_id ?? null })),
    },
    error: null,
  };
}

export async function loadUsageReport(storeId: string, window: { from: string; to: string }): Promise<Result<UsageReport>> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db.rpc("ingredient_usage_report", { p_store_id: storeId, p_from: window.from, p_to: window.to });
  if (error || !data) return { data: null, error: usageErrorMessage(error?.message) };
  return {
    data: {
      ingredients: (data.ingredients ?? []).map((row: any) => ({
        ingredientId: row.ingredientId,
        name: row.name,
        category: row.category ?? null,
        usageUnit: row.usageUnit,
        purchaseUnit: row.purchaseUnit,
        usagePerPurchase: num(row.usagePerPurchase),
        bar: num(row.bar),
        kitchen: num(row.kitchen),
        unknown: num(row.unknown),
        wasteKitchen: num(row.wasteKitchen),
        wastePaid: num(row.wastePaid),
      })),
      soldItems: num(data.soldItems),
      recordedItems: num(data.recordedItems),
      estimatedItems: num(data.estimatedItems),
      missing: (data.missing ?? []).map((row: any) => ({ productId: row.productId, name: row.name, qty: num(row.qty), hasRecipe: row.hasRecipe === true })),
      samples: (data.samples ?? []).map((row: any) => ({
        orderItemId: row.orderItemId,
        orderNumber: String(row.orderNumber ?? ""),
        createdAt: row.createdAt,
        productName: row.productName,
        variantName: row.variantName ?? null,
        quantity: num(row.quantity),
        options: (row.options ?? []).filter((name: unknown): name is string => typeof name === "string"),
        lines: (row.lines ?? []).map((line: any) => ({
          name: line.name,
          unit: line.unit,
          qty: num(line.qty),
          side: isStockSide(line.side) ? line.side : null,
        })),
      })),
    },
    error: null,
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

/** ของเสียเป็นบาท — ฐานข้อมูลตรวจว่าเป็นผู้จัดการขึ้นไป */
export async function loadWasteReport(storeId: string, window: { from: string; to: string }): Promise<Result<WasteReport>> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db.rpc("ingredient_waste_report", { p_store_id: storeId, p_from: window.from, p_to: window.to });
  return error || !data ? { data: null, error: usageErrorMessage(error?.message) } : { data: data as WasteReport, error: null };
}

/** ใครใช้เองเท่าไร — ฐานข้อมูลตรวจว่าเป็นเจ้าของหรือแอดมิน */
export async function loadOwnUseReport(storeId: string, window: { from: string; to: string }): Promise<Result<OwnUseReport>> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db.rpc("ingredient_own_use_report", { p_store_id: storeId, p_from: window.from, p_to: window.to });
  return error || !data ? { data: null, error: usageErrorMessage(error?.message) } : { data: data as OwnUseReport, error: null };
}

export async function setUsageMode(storeId: string, mode: UsageMode): Promise<{ error: string | null }> {
  const db: LooseClient = await createSupabaseServerClient();
  const { error } = await db.rpc("recipe_usage_set_mode", { p_store_id: storeId, p_mode: mode });
  return { error: error ? usageErrorMessage(error.message) : null };
}

export async function setStationSide(storeId: string, stationId: string, side: StockSide | null): Promise<{ error: string | null }> {
  const db: LooseClient = await createSupabaseServerClient();
  // RLS ปฏิเสธการแก้แบบเงียบ (0 แถว) — ขอแถวกลับมาเพื่อรู้ว่าแก้ได้จริง
  const { data, error } = await db.from("kitchen_stations").update({ stock_side: side }).eq("id", stationId).eq("store_id", storeId).select("id");
  if (error) return { error: usageErrorMessage(error.message) };
  if (!data || data.length === 0) return { error: "ต้องมีสิทธิ์ตั้งค่าร้านจึงจะตั้งฝั่งของสถานีได้" };
  return { error: null };
}
