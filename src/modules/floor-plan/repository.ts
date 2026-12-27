import "server-only";
import { z } from "zod";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import type { Json } from "@/server/integrations/supabase/database.types";
import type { FloorPlanActionResult, FloorPlanEditorSnapshot, PublishedFloorPlanSnapshot } from "./types";
import { emptyFloorPlan, floorPlanRevisionSchema, floorPlanStoreIdSchema, validateFloorPlan } from "./validation";

type FloorPlanPermission = "settings.manage_store" | "pos.use";
type DbError = { code?: string; message?: string };
const editPermission: FloorPlanPermission = "settings.manage_store";
const posPermission: FloorPlanPermission = "pos.use";
const readFailure = "ไม่สามารถอ่านผังร้านได้ กรุณาลองใหม่";
const writeFailure = "ไม่สามารถบันทึกผังร้านได้ กรุณาลองใหม่";
const missingSchemaMessage = "ระบบผังร้านยังไม่พร้อมใช้งาน กรุณาอัปเดตฐานข้อมูลก่อน";

export class FloorPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FloorPlanError";
  }
}

export function floorPlanErrorMessage(error: unknown, fallback: string): string {
  return error instanceof FloorPlanError ? error.message : fallback;
}

async function getFloorPlanContext(storeId: string, permission: FloorPlanPermission) {
  if (!floorPlanStoreIdSchema.safeParse(storeId).success) throw new FloorPlanError("รหัสสาขาไม่ถูกต้อง");
  const { ctx, resolved, user } = await getResolvedCurrentPermissions();
  // เปลี่ยนสาขาในแท็บอื่นแล้วส่งคำสั่งจากหน้าเดิม = ปฏิเสธ ไม่ใช้สาขาปัจจุบันแทนของเดิม
  if (ctx.storeId !== storeId) throw new FloorPlanError("สาขาที่เปิดใช้งานเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่");
  if (!resolved.can(permission)) throw new FloorPlanError("ไม่มีสิทธิ์เข้าถึงผังร้าน");
  return { organizationId: ctx.organizationId, userId: user.id };
}

/** Fallback เฉพาะชื่อ relation/function ผังร้านที่ระบบเก่ายังไม่มี ไม่กลืน permission หรือ error อื่น */
export function isFloorPlanSchemaMissing(error: DbError): boolean {
  const name = error.message ?? "";
  if (error.code === "42P01" || error.code === "PGRST205") {
    return /store_floor_plan_(?:drafts|published)\b/.test(name);
  }
  if (error.code === "42883" || error.code === "PGRST202") {
    return /\b(?:get_floor_plan_editor|save_floor_plan_draft|publish_floor_plan)\b/.test(name);
  }
  return false;
}

function databaseError(error: DbError, mode: "read" | "write"): FloorPlanError {
  if (isFloorPlanSchemaMissing(error)) return new FloorPlanError(missingSchemaMessage);
  if (error.code === "42501") return new FloorPlanError("ไม่มีสิทธิ์เข้าถึงผังร้าน");
  // ข้อความ 22023 มาจาก validator ของ floor plan RPC โดยตรง
  if (mode === "write" && error.code === "22023") {
    return new FloorPlanError("ผังร้านไม่ผ่านการตรวจสอบ กรุณาตรวจโต๊ะและตำแหน่งอีกครั้ง");
  }
  return new FloorPlanError(mode === "read" ? readFailure : writeFailure);
}

const revisionSnapshotSchema = z.number().int().min(0).max(2_147_483_647);
const timestampSchema = z.string().refine((value) => Number.isFinite(Date.parse(value))).nullable();
const editorSchema = z.object({
  storeId: floorPlanStoreIdSchema,
  draft: z.unknown(),
  draftRevision: revisionSnapshotSchema,
  published: z.unknown(),
  publishedRevision: revisionSnapshotSchema,
  publishedAt: timestampSchema,
}).strict();

function parseEditorSnapshot(value: unknown, expectedStore: string): FloorPlanEditorSnapshot {
  const parsed = editorSchema.safeParse(value);
  if (!parsed.success || parsed.data.storeId !== expectedStore) throw new FloorPlanError(readFailure);
  const draft = validateFloorPlan(parsed.data.draft);
  const published = validateFloorPlan(parsed.data.published);
  if (!draft.ok || !published.ok) throw new FloorPlanError(readFailure);
  return {
    ...parsed.data,
    draft: draft.plan,
    published: published.plan,
  };
}

function emptyEditor(storeId: string): FloorPlanEditorSnapshot {
  return {
    storeId,
    draft: emptyFloorPlan(),
    draftRevision: 0,
    published: emptyFloorPlan(),
    publishedRevision: 0,
    publishedAt: null,
  };
}

