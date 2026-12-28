-- รันเฉพาะฐาน schema-only สำหรับทดสอบที่แยกไว้แล้วหลังลง migrations (ไม่ใช่ Supabase จริง)
\set ON_ERROR_STOP on
do $$ begin
  if current_database() not like 'storeos_floor_plan_verify_%' then
    raise exception 'isolated floor-plan verification database required';
  end if;
end $$;

begin;
insert into auth.users(id,email) values
  ('51000000-0000-4000-8000-000000000001','floor-editor@example.invalid'),
  ('51000000-0000-4000-8000-000000000002','floor-pos@example.invalid'),
  ('51000000-0000-4000-8000-000000000003','floor-outsider@example.invalid');
insert into public.organizations(id,name,slug,owner_id) values
  ('52000000-0000-4000-8000-000000000001','Floor test','floor-test','51000000-0000-4000-8000-000000000001'),
  ('52000000-0000-4000-8000-000000000002','Other','floor-other','51000000-0000-4000-8000-000000000003');
insert into public.stores(id,organization_id,name,slug) values
  ('53000000-0000-4000-8000-000000000001','52000000-0000-4000-8000-000000000001','Floor test','floor-test'),
  ('53000000-0000-4000-8000-000000000002','52000000-0000-4000-8000-000000000001','Other branch','floor-branch'),
  ('53000000-0000-4000-8000-000000000003','52000000-0000-4000-8000-000000000002','Other store','floor-other');
insert into public.memberships(organization_id,user_id,store_id,role,joined_at) values
  ('52000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001','admin',now()),
  ('52000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000002','53000000-0000-4000-8000-000000000001','cashier',now()),
  ('52000000-0000-4000-8000-000000000002','51000000-0000-4000-8000-000000000003','53000000-0000-4000-8000-000000000003','owner',now());
insert into public.tables(id,organization_id,store_id,number,is_active,qr_enabled) values
  ('54000000-0000-4000-8000-000000000001','52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001','1',true,true),
  ('54000000-0000-4000-8000-000000000002','52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000002','2',true,true),
  ('54000000-0000-4000-8000-000000000003','52000000-0000-4000-8000-000000000002','53000000-0000-4000-8000-000000000003','3',true,true);

set local role authenticated;
select set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"51000000-0000-4000-8000-000000000001"}',true);

-- แม้ editor จะมีสิทธิ์ แต่ client ต้องไม่เรียก write RPC เอง (รวมการปลอม actor)
do $$
declare
  s uuid := '53000000-0000-4000-8000-000000000001';
  actor uuid := '51000000-0000-4000-8000-000000000001';
  r jsonb;
begin
  if has_table_privilege('authenticated','public.store_floor_plan_drafts','INSERT')
    or has_table_privilege('authenticated','public.store_floor_plan_published','UPDATE')
    or has_function_privilege('authenticated','public.validate_floor_plan(uuid,uuid,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.floor_plan_editor_snapshot(uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.floor_plan_user_can_access(uuid,uuid,uuid,text)','EXECUTE')
    or has_function_privilege('authenticated','public.save_floor_plan_draft(uuid,uuid,integer,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.publish_floor_plan(uuid,uuid,integer,integer)','EXECUTE')
    or has_function_privilege('anon','public.save_floor_plan_draft(uuid,uuid,integer,jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.save_floor_plan_draft(uuid,uuid,integer,jsonb)','EXECUTE') then
    raise exception 'write/validator/editor-helper grant bypass';
  end if;
  r := public.get_floor_plan_editor(s);
  if r->>'draftRevision' is distinct from '0' or r->>'publishedRevision' is distinct from '0'
    or r->'draft' is distinct from '{"zones":[]}'::jsonb then
    raise exception 'empty snapshot expected: %', r;
  end if;
  begin
    perform public.save_floor_plan_draft(s,actor,0,'{"zones":[]}');
    raise exception 'direct authenticated editor write accepted';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS: authenticated editor read only and direct write RPC denied';
end $$;

reset role;
set local role service_role;

