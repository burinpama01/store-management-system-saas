"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import type { Json } from "@/server/integrations/supabase/database.types";
import { MenuScanSaveSchema, MenuScanResultSchema, type ScanCatalog, type MenuScanSaveResult } from "@/modules/ai/menu-scan-review";
import { hasBillingAccess } from "@/modules/billing/pricing";
import { getActiveLinkByStore } from "@/modules/connect/repository";
import { syncMenuForLink } from "@/modules/connect/menu-sync";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { listCategories } from "@/modules/catalog/repository";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature } from "@/modules/billing/types";
import { isAiEnabled } from "@/modules/ai/gateway";
import { getQuotaStatus, type QuotaStatus } from "@/modules/ai/quota";

/** รายการหมวดหมู่ปัจจุบันสำหรับ Menu Scan wizard (permission เดิม, scoped เดิม) */
export async function listCategoriesForScan(): Promise<{ ok: true; categories: Array<{ id: string; name: string }> } | { ok: false; error: string }> {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!ctx) redirect("/login");
  if (!resolved.can("catalog.manage")) return { ok: false, error: "forbidden" };
  const res = await listCategories(ctx.storeId);
  if (res.error) return { ok: false, error: res.error.userMessage };
  return {
    ok: true,
    categories: (res.data ?? []).map((c) => ({ id: c.id, name: c.name })),
  };
}
export type MenuScanQuotaView =
  | ({ ok: true; enabled: true } & QuotaStatus)
  | { ok: true; enabled: false; reason: string }
  | { ok: false; error: string };

/** โควตา AI ที่เหลือของเดือนนี้ + สถานะว่าเปิดใช้ AI ได้หรือไม่ (แสดงบนหัว wizard) */
export async function getMenuScanQuotaAction(): Promise<MenuScanQuotaView> {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!ctx) redirect("/login");
  if (!resolved.can("catalog.manage")) return { ok: false, error: "forbidden" };
  const billingState = (await getOrganizationBillingState(ctx.organizationId)) ?? undefined;
  if (billingState && !canUseFeature(billingState, "aiVision")) {
    return { ok: true, enabled: false, reason: "แพ็กเกจปัจจุบันยังไม่รวม AI อ่านเมนู" };
  }
  if (!isAiEnabled()) {
    return { ok: true, enabled: false, reason: "ระบบ AI ยังไม่เปิดใช้งาน — เพิ่มเมนูด้วยมือตามปกติ" };
  }
  const status = await getQuotaStatus({ organizationId: ctx.organizationId });
  return { ok: true, enabled: true, ...status };
}

/** เฉพาะข้อมูลชื่อ หมวด ราคา สถานะ จากร้านปัจจุบัน รวมรายการปิดใช้งาน ป้องกันนำเข้าซ้ำ */
export async function getMenuScanCatalogAction(): Promise<{ok: true; catalog: ScanCatalog} | {ok: false; error: string}> {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("catalog.manage")) return { ok:false, error:"ไม่มีสิทธิ์จัดการเมนู" };
  const client = await createSupabaseServerClient();
  const categories: ScanCatalog["categories"] = [];
  const products: ScanCatalog["products"] = [];
  const limit = 500;
  for (let start = 0; ; start += limit) {
    const { data, error } = await client.from("categories").select("id,name,is_active").eq("store_id",ctx.storeId).eq("organization_id",ctx.organizationId).order("id").range(start,start+limit-1);
    if (error || !data) return {ok:false,error:"อ่านหมวดหมู่ไม่สำเร็จ"};
    categories.push(...data.map(c=>({id:c.id,name:c.name,active:c.is_active})));
    if (data.length < limit) break;
  }
  for (let start = 0; ; start += limit) {
    const { data, error } = await client.from("products").select("id,category_id,name,base_price,is_active").eq("store_id",ctx.storeId).eq("organization_id",ctx.organizationId).order("id").range(start,start+limit-1);
    if (error || !data) return {ok:false,error:"อ่านรายการเมนูเดิมไม่สำเร็จ"};
    products.push(...data.map(p=>({id:p.id,categoryId:p.category_id,name:p.name,price:Number(p.base_price),active:p.is_active})));
    if (data.length < limit) break;
  }
  return {ok:true,catalog:{storeId:ctx.storeId,categories,products}};
}

/** กดยืนยันแล้วเท่านั้น; RPC ล็อกและตรวจเมนูปัจจุบันซ้ำเพื่อกันหลายแท็บ/ข้อมูลเก่า */
export async function saveReviewedMenuScanAction(input: unknown): Promise<{ok:true; results: MenuScanSaveResult[]} | {ok:false; error:string}> {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("catalog.manage")) return {ok:false,error:"ไม่มีสิทธิ์จัดการเมนู"};
  const parsed = MenuScanSaveSchema.safeParse(input);
  if (!parsed.success || parsed.data.storeId !== ctx.storeId) return {ok:false,error:"รายการหรือสาขาไม่ถูกต้อง กรุณาตรวจอีกครั้ง"};
  const billing = await getOrganizationBillingState(ctx.organizationId);
  if (!billing || (ctx.role !== "super_admin" && !hasBillingAccess(billing))) return {ok:false,error:"กรุณาตรวจสอบแพ็กเกจ"};
  if (!canUseFeature(billing,"aiVision")) return {ok:false,error:"แพ็กเกจไม่รองรับ AI สแกนเมนู"};
  const request = parsed.data;
  const creating = request.items.some(item=>item.mode==="add");
  if (creating && request.qr && !canUseFeature(billing,"qrOrdering")) return {ok:false,error:"แพ็กเกจไม่รองรับ QR สั่งอาหาร"};
  const service = await createSupabaseServiceClient();
  const {data,error} = await service.rpc("save_reviewed_menu_scan",{
    p_organization_id:ctx.organizationId,p_store_id:ctx.storeId,p_actor_user_id:user.id,
    p_items:request.items as Json,p_pos:request.pos,p_qr:request.qr,p_delivery:request.delivery,p_station_id:request.kitchenStationId,
  });
  const parsedResult=MenuScanResultSchema.safeParse(data);
  if (error || !parsedResult.success || parsedResult.data.length!==request.items.length) return {ok:false,error:"ไม่สามารถยืนยันผลบันทึก กรุณาตรวจเมนูเดิมอีกครั้งแล้วลองใหม่"};
  const results = parsedResult.data;
  for (const path of ["/catalog","/pos","/onboarding","/dashboard"]) revalidatePath(path);
  if (results.some(r=>r.status==="added" || r.status==="updated")) {
    try { const link=await getActiveLinkByStore(ctx.storeId); if(link) await syncMenuForLink(link,false); } catch { /* ไม่ให้กระทบการบันทึก */ }
  }
  return {ok:true,results};
}
