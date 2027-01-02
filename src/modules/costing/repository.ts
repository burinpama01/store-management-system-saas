/**
 * Store Cost Engine — Supabase queries (ใช้ client ของผู้ใช้ → ผ่าน RLS ระดับ manager)
 */
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { mapError } from "@/shared/utils/error";
import {
  DEFAULT_ALLOCATION,
  DEFAULT_STORE_COST_SETTINGS,
  type AllocationPcts,
  type AllocationTemplate,
  type Ingredient,
  type IngredientInput,
  type PriceRounding,
  type ProductCostSetting,
  type RecipeLine,
  type StoreCostSettings,
} from "./types";

interface StoreScope {
  organizationId: string;
  storeId: string;
}

export interface CostingWorkspace {
  ingredients: Ingredient[];
  recipeLines: RecipeLine[];
  productSettings: ProductCostSetting[];
  templates: AllocationTemplate[];
  settings: StoreCostSettings;
  /** GP สูงสุดของช่องทางเดลิเวอรีที่เปิดอยู่ (null = ไม่ได้เชื่อม) */
  deliveryCommissionPct: number | null;
}

const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));

/**
 * ต้นทุนเฉลี่ยของของที่เหลือ — เฉพาะสาขาที่ตัดยอดจากการขายแล้ว (กติกาเดียวกับ SQL ingredient_cost_now)
 * อ่านไม่ได้ = กลับไปใช้ราคาซื้อล่าสุด หน้าต้นทุนยังเปิดได้
 */
async function loadAverageCosts(storeId: string): Promise<Map<string, number>> {
  // คอลัมน์ใหม่ยังไม่อยู่ใน database.types (แบบเดียวกับ inventory/repository.ts)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = await createSupabaseServerClient();
  const store = await db.from("stores").select("recipe_stock_mode, inventory_enabled").eq("id", storeId).maybeSingle();
  if (store.data?.recipe_stock_mode !== "deduct" || store.data.inventory_enabled !== true) return new Map();
  const { data } = await db.from("ingredient_stock").select("ingredient_id, on_hand, avg_unit_cost").eq("store_id", storeId).limit(1000);
  return new Map(
    (data ?? [])
      .filter((row: { on_hand: unknown; avg_unit_cost: unknown }) => num(row.on_hand) > 0 && num(row.avg_unit_cost) > 0)
      .map((row: { ingredient_id: string; avg_unit_cost: unknown }) => [row.ingredient_id, num(row.avg_unit_cost)]),
  );
}

