import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261228001653_floor_plan_v1.sql", "utf8").replace(/\s+/g, " ");
const types = readFileSync("src/server/integrations/supabase/database.types.ts", "utf8");

describe("migration ผังร้าน v1 (source contract)", () => {
  it("แยก migration ID ของผังร้านออกจาก transaction_images และไม่มี ID ซ้ำ", () => {
    const migrations = readdirSync("supabase/migrations").filter((file) => /^\d+_.+\.sql$/.test(file));
    const ids = migrations.map((file) => file.split("_")[0]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(migrations).toContain("20270106120000_transaction_images.sql");
    expect(migrations).toContain("20261228001653_floor_plan_v1.sql");
  });

  it("เพิ่มตารางแยกร่างและเผยแพร่ต่อสาขา โดย FK ผูกองค์กร ห้ามแก้โต๊ะเดิม", () => {
    for (const relation of ["store_floor_plan_drafts", "store_floor_plan_published"]) {
      expect(sql).toContain(`create table public.${relation} ( store_id uuid primary key`);
      expect(sql).toContain(`alter table public.${relation} enable row level security`);
      expect(types).toContain(`${relation}: {`);
    }
    expect(sql.match(/foreign key \(store_id, organization_id\) references public.stores\(id, organization_id\)/g)).toHaveLength(2);
    expect(sql).not.toMatch(/(?:alter table|update|delete from|insert into) public\.tables\b/i);
    expect(sql).not.toMatch(/(?:alter table|update|delete from|insert into) public\.orders\b/i);
  });

  it("RLS ร่างเฉพาะ settings, published เฉพาะ POS; ห้าม direct writes", () => {
    expect(sql).toContain("on public.store_floor_plan_drafts for select to authenticated using (public.floor_plan_can_access(organization_id, store_id, 'settings.manage_store'))");
    expect(sql).toContain("on public.store_floor_plan_published for select to authenticated using (public.floor_plan_can_access(organization_id, store_id, 'pos.use'))");
    expect(sql).toContain("revoke all on public.store_floor_plan_drafts, public.store_floor_plan_published from public, anon, authenticated");
    expect(sql).toContain("grant select on public.store_floor_plan_drafts, public.store_floor_plan_published to authenticated");
    expect(sql).toContain("grant select on public.store_floor_plan_published to service_role");
    expect(sql).not.toMatch(/create policy[^;]+for (?:all|insert|update|delete)/i);
  });

  it("ตรวจสิทธิ์และความสอดคล้องของร้านใน RPC พร้อมปิด validation helper จาก client", () => {
    expect(sql).toContain("public.user_has_permission_in_store(p_actor_user_id, p_organization_id, p_store_id, p_permission)");
    expect(sql).toContain("m.user_id = p_actor_user_id and m.organization_id = p_organization_id");
    expect(sql).toContain("revoke all on function public.validate_floor_plan(uuid, uuid, jsonb) from public, anon, authenticated");
    expect(sql).toContain("t.store_id = p_store_id and t.organization_id = p_organization_id and t.is_active for share");
    expect(sql.match(/perform public.validate_floor_plan\(v_org, p_store_id, /g)).toHaveLength(2);
  });

  it("บันทึกและเผยแพร่ lock สาขาเดียวกัน, compare draft/public revision และไม่รับ plan ตอน publish", () => {
    expect(sql.match(/pg_advisory_xact_lock\(hashtextextended\('storeos:floorplan:' \|\| p_store_id::text, 0\)\)/g)).toHaveLength(2);
    expect(sql).toContain("v_revision <> p_expected_draft_revision");
    expect(sql).toContain("v_draft_revision <> p_expected_draft_revision or v_published_revision <> p_expected_published_revision");
    expect(sql).toContain("select plan, revision into v_plan, v_draft_revision from public.store_floor_plan_drafts");
    expect(sql).toContain("create or replace function public.publish_floor_plan( p_store_id uuid, p_actor_user_id uuid, p_expected_draft_revision integer, p_expected_published_revision integer )");
    expect(sql).toContain("source_draft_revision = v_draft_revision");
    expect(sql).toContain("revoke all on function public.save_floor_plan_draft(uuid, uuid, integer, jsonb) from public, anon, authenticated");
    expect(sql).toContain("grant execute on function public.save_floor_plan_draft(uuid, uuid, integer, jsonb) to service_role");
    expect(sql).toContain("revoke all on function public.publish_floor_plan(uuid, uuid, integer, integer) from public, anon, authenticated");
    expect(sql).toContain("grant execute on function public.publish_floor_plan(uuid, uuid, integer, integer) to service_role");
    expect(sql).toContain("public.floor_plan_user_can_access(auth.uid(), p_organization_id, p_store_id, p_permission)");
    expect(sql).toContain("public.floor_plan_user_can_access(p_actor_user_id, v_org, p_store_id, 'settings.manage_store')");
    for (const fn of ["save_floor_plan_draft", "publish_floor_plan", "get_floor_plan_editor"]) expect(types).toContain(`${fn}: {`);
  });
});
