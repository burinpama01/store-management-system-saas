"use server";

import { revalidatePath } from "next/cache";
import { getResolvedCurrentPermissions, requirePermission } from "@/modules/auth/guards";
import { parseSetupProfile, parseSetupProfileOrNull } from "@/modules/onboarding/setup-profile";
import { updateStoreSetupProfile } from "@/modules/stores/repository";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";

import { resolveTemplateImport } from "@/modules/onboarding/menu-templates";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { hasBillingAccess } from "@/modules/billing/pricing";
import type { Json } from "@/server/integrations/supabase/database.types";

export async function importMenuTemplateAction(input: unknown): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.manage_store") || !resolved.can("catalog.manage")) {
    return { ok: false, error: "ไม่มีสิทธิ์นำเข้าเมนู" };
  }
  const billing = await getOrganizationBillingState(ctx.organizationId);
  if (ctx.role !== "super_admin" && (!billing || !hasBillingAccess(billing))) {
    return { ok: false, error: "กรุณาเปิดใช้งานแพ็กเกจก่อนนำเข้าเมนู" };
  }
  const client = await createSupabaseServerClient();
  const { data: store, error: profileError } = await client.from("stores").select("setup_profile").eq("id", ctx.storeId).eq("organization_id", ctx.organizationId).maybeSingle();
  if (profileError || !store) return { ok: false, error: "อ่านข้อมูลร้านไม่สำเร็จ กรุณาลองใหม่" };
  const request = resolveTemplateImport(input, parseSetupProfileOrNull(store.setup_profile)?.businessMode ?? null);
  if (!request || request.storeId !== ctx.storeId) return { ok: false, error: "รายการหรือสาขาไม่ถูกต้อง กรุณาโหลดหน้าใหม่" };

  // Service-only RPC rechecks membership and writes all catalog rows in one transaction.
  const service = await createSupabaseServiceClient();
  const { data, error } = await service.rpc("import_quick_start_menu", {
    p_organization_id: ctx.organizationId, p_store_id: ctx.storeId, p_actor_user_id: user.id,
    p_template_id: request.templateId, p_version: request.version, p_items: request.items as Json,
  });
  if (error) return { ok: false, error: "ไม่สามารถยืนยันผลนำเข้า กรุณาลองใหม่ ระบบจะไม่สร้างรายการเดิมซ้ำ" };
  const result = data as { added?: unknown; skipped?: unknown } | null;
  if (!result || typeof result.added !== "number" || typeof result.skipped !== "number") {
    return { ok: false, error: "ตรวจผลนำเข้าไม่สำเร็จ กรุณาโหลดหน้าใหม่ก่อนลองอีกครั้ง" };
  }
  for (const path of ["/onboarding", "/catalog", "/pos", "/dashboard"]) revalidatePath(path);
  return { ok: true, added: result.added, skipped: result.skipped };
}

export async function saveSetupProfileAction(input: unknown): Promise<{ ok: boolean; error: string | null }> {
  const { user, ctx } = await getResolvedCurrentPermissions();
  if (!ctx || !user) return { ok: false, error: "unauthenticated" };
  await requirePermission("settings.manage_store");

  let profile;
  try {
    profile = parseSetupProfile(input);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "invalid_profile" };
  }

  const supabase = await createSupabaseServerClient();
  const before = await supabase
    .from("stores")
    .select("setup_profile")
    .eq("id", ctx.storeId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();
  if (before.error) return { ok: false, error: before.error.message };

  const result = await updateStoreSetupProfile(ctx.storeId, ctx.organizationId, profile);
  if (!result.ok) return { ok: false, error: result.error };

  await supabase.from("audit_logs").insert({
    organization_id: ctx.organizationId,
    store_id: ctx.storeId,
    actor_user_id: user.id,
    target_user_id: null,
    action: "store.setup_profile.update",
    reason: `setup_profile ${JSON.stringify(before.data?.setup_profile ?? null)} → ${JSON.stringify(profile)}`,
  });

  revalidatePath("/onboarding");
  return { ok: true, error: null };
}