export async function loadCostingWorkspace(storeId: string): Promise<{ data: CostingWorkspace | null; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  const [ingredientsRes, linesRes, productRes, templatesRes, settingsRes, channelRes, averages] = await Promise.all([
    // เพดานกันข้อมูลโตไม่จำกัด (ร้านทั่วไปไม่ถึง) — C2 ทำหน้าแบ่งหน้าเมื่อจำเป็น
    supabase.from("ingredients").select("*").eq("store_id", storeId).order("name").limit(1000),
    supabase.from("recipe_lines").select("id, product_id, variant_id, modifier_option_id, ingredient_id, quantity, replaces_ingredient_id").eq("store_id", storeId).limit(5000),
    supabase.from("product_cost_settings").select("product_id, packaging_cost, target_food_cost_pct").eq("store_id", storeId).limit(2000),
    supabase.from("cost_allocation_templates").select("*").eq("store_id", storeId).order("effective_from", { ascending: false }).limit(2000),
    supabase.from("store_cost_settings").select("*").eq("store_id", storeId).maybeSingle(),
    // เลือกเฉพาะคอลัมน์ที่ต้องใช้ — ตารางนี้มี webhook_secret
    supabase.from("connect_channel_links").select("commission_rate, status").eq("store_id", storeId).eq("status", "active"),
    loadAverageCosts(storeId),
  ]);
  const firstError = [ingredientsRes, linesRes, productRes, templatesRes, settingsRes].find((r) => r.error)?.error;
  if (firstError) return { data: null, error: mapError(firstError).userMessage };

  const settingsRow = settingsRes.data;
  const commissions = (channelRes.data ?? []).map((row) => num(row.commission_rate)).filter((v) => v > 0);
  return {
    data: {
      ingredients: (ingredientsRes.data ?? []).map((row) => ({
        id: row.id,
        storeId: row.store_id,
        name: row.name,
        purchaseUnit: row.purchase_unit,
        usageUnit: row.usage_unit,
        usagePerPurchase: num(row.usage_per_purchase),
        purchasePrice: num(row.purchase_price),
        yieldPct: num(row.yield_pct),
        isActive: row.is_active,
        category: row.category ?? null,
        avgUnitCost: averages.get(row.id) ?? null,
        ownCupSkip: row.own_cup_skip ?? null,
      })),
      recipeLines: (linesRes.data ?? []).map((row) => ({
        id: row.id,
        productId: row.product_id,
        variantId: row.variant_id,
        modifierOptionId: row.modifier_option_id ?? null,
        ingredientId: row.ingredient_id,
        quantity: num(row.quantity),
        replacesIngredientId: row.replaces_ingredient_id ?? null,
      })),
      productSettings: (productRes.data ?? []).map((row) => ({
        productId: row.product_id,
        packagingCost: num(row.packaging_cost),
        targetFoodCostPct: row.target_food_cost_pct === null ? null : num(row.target_food_cost_pct),
      })),
      templates: (templatesRes.data ?? []).map((row) => ({
        id: row.id,
        productId: row.product_id,
        effectiveFrom: row.effective_from,
        useStoreDefault: row.use_store_default,
        pcts: {
          ingredient: num(row.ingredient_pct),
          packaging: num(row.packaging_pct),
          labor: num(row.labor_pct),
          overhead: num(row.overhead_pct),
          profit: num(row.profit_pct),
        },
      })),
      settings: settingsRow
        ? {
            openDaysPerMonth: settingsRow.open_days_per_month,
            targetProfitMonthly: num(settingsRow.target_profit_monthly),
            targetFoodCostPct: num(settingsRow.target_food_cost_pct),
            otherVariablePct: num(settingsRow.other_variable_pct),
            priceRounding: settingsRow.price_rounding as PriceRounding,
            cashReserve: settingsRow.cash_reserve === null ? null : num(settingsRow.cash_reserve),
          }
        : DEFAULT_STORE_COST_SETTINGS,
      deliveryCommissionPct: commissions.length > 0 ? Math.max(...commissions) : null,
    },
    error: null,
  };
}

/** บันทึกวัตถุดิบ — ราคาซื้อเปลี่ยนให้เก็บประวัติด้วย */
export async function saveIngredient(scope: StoreScope, input: IngredientInput, userId: string) {
  const supabase = await createSupabaseServerClient();
  const payload = {
    organization_id: scope.organizationId,
    store_id: scope.storeId,
    name: input.name.trim(),
    category: input.category?.trim() || null,
    purchase_unit: input.purchaseUnit.trim(),
    usage_unit: input.usageUnit.trim(),
    usage_per_purchase: input.usagePerPurchase,
    purchase_price: input.purchasePrice,
    yield_pct: input.yieldPct,
    // ไม่ส่งมา = ไม่แตะค่าเดิม
    ...(input.ownCupSkip === undefined ? {} : { own_cup_skip: input.ownCupSkip }),
    updated_at: new Date().toISOString(),
  };

  let previousPrice: number | null = null;
  if (input.id) {
    const existing = await supabase.from("ingredients").select("purchase_price").eq("id", input.id).eq("store_id", scope.storeId).maybeSingle();
    if (existing.error) return { data: null, error: mapError(existing.error).userMessage };
    if (!existing.data) return { data: null, error: "ไม่พบวัตถุดิบนี้" };
    previousPrice = num(existing.data.purchase_price);
  }

  const result = input.id
    ? await supabase.from("ingredients").update(payload).eq("id", input.id).eq("store_id", scope.storeId).select("id").single()
    : await supabase.from("ingredients").insert(payload).select("id").single();
  if (result.error) {
    if (result.error.code === "23505") return { data: null, error: "มีวัตถุดิบชื่อนี้อยู่แล้ว" };
    return { data: null, error: mapError(result.error).userMessage };
  }

  if (previousPrice === null || previousPrice !== input.purchasePrice) {
    // ประวัติราคาเป็นข้อมูลประกอบ — บันทึกไม่ได้ไม่ควรทำให้การแก้วัตถุดิบล้ม
    await supabase.from("ingredient_price_history").insert({
      ingredient_id: result.data.id,
      purchase_price: input.purchasePrice,
      recorded_by: userId,
    });
  }
  return { data: { id: result.data.id, priceChanged: previousPrice !== null && previousPrice !== input.purchasePrice }, error: null };
}

