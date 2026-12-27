import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FloorPlan } from "@/modules/floor-plan/types";

const mocks = vi.hoisted(() => ({
  context: vi.fn(), client: vi.fn(), service: vi.fn(), rpc: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(),
  maybeSingle: vi.fn(), can: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/modules/auth/guards", () => ({ getResolvedCurrentPermissions: mocks.context }));
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: mocks.client, createSupabaseServiceClient: mocks.service }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { getFloorPlanEditorSnapshot, getPublishedFloorPlan, publishFloorPlan, saveFloorPlanDraft } from "@/modules/floor-plan/repository";
import { getPublishedFloorPlanAction, publishFloorPlanAction, saveFloorPlanDraftAction } from "@/app/(dashboard)/settings/tables/floor-plan-actions";

const STORE = "12345678-1234-4234-8234-123456789012";
const OTHER = "12345678-1234-4234-8234-123456789013";
const USER = "12345678-1234-4234-8234-123456789003";
const ORG = "12345678-1234-4234-8234-123456789002";
const plan: FloorPlan = { zones: [] };
const editor = { storeId: STORE, draft: plan, draftRevision: 1, published: plan, publishedRevision: 0, publishedAt: null };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.can.mockReturnValue(true);
  mocks.context.mockResolvedValue({ user: { id: USER }, ctx: { storeId: STORE, organizationId: ORG }, resolved: { can: mocks.can } });
  mocks.client.mockResolvedValue({ rpc: mocks.rpc, from: mocks.from });
  mocks.service.mockResolvedValue({ rpc: mocks.rpc });
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ eq: mocks.eq, maybeSingle: mocks.maybeSingle });
  mocks.rpc.mockResolvedValue({ data: { ok: true, snapshot: editor }, error: null });
  mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
});

