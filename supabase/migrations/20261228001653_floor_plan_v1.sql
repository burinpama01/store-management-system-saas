-- ผังร้าน v1: โต๊ะจริง/QR/บิลยังใช้ตารางเดิม ผังเก็บเพียงการจัดวาง
-- แยกร่างจากข้อมูลเผยแพร่ เพื่อไม่ให้ POS อ่านร่างผ่าน PostgREST โดยตรง

create table public.store_floor_plan_drafts (
  store_id uuid primary key,
  organization_id uuid not null,
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  revision integer not null check (revision > 0),
  updated_at timestamptz not null default now(),
  foreign key (store_id, organization_id) references public.stores(id, organization_id) on delete cascade
);

create table public.store_floor_plan_published (
  store_id uuid primary key,
  organization_id uuid not null,
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  revision integer not null check (revision > 0),
  source_draft_revision integer not null check (source_draft_revision >= 0),
  published_at timestamptz not null default now(),
  foreign key (store_id, organization_id) references public.stores(id, organization_id) on delete cascade
);

alter table public.store_floor_plan_drafts enable row level security;
alter table public.store_floor_plan_published enable row level security;

-- ไม่ยอมให้สมาชิกที่ถูกระงับ/ลาออกหรือสาขาที่ปิดใช้เข้าถึงผัง แม้เข้าผ่าน RPC โดยตรง
-- ใช้ permission resolver ส่วนกลาง (รวม override) และเลือก membership สาขาก่อนองค์กรเหมือนระบบเดิม
create or replace function public.floor_plan_user_can_access(
  p_actor_user_id uuid, p_organization_id uuid, p_store_id uuid, p_permission text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
  v_membership_store uuid;
  v_suspended_at timestamptz;
  v_timezone text;
begin
  if p_actor_user_id is null or p_permission is null
    or p_permission not in ('pos.use', 'settings.manage_store') then
    return false;
  end if;
  select o.suspended_at, s.timezone into v_suspended_at, v_timezone
    from public.stores s
    join public.organizations o on o.id = s.organization_id
    where s.id = p_store_id and s.organization_id = p_organization_id and s.is_active;
  if not found then return false; end if;
  select m.role, m.store_id into v_role, v_membership_store
    from public.memberships m
    where m.user_id = p_actor_user_id and m.organization_id = p_organization_id
      and (m.store_id = p_store_id or m.store_id is null) and m.joined_at is not null
    order by case when m.store_id = p_store_id then 0 else 1 end
    limit 1;
  if not found or (v_suspended_at is not null and v_role <> 'super_admin') then
    return false;
  end if;

  if v_role not in ('owner', 'super_admin') then
    if v_membership_store is not null and exists (
      select 1 from public.employee_profiles e
      where e.store_id = p_store_id and e.organization_id = p_organization_id and e.user_id = p_actor_user_id
        and e.employment_end_date < (now() at time zone coalesce(v_timezone, 'Asia/Bangkok'))::date
    ) then
      return false;
    end if;
    if v_membership_store is null and exists (
      select 1 from public.employee_profiles e
      where e.organization_id = p_organization_id and e.user_id = p_actor_user_id
    ) and not exists (
      select 1 from public.employee_profiles e join public.stores s on s.id = e.store_id
      where e.organization_id = p_organization_id and e.user_id = p_actor_user_id
        and (e.employment_end_date is null
          or e.employment_end_date >= (now() at time zone coalesce(s.timezone, 'Asia/Bangkok'))::date)
    ) then
      return false;
    end if;
  end if;

  return coalesce(public.user_has_permission_in_store(p_actor_user_id, p_organization_id, p_store_id, p_permission), false);
end;
$$;

revoke all on function public.floor_plan_user_can_access(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;

-- RLS ตรวจ auth.uid() ของ caller; ไม่อนุญาต client ระบุ actor ของผู้ใช้อื่น
create or replace function public.floor_plan_can_access(p_organization_id uuid, p_store_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.floor_plan_user_can_access(auth.uid(), p_organization_id, p_store_id, p_permission)
$$;
revoke all on function public.floor_plan_can_access(uuid, uuid, text) from public, anon;
grant execute on function public.floor_plan_can_access(uuid, uuid, text) to authenticated, service_role;

create policy "floor_plan_drafts: settings manager can read"
  on public.store_floor_plan_drafts for select to authenticated
  using (public.floor_plan_can_access(organization_id, store_id, 'settings.manage_store'));
create policy "floor_plan_published: POS can read"
  on public.store_floor_plan_published for select to authenticated
  using (public.floor_plan_can_access(organization_id, store_id, 'pos.use'));

-- ไม่มี authenticated INSERT/UPDATE/DELETE policy หรือสิทธิ์เขียนระดับตาราง
-- เขียนผ่าน RPC ที่ตรวจสิทธิ์/ข้อมูล/ฉบับล่าสุดเท่านั้น
revoke all on public.store_floor_plan_drafts, public.store_floor_plan_published from public, anon, authenticated;
grant select on public.store_floor_plan_drafts, public.store_floor_plan_published to authenticated;
-- Public storefront projection ใช้ service client อ่านผังเผยแพร่เท่านั้น: ไม่พึ่ง default ACL
grant select on public.store_floor_plan_published to service_role;

-- ตรวจ JSON อีกครั้งฝั่ง DB (RPC อาจถูกเรียกโดยไม่ผ่าน TypeScript)
-- ภายในธุรกรรมเท่านั้น; ล็อกแถวโต๊ะเพื่อกัน deactivate/delete พร้อมการเผยแพร่
create or replace function public.validate_floor_plan(
  p_organization_id uuid, p_store_id uuid, p_plan jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_zone jsonb;
  v_object jsonb;
  v_id text;
  v_kind text;
  v_zone_ids text[] := array[]::text[];
  v_object_ids text[] := array[]::text[];
  v_table_ids uuid[] := array[]::uuid[];
  v_table_id uuid;
  v_count integer := 0;
  v_zone_width numeric;
  v_zone_height numeric;
  v_x numeric;
  v_y numeric;
  v_width numeric;
  v_height numeric;
  v_rotation numeric;
begin
  if p_plan is null or jsonb_typeof(p_plan) is distinct from 'object'
    or octet_length(p_plan::text) > 1048576 then
    raise exception using errcode = '22023', message = 'รูปแบบผังร้านไม่ถูกต้อง';
  end if;
  if p_plan - 'zones' <> '{}'::jsonb or jsonb_typeof(p_plan->'zones') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'รูปแบบโซนในผังไม่ถูกต้อง';
  end if;
  if jsonb_array_length(p_plan->'zones') > 20 then
    raise exception using errcode = '22023', message = 'จำนวนโซนเกินกำหนด';
  end if;

  for v_zone in select value from jsonb_array_elements(p_plan->'zones') loop
    if jsonb_typeof(v_zone) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'รูปแบบโซนในผังไม่ถูกต้อง';
    end if;
    if v_zone - array['id','name','width','height','objects'] <> '{}'::jsonb
      or jsonb_typeof(v_zone->'id') is distinct from 'string'
      or jsonb_typeof(v_zone->'name') is distinct from 'string'
      or jsonb_typeof(v_zone->'width') is distinct from 'number'
      or jsonb_typeof(v_zone->'height') is distinct from 'number'
      or jsonb_typeof(v_zone->'objects') is distinct from 'array' then
      raise exception using errcode = '22023', message = 'รูปแบบโซนในผังไม่ถูกต้อง';
    end if;
    v_id := v_zone->>'id';
    if v_id !~ '^[A-Za-z0-9_-]{1,80}$' or v_id = any(v_zone_ids)
      or char_length(v_zone->>'name') > 80 or (v_zone->>'name') !~ '[^[:space:]]' then
      raise exception using errcode = '22023', message = 'รหัสโซนซ้ำหรือชื่อโซนไม่ถูกต้อง';
    end if;
    v_zone_ids := array_append(v_zone_ids, v_id);
    v_zone_width := (v_zone->>'width')::numeric;
    v_zone_height := (v_zone->>'height')::numeric;
    if v_zone_width not between 100 and 5000 or v_zone_height not between 100 and 5000 then
      raise exception using errcode = '22023', message = 'ขนาดโซนไม่ถูกต้อง';
    end if;

    for v_object in select value from jsonb_array_elements(v_zone->'objects') loop
      v_count := v_count + 1;
      if v_count > 500 or jsonb_typeof(v_object) is distinct from 'object' then
        raise exception using errcode = '22023', message = 'วัตถุในผังร้านไม่ถูกต้องหรือเกินกำหนด';
      end if;
      if v_object - array['id','kind','tableId','x','y','width','height','rotation','shape','label'] <> '{}'::jsonb
        or jsonb_typeof(v_object->'id') is distinct from 'string'
        or jsonb_typeof(v_object->'kind') is distinct from 'string'
        or jsonb_typeof(v_object->'x') is distinct from 'number'
        or jsonb_typeof(v_object->'y') is distinct from 'number'
        or jsonb_typeof(v_object->'width') is distinct from 'number'
        or jsonb_typeof(v_object->'height') is distinct from 'number'
        or jsonb_typeof(v_object->'rotation') is distinct from 'number' then
        raise exception using errcode = '22023', message = 'รูปแบบวัตถุในผังร้านไม่ถูกต้อง';
      end if;
      v_id := v_object->>'id';
      v_kind := v_object->>'kind';
      if v_id !~ '^[A-Za-z0-9_-]{1,80}$' or v_id = any(v_object_ids)
        or v_kind not in ('table','door','wall','bar','plant','restroom','label') then
        raise exception using errcode = '22023', message = 'รหัสวัตถุซ้ำหรือชนิดวัตถุไม่ถูกต้อง';
      end if;
      v_object_ids := array_append(v_object_ids, v_id);
      if v_object ? 'label' and (jsonb_typeof(v_object->'label') is distinct from 'string' or char_length(v_object->>'label') > 80) then
        raise exception using errcode = '22023', message = 'ป้ายวัตถุไม่ถูกต้อง';
      end if;
      if v_object ? 'shape' and (jsonb_typeof(v_object->'shape') is distinct from 'string' or (v_object->>'shape') not in ('rect','round')) then
        raise exception using errcode = '22023', message = 'รูปทรงวัตถุไม่ถูกต้อง';
      end if;

      v_x := (v_object->>'x')::numeric;
      v_y := (v_object->>'y')::numeric;
      v_width := (v_object->>'width')::numeric;
      v_height := (v_object->>'height')::numeric;
      v_rotation := (v_object->>'rotation')::numeric;
      -- x,y,width,height คือกล่องจัดวางก่อนหมุน (rotation ถูกเก็บและตรวจแยก)
      if v_x < 0 or v_y < 0 or v_width < 1 or v_height < 1
        or v_x + v_width > v_zone_width or v_y + v_height > v_zone_height
        or v_rotation < 0 or v_rotation >= 360 then
        raise exception using errcode = '22023', message = 'ขนาด ตำแหน่ง หรือมุมหมุนวัตถุไม่ถูกต้อง';
      end if;

      if v_kind = 'table' then
        if jsonb_typeof(v_object->'tableId') is distinct from 'string'
          or (v_object->>'tableId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception using errcode = '22023', message = 'กรุณาเลือกโต๊ะเดิมในร้าน';
        end if;
        v_table_id := (v_object->>'tableId')::uuid;
        if v_table_id = any(v_table_ids) then
          raise exception using errcode = '22023', message = 'โต๊ะเดียวกันถูกวางซ้ำในผังร้าน';
        end if;
        v_table_ids := array_append(v_table_ids, v_table_id);
        perform 1 from public.tables t
          where t.id = v_table_id and t.store_id = p_store_id
            and t.organization_id = p_organization_id and t.is_active
          for share;
        if not found then
          raise exception using errcode = '22023', message = 'โต๊ะไม่อยู่ในร้านหรือไม่ได้เปิดใช้งาน';
        end if;
      elsif v_object ? 'tableId' then
        raise exception using errcode = '22023', message = 'วัตถุที่ไม่ใช่โต๊ะห้ามอ้างอิงโต๊ะ';
      end if;
    end loop;
  end loop;
end;
$$;
revoke all on function public.validate_floor_plan(uuid, uuid, jsonb) from public, anon, authenticated;

-- Snapshot ของ editor อ่านทั้งสองฉบับผ่านสิทธิ์ settings.manage_store
-- ผู้ใช้ POS ที่ไม่ได้สิทธิ์แก้จะอ่านได้เฉพาะตาราง published ตาม RLS
-- helper ภายในเท่านั้น ใช้คืน snapshot หลัง write โดยไม่ต้องปลอม JWT ของ server
create or replace function public.floor_plan_editor_snapshot(p_store_id uuid, p_organization_id uuid)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'storeId', p_store_id,
    'draft', coalesce(d.plan, '{"zones":[]}'::jsonb),
    'draftRevision', coalesce(d.revision, 0),
    'published', coalesce(p.plan, '{"zones":[]}'::jsonb),
    'publishedRevision', coalesce(p.revision, 0),
    'publishedAt', p.published_at
  )
  from public.stores s
  left join public.store_floor_plan_drafts d on d.store_id = s.id and d.organization_id = s.organization_id
  left join public.store_floor_plan_published p on p.store_id = s.id and p.organization_id = s.organization_id
  where s.id = p_store_id and s.organization_id = p_organization_id
$$;
revoke all on function public.floor_plan_editor_snapshot(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.get_floor_plan_editor(p_store_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.stores where id = p_store_id;
  if not found or not public.floor_plan_can_access(v_org, p_store_id, 'settings.manage_store') then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์จัดการผังร้าน';
  end if;
  return public.floor_plan_editor_snapshot(p_store_id, v_org);
end;
$$;
revoke all on function public.get_floor_plan_editor(uuid) from public, anon;
grant execute on function public.get_floor_plan_editor(uuid) to authenticated;

-- ล็อกต่อสาขาแบบ transaction-level เพื่อ serialize การบันทึกและเผยแพร่ทั้งคู่
-- รวมการเพิ่ม revision + อ่านฉบับใหม่ใน transaction เดียว; ข้อมูลเก่าไม่ถูกเขียนทับ
create or replace function public.save_floor_plan_draft(
  p_store_id uuid, p_actor_user_id uuid, p_expected_draft_revision integer, p_plan jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_revision integer;
begin
  select organization_id into v_org from public.stores where id = p_store_id;
  if not found or not public.floor_plan_user_can_access(p_actor_user_id, v_org, p_store_id, 'settings.manage_store') then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์จัดการผังร้าน';
  end if;
  if p_expected_draft_revision is null or p_expected_draft_revision < 0 or p_expected_draft_revision >= 2147483647 then
    raise exception using errcode = '22023', message = 'เลขฉบับร่างไม่ถูกต้อง';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('storeos:floorplan:' || p_store_id::text, 0));
  if not public.floor_plan_user_can_access(p_actor_user_id, v_org, p_store_id, 'settings.manage_store') then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์จัดการผังร้าน';
  end if;

  select revision into v_revision from public.store_floor_plan_drafts
    where store_id = p_store_id and organization_id = v_org;
  v_revision := coalesce(v_revision, 0);
  if v_revision <> p_expected_draft_revision then
    return jsonb_build_object('ok', false, 'conflict', true, 'error', 'ผังร้านถูกแก้ไขแล้ว กรุณาโหลดฉบับล่าสุดก่อน');
  end if;
  perform public.validate_floor_plan(v_org, p_store_id, p_plan);
  if v_revision = 0 then
    insert into public.store_floor_plan_drafts(store_id, organization_id, plan, revision)
      values (p_store_id, v_org, p_plan, 1);
  else
    update public.store_floor_plan_drafts set plan = p_plan, revision = v_revision + 1, updated_at = now()
      where store_id = p_store_id and organization_id = v_org and revision = p_expected_draft_revision;
    if not found then
      return jsonb_build_object('ok', false, 'conflict', true, 'error', 'ผังร้านถูกแก้ไขแล้ว กรุณาโหลดฉบับล่าสุดก่อน');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'snapshot', public.floor_plan_editor_snapshot(p_store_id, v_org));
end;
$$;
-- เฉพาะ server action ที่ผ่าน guard ของแอป; client ไม่สามารถเรียก RPC เขียนข้าม guard โดยตรง
revoke all on function public.save_floor_plan_draft(uuid, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_floor_plan_draft(uuid, uuid, integer, jsonb) to service_role;

create or replace function public.publish_floor_plan(
  p_store_id uuid, p_actor_user_id uuid, p_expected_draft_revision integer, p_expected_published_revision integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_draft_revision integer;
  v_published_revision integer;
  v_plan jsonb;
begin
  select organization_id into v_org from public.stores where id = p_store_id;
  if not found or not public.floor_plan_user_can_access(p_actor_user_id, v_org, p_store_id, 'settings.manage_store') then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์จัดการผังร้าน';
  end if;
  if p_expected_draft_revision is null or p_expected_published_revision is null
    or p_expected_draft_revision < 0 or p_expected_draft_revision >= 2147483647
    or p_expected_published_revision < 0 or p_expected_published_revision >= 2147483647 then
    raise exception using errcode = '22023', message = 'เลขฉบับผังร้านไม่ถูกต้อง';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('storeos:floorplan:' || p_store_id::text, 0));
  if not public.floor_plan_user_can_access(p_actor_user_id, v_org, p_store_id, 'settings.manage_store') then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์จัดการผังร้าน';
  end if;

  select plan, revision into v_plan, v_draft_revision from public.store_floor_plan_drafts
    where store_id = p_store_id and organization_id = v_org;
  select revision into v_published_revision from public.store_floor_plan_published
    where store_id = p_store_id and organization_id = v_org;
  v_draft_revision := coalesce(v_draft_revision, 0);
  v_published_revision := coalesce(v_published_revision, 0);
  if v_draft_revision <> p_expected_draft_revision or v_published_revision <> p_expected_published_revision then
    return jsonb_build_object('ok', false, 'conflict', true, 'error', 'ฉบับร่างหรือฉบับเผยแพร่เปลี่ยนแล้ว กรุณาโหลดฉบับล่าสุดก่อน');
  end if;
  v_plan := coalesce(v_plan, '{"zones":[]}'::jsonb);
  -- ตรวจอีกครั้งในวันเผยแพร่ เผื่อโต๊ะถูกลบหรือปิดใช้งานหลังบันทึกร่าง
  perform public.validate_floor_plan(v_org, p_store_id, v_plan);

  if v_published_revision = 0 then
    insert into public.store_floor_plan_published(store_id, organization_id, plan, revision, source_draft_revision)
      values (p_store_id, v_org, v_plan, 1, v_draft_revision);
  else
    update public.store_floor_plan_published set
      plan = v_plan, revision = v_published_revision + 1, source_draft_revision = v_draft_revision, published_at = now()
      where store_id = p_store_id and organization_id = v_org and revision = p_expected_published_revision;
    if not found then
      return jsonb_build_object('ok', false, 'conflict', true, 'error', 'ฉบับเผยแพร่เปลี่ยนแล้ว กรุณาโหลดฉบับล่าสุดก่อน');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'snapshot', public.floor_plan_editor_snapshot(p_store_id, v_org));
end;
$$;
revoke all on function public.publish_floor_plan(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.publish_floor_plan(uuid, uuid, integer, integer) to service_role;