export async function deleteIngredient(storeId: string, ingredientId: string) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("ingredients").delete().eq("id", ingredientId).eq("store_id", storeId);
  if (error) {
    // FK restrict จาก recipe_lines หรือสมุดคลัง ingredient_movements (ประวัติคลังต้องอยู่ครบ)
    if (error.code === "23503") {
      if (/ingredient_usage|ingredient_own_use/.test(String(error.message ?? ""))) {
        return { error: "วัตถุดิบนี้มีประวัติการใช้ที่จดไว้ จึงลบไม่ได้ (ต้องเก็บไว้ตรวจย้อนหลัง)" };
      }
      return String(error.message ?? "").includes("ingredient_movements")
        ? { error: "วัตถุดิบนี้มีประวัติในคลังแล้ว จึงลบไม่ได้ (ต้องเก็บประวัติไว้ตรวจย้อนหลัง)" }
        : { error: "วัตถุดิบนี้ยังอยู่ในสูตรเมนู — เอาออกจากสูตรก่อน" };
    }
    return { error: mapError(error).userMessage };
  }
  return { error: null };
}

/**
 * บันทึกสูตร + ค่าบรรจุภัณฑ์ของเมนูในธุรกรรมเดียว (RPC costing_save_menu, security invoker → ผ่าน RLS)
 * เดิมแยก insert/delete/upsert หลายคำขอ — พังกลางทางแล้วสูตรซ้ำหรือค่าไม่ครบชุด
 */
export async function saveMenuCosting(input: {
  productId: string;
  lines: Array<{ variantId: string | null; modifierOptionId: string | null; ingredientId: string; quantity: number; replacesIngredientId?: string | null }>;
  packagingCost: number;
  targetFoodCostPct: number | null;
}) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("costing_save_menu", {
    p_product_id: input.productId,
    // variantId "" = ทุกตัวเลือก (SQL ใช้ nullif(el->>'variantId', '')::uuid)
    // modifierOptionId "" = สูตรหลัก (ไม่ผูกตัวเลือกเสริม)
    p_lines: input.lines.map((line) => ({
      variantId: line.variantId ?? "",
      modifierOptionId: line.modifierOptionId ?? "",
      ingredientId: line.ingredientId,
      quantity: line.quantity,
      replacesIngredientId: line.replacesIngredientId ?? "",
    })),
    p_packaging_cost: input.packagingCost,
    p_target_food_cost_pct: input.targetFoodCostPct,
  });
  if (!error) return { error: null };
  if (error.code === "23505") return { error: "วัตถุดิบในสูตรซ้ำกัน" };
  if (error.code === "42501") return { error: "ต้องเป็นผู้จัดการขึ้นไปจึงจะแก้สูตรได้" };
  if (error.code === "P0002") return { error: "ไม่พบเมนูนี้" };
  return { error: mapError(error).userMessage };
}

/** ข้อมูลสำหรับปุ่ม "วัตถุดิบ" ข้างตัวเลือกเสริมในหน้าแก้เมนู (/catalog) */
export interface OptionRecipeData {
  /** ไม่ส่งราคาซื้อจริงถึงเบราว์เซอร์ — ส่งแค่ว่าใส่ราคาแล้วหรือยัง */
  ingredients: Array<Pick<Ingredient, "id" | "name" | "usageUnit" | "category"> & { hasPrice: boolean }>;
  lines: Array<{ optionId: string; ingredientId: string; quantity: number; replacesIngredientId: string | null }>;
}

export async function loadOptionRecipeData(storeId: string): Promise<{ data: OptionRecipeData | null; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  const [ingredientsRes, linesRes] = await Promise.all([
    supabase
      .from("ingredients")
      .select("id, name, usage_unit, category, purchase_price")
      .eq("store_id", storeId)
      .eq("is_active", true)
      .order("name")
      .limit(1000),
    supabase
      .from("recipe_lines")
      .select("modifier_option_id, ingredient_id, quantity, replaces_ingredient_id")
      .eq("store_id", storeId)
      .not("modifier_option_id", "is", null)
      .limit(5000),
  ]);
  const firstError = ingredientsRes.error ?? linesRes.error;
  if (firstError) return { data: null, error: mapError(firstError).userMessage };
  return {
    data: {
      ingredients: (ingredientsRes.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        usageUnit: row.usage_unit,
        category: row.category ?? null,
        hasPrice: num(row.purchase_price) > 0,
      })),
      lines: (linesRes.data ?? []).flatMap((row) =>
        row.modifier_option_id ? [{ optionId: row.modifier_option_id, ingredientId: row.ingredient_id, quantity: num(row.quantity), replacesIngredientId: row.replaces_ingredient_id ?? null }] : [],
      ),
    },
    error: null,
  };
}