do $$
declare
  s uuid := '53000000-0000-4000-8000-000000000001';
  actor uuid := '51000000-0000-4000-8000-000000000001';
  cashier uuid := '51000000-0000-4000-8000-000000000002';
  outsider uuid := '51000000-0000-4000-8000-000000000003';
  branch uuid := '53000000-0000-4000-8000-000000000002';
  obj jsonb := '{"id":"object1","kind":"table","tableId":"54000000-0000-4000-8000-000000000001","x":20,"y":20,"width":60,"height":60,"rotation":0,"shape":"rect"}';
  zone jsonb := '{"id":"zone1","name":"Floor","width":500,"height":500,"objects":[]}';
  plan jsonb;
  plan2 jsonb;
  r jsonb;
begin
  plan := jsonb_build_object('zones',jsonb_build_array(jsonb_set(zone,'{objects}',jsonb_build_array(obj))));
  plan2 := jsonb_set(plan,'{zones,0,name}','"Draft only"');

  begin
    perform public.save_floor_plan_draft(s,cashier,0,plan);
    raise exception 'service RPC cashier actor accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_floor_plan_draft(s,outsider,0,plan);
    raise exception 'service RPC cross-tenant actor accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_floor_plan_draft(s,null,0,plan);
    raise exception 'service RPC missing actor accepted';
  exception when insufficient_privilege then null; end;
  r := public.save_floor_plan_draft(s,actor,0,plan);
  if r->>'ok' is distinct from 'true' or r#>>'{snapshot,draftRevision}' is distinct from '1'
    or r#>'{snapshot,draft}' is distinct from plan or r#>'{snapshot,published}' is distinct from '{"zones":[]}'::jsonb then
    raise exception 'save draft did not preserve published snapshot: %', r;
  end if;
  r := public.save_floor_plan_draft(s,actor,0,plan2);
  if r->>'conflict' is distinct from 'true' then raise exception 'stale draft accepted'; end if;

  r := public.publish_floor_plan(s,actor,0,0);
  if r->>'conflict' is distinct from 'true' then raise exception 'stale publish draft accepted'; end if;
  r := public.publish_floor_plan(s,actor,1,0);
  if r->>'ok' is distinct from 'true' or r#>>'{snapshot,publishedRevision}' is distinct from '1'
    or r#>'{snapshot,published}' is distinct from plan then raise exception 'publish result mismatch: %',r; end if;
  r := public.save_floor_plan_draft(s,actor,1,plan2);
  if r->>'ok' is distinct from 'true' or r#>>'{snapshot,draftRevision}' is distinct from '2'
    or r#>'{snapshot,published}' is distinct from plan then raise exception 'save overwrote published'; end if;
  r := public.publish_floor_plan(s,actor,2,0);
  if r->>'conflict' is distinct from 'true' then raise exception 'stale published revision accepted'; end if;
  r := public.publish_floor_plan(s,actor,1,1);
  if r->>'conflict' is distinct from 'true' then raise exception 'stale draft revision accepted'; end if;

  begin
    perform public.save_floor_plan_draft(branch,actor,0,plan);
    raise exception 'cross-branch store edit accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,jsonb_set(plan,'{zones,0,objects,0,tableId}','"54000000-0000-4000-8000-000000000002"'));
    raise exception 'foreign branch table accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,jsonb_set(plan,'{zones,0,objects,0,tableId}','"54000000-0000-4000-8000-000000000003"'));
    raise exception 'foreign org table accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,jsonb_set(plan,'{zones,0,objects}',jsonb_build_array(obj,jsonb_set(obj,'{id}','"object2"'))));
    raise exception 'duplicate table accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,jsonb_set(plan,'{zones,0,objects,0,x}','499'));
    raise exception 'outside geometry accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,jsonb_set(plan,'{zones,0,objects,0,rotation}','360'));
    raise exception 'invalid rotation accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,jsonb_set(plan,'{zones,0,objects,0,kind}','"plant"'));
    raise exception 'non-table referencing actual table accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,plan || '{"injected":"x"}');
    raise exception 'foreign JSON key accepted';
  exception when invalid_parameter_value then null;
  end;

  raise notice 'PASS: editor save/publish revision and validation';