function emptyPublished(storeId: string): PublishedFloorPlanSnapshot {
  return { storeId, plan: emptyFloorPlan(), revision: 0, publishedAt: null };
}

export async function getFloorPlanEditorSnapshot(storeId: string): Promise<FloorPlanEditorSnapshot> {
  await getFloorPlanContext(storeId, editPermission);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_floor_plan_editor", { p_store_id: storeId });
  if (error) {
    if (isFloorPlanSchemaMissing(error)) return emptyEditor(storeId);
    throw databaseError(error, "read");
  }
  return parseEditorSnapshot(data, storeId);
}

export async function getPublishedFloorPlan(storeId: string): Promise<PublishedFloorPlanSnapshot> {
  const { organizationId } = await getFloorPlanContext(storeId, posPermission);
  // client ผู้ใช้ (รวม NativeRequestContext) เท่านั้น: อ่านตาม RLS
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("store_floor_plan_published")
    .select("store_id, plan, revision, published_at")
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) {
    if (isFloorPlanSchemaMissing(error)) return emptyPublished(storeId);
    throw databaseError(error, "read");
  }
  if (!data) return emptyPublished(storeId);
  const validated = validateFloorPlan(data.plan);
  const revision = revisionSnapshotSchema.safeParse(data.revision);
  const publishedAt = timestampSchema.safeParse(data.published_at);
  if (data.store_id !== storeId || !validated.ok || !revision.success || !publishedAt.success) {
    throw new FloorPlanError(readFailure);
  }
  return { storeId, plan: validated.plan, revision: revision.data, publishedAt: publishedAt.data };
}

const saveInput = z.object({
  storeId: floorPlanStoreIdSchema,
  expectedDraftRevision: floorPlanRevisionSchema,
  plan: z.unknown(),
}).strict();

const publishInput = z.object({
  storeId: floorPlanStoreIdSchema,
  expectedDraftRevision: floorPlanRevisionSchema,
  expectedPublishedRevision: floorPlanRevisionSchema,
}).strict();

const mutationResponse = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), snapshot: z.unknown() }).strict(),
  z.object({ ok: z.literal(false), conflict: z.boolean().optional(), error: z.string() }).strict(),
]);

function parseMutationResult(value: unknown, storeId: string): FloorPlanActionResult {
  const parsed = mutationResponse.safeParse(value);
  if (!parsed.success) throw new FloorPlanError(writeFailure);
  if (parsed.data.ok) return { ok: true, snapshot: parseEditorSnapshot(parsed.data.snapshot, storeId) };
  if (parsed.data.conflict) {
    return { ok: false, conflict: true, error: "ผังร้านถูกแก้ไขหรือเผยแพร่แล้ว กรุณาโหลดฉบับล่าสุดก่อน" };
  }
  return { ok: false, error: writeFailure };
}

export async function saveFloorPlanDraft(input: unknown): Promise<FloorPlanActionResult> {
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "ข้อมูลบันทึกร่างไม่ถูกต้อง" };
  const { storeId, expectedDraftRevision, plan } = parsed.data;
  const { userId } = await getFloorPlanContext(storeId, editPermission);
  const validation = validateFloorPlan(plan);
  if (!validation.ok) return validation;
  // RPC เขียนสิทธิ์ service-role เท่านั้น; actor จาก session ที่ตรวจแล้ว ไม่ใช่จาก client
  const supabase = await createSupabaseServiceClient();
  const { data, error } = await supabase.rpc("save_floor_plan_draft", {
    p_store_id: storeId,
    p_actor_user_id: userId,
    p_expected_draft_revision: expectedDraftRevision,
    // Schema แบบ strict ทำให้มีเพียงค่า JSON ที่ตรวจรูปแบบและขอบเขตแล้ว
    p_plan: validation.plan as unknown as Json,
  });
  if (error) throw databaseError(error, "write");
  return parseMutationResult(data, storeId);
}

export async function publishFloorPlan(input: unknown): Promise<FloorPlanActionResult> {
  const parsed = publishInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "ข้อมูลเผยแพร่ผังร้านไม่ถูกต้อง" };
  const { storeId, expectedDraftRevision, expectedPublishedRevision } = parsed.data;
  const { userId } = await getFloorPlanContext(storeId, editPermission);
  const supabase = await createSupabaseServiceClient();
  const { data, error } = await supabase.rpc("publish_floor_plan", {
    p_store_id: storeId,
    p_actor_user_id: userId,
    p_expected_draft_revision: expectedDraftRevision,
    p_expected_published_revision: expectedPublishedRevision,
  });
  if (error) throw databaseError(error, "write");
  return parseMutationResult(data, storeId);
}