describe("ผังร้าน: สิทธิ์และสาขา", () => {
  it("cashier อ่าน published ได้แต่บันทึก/อ่านร่าง/เผยแพร่ไม่ได้", async () => {
    mocks.can.mockImplementation((key: string) => key === "pos.use");
    expect(await getPublishedFloorPlan(STORE)).toEqual({ storeId: STORE, plan, revision: 0, publishedAt: null });
    await expect(getFloorPlanEditorSnapshot(STORE)).rejects.toThrow("ไม่มีสิทธิ์");
    expect(await saveFloorPlanDraftAction({ storeId: STORE, expectedDraftRevision: 0, plan })).toMatchObject({ ok: false });
    expect(await publishFloorPlanAction({ storeId: STORE, expectedDraftRevision: 0, expectedPublishedRevision: 0 })).toMatchObject({ ok: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it("settings manager ที่ไม่มี POS ใช้ editor snapshot ได้ แต่ published action ถูกปิด", async () => {
    mocks.can.mockImplementation((key: string) => key === "settings.manage_store");
    mocks.rpc.mockResolvedValue({ data: editor, error: null });
    expect(await getFloorPlanEditorSnapshot(STORE)).toEqual(editor);
    expect(await getPublishedFloorPlanAction({ storeId: STORE })).toMatchObject({ ok: false });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it("คำขอจากแท็บสาขาเก่าไม่แตะ DB ของสาขาปัจจุบัน", async () => {
    await expect(getPublishedFloorPlan(OTHER)).rejects.toThrow("สาขาที่เปิดใช้งานเปลี่ยนแล้ว");
    expect(await saveFloorPlanDraftAction({ storeId: OTHER, expectedDraftRevision: 0, plan })).toMatchObject({ ok: false, error: expect.stringContaining("สาขา") });
    expect(await publishFloorPlanAction({ storeId: OTHER, expectedDraftRevision: 0, expectedPublishedRevision: 0 })).toMatchObject({ ok: false });
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it("อ่าน published เฉพาะ relation เผยแพร่ โดยจำกัดทั้ง organization และ store", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { store_id: STORE, plan, revision: 2, published_at: "2026-12-27T00:00:00Z" }, error: null });
    expect(await getPublishedFloorPlan(STORE)).toMatchObject({ revision: 2, plan });
    expect(mocks.from).toHaveBeenCalledOnce();
    expect(mocks.from).toHaveBeenCalledWith("store_floor_plan_published");
    expect(mocks.eq).toHaveBeenCalledWith("organization_id", ORG);
    expect(mocks.eq).toHaveBeenCalledWith("store_id", STORE);
    expect(mocks.can).toHaveBeenCalledWith("pos.use");
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it("ผลตอบกลับที่มี storeId ผิดต้องปฏิเสธ", async () => {
    mocks.rpc.mockResolvedValue({ data: { ...editor, storeId: OTHER }, error: null });
    await expect(getFloorPlanEditorSnapshot(STORE)).rejects.toThrow("ไม่สามารถอ่าน");
    mocks.maybeSingle.mockResolvedValue({ data: { store_id: OTHER, plan, revision: 1, published_at: null }, error: null });
    await expect(getPublishedFloorPlan(STORE)).rejects.toThrow("ไม่สามารถอ่าน");
  });
});

describe("ผังร้าน: CAS และ fallback", () => {
  it("ส่ง expected revision ไป RPC ทั้ง save และ publish; ไม่ส่ง draft จาก client ตอน publish", async () => {
    expect(await saveFloorPlanDraft({ storeId: STORE, expectedDraftRevision: 0, plan })).toEqual({ ok: true, snapshot: editor });
    expect(mocks.rpc).toHaveBeenCalledWith("save_floor_plan_draft", { p_store_id: STORE, p_actor_user_id: USER, p_expected_draft_revision: 0, p_plan: plan });
    await publishFloorPlan({ storeId: STORE, expectedDraftRevision: 1, expectedPublishedRevision: 0 });
    expect(mocks.rpc).toHaveBeenCalledWith("publish_floor_plan", { p_store_id: STORE, p_actor_user_id: USER, p_expected_draft_revision: 1, p_expected_published_revision: 0 });
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.service).toHaveBeenCalledTimes(2);
  });

  it("stale revision ไม่ revalidate และบอก conflict ให้ editor รักษางานค้าง", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, conflict: true, error: "stale" }, error: null });
    expect(await saveFloorPlanDraftAction({ storeId: STORE, expectedDraftRevision: 0, plan })).toMatchObject({ ok: false, conflict: true });
    expect(await publishFloorPlanAction({ storeId: STORE, expectedDraftRevision: 1, expectedPublishedRevision: 0 })).toMatchObject({ ok: false, conflict: true });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("ไม่เรียก RPC เมื่อ geometry/เลขฉบับไม่ถูกต้อง", async () => {
    expect(await saveFloorPlanDraft({ storeId: STORE, expectedDraftRevision: 0, plan: { zones: [null] } })).toMatchObject({ ok: false });
    expect(await saveFloorPlanDraft({ storeId: STORE, expectedDraftRevision: -1, plan })).toMatchObject({ ok: false });
    expect(await publishFloorPlan({ storeId: STORE, expectedDraftRevision: 1, expectedPublishedRevision: 0, plan })).toMatchObject({ ok: false });
    expect(await saveFloorPlanDraft({ storeId: STORE, expectedDraftRevision: 0, plan, actorId: OTHER })).toMatchObject({ ok: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it("fallback เฉพาะ migration ของผังร้านที่ยังไม่มี; ไม่กลืนข้อผิดพลาดระบบ", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.get_floor_plan_editor" } });
    expect(await getFloorPlanEditorSnapshot(STORE)).toEqual({ ...editor, draftRevision: 0 });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.store_floor_plan_published'" } });
    expect(await getPublishedFloorPlan(STORE)).toEqual({ storeId: STORE, plan, revision: 0, publishedAt: null });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied" } });
    await expect(getPublishedFloorPlan(STORE)).rejects.toThrow("ไม่มีสิทธิ์");
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42P01", message: "membership_permission_overrides missing" } });
    await expect(getFloorPlanEditorSnapshot(STORE)).rejects.toThrow("ไม่สามารถอ่าน");
  });

  it("save ไม่แก้ published โดยตรง และ publish สำเร็จ revalidate หน้า POS", async () => {
    expect(await saveFloorPlanDraftAction({ storeId: STORE, expectedDraftRevision: 0, plan })).toMatchObject({ ok: true });
    expect(mocks.revalidate).toHaveBeenCalledWith("/settings/tables", "page");
    expect(mocks.revalidate).not.toHaveBeenCalledWith("/pos", "layout");
    expect(await publishFloorPlanAction({ storeId: STORE, expectedDraftRevision: 1, expectedPublishedRevision: 0 })).toMatchObject({ ok: true });
    expect(mocks.revalidate).toHaveBeenCalledWith("/pos", "layout");
  });
});