end $$;

reset role;
do $$
declare s uuid := '53000000-0000-4000-8000-000000000001';
begin
  if (select revision from public.store_floor_plan_drafts where store_id=s) is distinct from 2
    or (select d.plan#>>'{zones,0,name}' from public.store_floor_plan_drafts d where d.store_id=s) is distinct from 'Draft only'
    or (select p.plan#>>'{zones,0,name}' from public.store_floor_plan_published p where p.store_id=s) is distinct from 'Floor'
    or (select revision from public.store_floor_plan_published where store_id=s) is distinct from 1 then
    raise exception 'failed validation changed data';
  end if;
end $$;
update public.tables set is_active=false where id='54000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
declare
  s uuid := '53000000-0000-4000-8000-000000000001';
  actor uuid := '51000000-0000-4000-8000-000000000001';
begin
  begin
    perform public.publish_floor_plan(s,actor,2,1);
    raise exception 'inactive table published';
  exception when invalid_parameter_value then null;
  end;
  raise notice 'PASS: publish rechecks inactive/deleted tables';
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"51000000-0000-4000-8000-000000000002"}',true);
do $$
declare
  s uuid := '53000000-0000-4000-8000-000000000001';
  actor uuid := '51000000-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.store_floor_plan_drafts where store_id=s) <> 0
    or (select count(*) from public.store_floor_plan_published where store_id=s) <> 1
    or (select revision from public.store_floor_plan_published where store_id=s) is distinct from 1 then
    raise exception 'cashier read separation failed';
  end if;
  begin
    perform public.get_floor_plan_editor(s);
    raise exception 'cashier read draft via RPC accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.publish_floor_plan(s,actor,2,1);
    raise exception 'cashier publish accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_floor_plan_draft(s,actor,2,'{"zones":[]}');
    raise exception 'cashier save accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.store_floor_plan_published set revision=5 where store_id=s;
    raise exception 'cashier direct table write accepted';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS: POS sees published only; edit RPC/direct table grants denied';
end $$;

select set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"51000000-0000-4000-8000-000000000003"}',true);
do $$
declare s uuid := '53000000-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.store_floor_plan_drafts where store_id=s) <> 0
    or (select count(*) from public.store_floor_plan_published where store_id=s) <> 0 then
    raise exception 'other tenant sees floor plan';
  end if;
  raise notice 'PASS: other tenant sees no draft/publication';
end $$;


reset role;
insert into public.membership_permission_overrides(
  membership_id, organization_id, store_id, permission_key, granted, granted_by_user_id
)
select id, organization_id, store_id, 'settings.manage_store', false, user_id
from public.memberships where user_id='51000000-0000-4000-8000-000000000001'
  and store_id='53000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
begin
  begin
    perform public.save_floor_plan_draft('53000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001',2,'{"zones":[]}');
    raise exception 'editor override revoke ignored';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS: service RPC respects revoked permission override';
end $$;
reset role;
-- คืนเฉพาะ fixture ใน transaction ทดสอบเพื่อแยกการตรวจสถานะลาออกจาก permission override
update public.membership_permission_overrides set granted=true
where permission_key='settings.manage_store' and organization_id='52000000-0000-4000-8000-000000000001'
  and store_id='53000000-0000-4000-8000-000000000001';
insert into public.employee_profiles(organization_id,store_id,user_id,employment_end_date)
values ('52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001',
        '51000000-0000-4000-8000-000000000001','2000-01-01');
set local role service_role;
do $$
begin
  begin
    perform public.save_floor_plan_draft('53000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001',2,'{"zones":[]}');
    raise exception 'resigned editor actor accepted';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS: resigned actor denied by DB';
end $$;
reset role;
update public.organizations set suspended_at=now() where id='52000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"51000000-0000-4000-8000-000000000002"}',true);
do $$
begin
  if (select count(*) from public.store_floor_plan_published where store_id='53000000-0000-4000-8000-000000000001') <> 0 then
    raise exception 'suspended tenant POS sees publication';
  end if;
  raise notice 'PASS: suspended tenant denied by RLS';
end $$;
reset role;
rollback;