/** แทนที่วัตถุดิบของตัวเลือกเสริม (ธุรกรรมเดียว) · คืนจำนวนตัวเลือกที่ถูกตั้ง */
export async function saveOptionRecipe(input: {
  optionId: string;
  lines: Array<{ ingredientId: string; quantity: number; replacesIngredientId?: string | null }>;
  applySameName: boolean;
  /** true = เมนูอื่นได้เฉพาะบรรทัดที่เพิ่ง เพิ่ม/แก้ สูตรเดิมของเมนูนั้นอยู่ครบ */
  merge: boolean;
}): Promise<{ data: number | null; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("costing_save_option_lines", {
    p_option_id: input.optionId,
    p_lines: input.lines.map((line) => ({
      ingredientId: line.ingredientId,
      quantity: line.quantity,
      replacesIngredientId: line.replacesIngredientId ?? "",
    })),
    p_apply_same_name: input.applySameName,
    p_merge: input.merge,
  });
  if (!error) return { data: typeof data === "number" ? data : Number(data ?? 0), error: null };
  if (error.code === "23505") return { data: null, error: "วัตถุดิบซ้ำกัน — รวมเป็นบรรทัดเดียว" };
  if (error.code === "42501") return { data: null, error: "ต้องเป็นผู้จัดการขึ้นไปจึงจะแก้สูตรได้" };
  if (error.code === "P0002") return { data: null, error: "ไม่พบตัวเลือกนี้ — รีเฟรชหน้าแล้วลองใหม่" };
  return { data: null, error: mapError(error).userMessage };
}

/** สัดส่วนใหม่ = แถวใหม่ (ประวัติเดิมไม่เปลี่ยน รายงานย้อนหลังใช้ค่าที่มีผล ณ วันขาย) */
export async function insertAllocationTemplate(scope: StoreScope, productId: string | null, pcts: AllocationPcts, userId: string) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("cost_allocation_templates").insert({
    organization_id: scope.organizationId,
    store_id: scope.storeId,
    product_id: productId,
    ingredient_pct: pcts.ingredient,
    packaging_pct: pcts.packaging,
    labor_pct: pcts.labor,
    overhead_pct: pcts.overhead,
    profit_pct: pcts.profit,
    created_by: userId,
  });
  return { error: error ? mapError(error).userMessage : null };
}

/**
 * เลิกใช้สัดส่วนเฉพาะเมนู → กลับไปใช้ของร้าน
 * ไม่ลบประวัติ: เพิ่มแถว use_store_default (ค่า % ในแถวนี้ไม่ถูกใช้ ใส่ค่าเริ่มต้นเพื่อผ่าน constraint รวม 100)
 */
export async function clearProductAllocation(scope: StoreScope, productId: string, userId: string) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("cost_allocation_templates").insert({
    organization_id: scope.organizationId,
    store_id: scope.storeId,
    product_id: productId,
    use_store_default: true,
    ingredient_pct: DEFAULT_ALLOCATION.ingredient,
    packaging_pct: DEFAULT_ALLOCATION.packaging,
    labor_pct: DEFAULT_ALLOCATION.labor,
    overhead_pct: DEFAULT_ALLOCATION.overhead,
    profit_pct: DEFAULT_ALLOCATION.profit,
    created_by: userId,
  });
  return { error: error ? mapError(error).userMessage : null };
}

export async function saveStoreCostSettings(scope: StoreScope, input: Pick<StoreCostSettings, "targetFoodCostPct" | "priceRounding">) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("store_cost_settings").upsert({
    store_id: scope.storeId,
    organization_id: scope.organizationId,
    target_food_cost_pct: input.targetFoodCostPct,
    price_rounding: input.priceRounding,
    updated_at: new Date().toISOString(),
  });
  return { error: error ? mapError(error).userMessage : null };
}
