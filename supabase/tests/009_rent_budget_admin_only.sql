-- ทดสอบสิทธิ์งบค่าเช่า (migration 20270104120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

insert into auth.users(id, email) select ('99990000-0000-0000-0000-00000000010' || n)::uuid, 'rent-' || n || '@example.test' from generate_series(1, 5) n;
insert into organizations(id, name, slug, owner_id) values ('99990000-0000-0000-0000-0000000001a0', 'T', 'rent-test-org', '99990000-0000-0000-0000-000000000101');
insert into stores(id, organization_id, name, slug) values ('99990000-0000-0000-0000-0000000001b0', '99990000-0000-0000-0000-0000000001a0', 'T', 'rent-test-store');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select u::uuid, '99990000-0000-0000-0000-0000000001a0', case when r = 'owner' then null else '99990000-0000-0000-0000-0000000001b0'::uuid end, r, now()
  from (values ('99990000-0000-0000-0000-000000000101','owner'),('99990000-0000-0000-0000-000000000102','admin'),
               ('99990000-0000-0000-0000-000000000103','manager'),('99990000-0000-0000-0000-000000000105','super_admin'),('99990000-0000-0000-0000-000000000104','staff')) v(u,r);
insert into store_cost_budgets(organization_id, store_id, cost_type, name, amount)
select '99990000-0000-0000-0000-0000000001a0', '99990000-0000-0000-0000-0000000001b0', c, n, a
  from (values ('rent','ที่ร้าน',7000),('other','ค่าเช่าโกดัง',900),('utility','ค่าไฟ',2500)) v(c,n,a);

create function pg_temp.act(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-00000000010' || p_n || '","role":"authenticated"}', true) $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
do $$
declare n int; i int; v_org uuid := '99990000-0000-0000-0000-0000000001a0'; v_store uuid := '99990000-0000-0000-0000-0000000001b0'; denied boolean;
begin
  perform pg_temp.act(3);
  perform pg_temp.ok((select string_agg(name, ',') from store_cost_budgets where store_id = v_store) = 'ค่าไฟ', 'ผู้จัดการเห็นเฉพาะงบที่ไม่ใช่ค่าเช่า');
  update store_cost_budgets set amount = 1 where store_id = v_store and cost_type = 'rent'; get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'ผู้จัดการแก้ค่าเช่าไม่ได้');
  delete from store_cost_budgets where store_id = v_store and name like 'ค่าเช่า%'; get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'ผู้จัดการลบค่าเช่าไม่ได้');
  denied := false;
  begin insert into store_cost_budgets(organization_id, store_id, cost_type, name, amount) values (v_org, v_store, 'rent', 'x', 1);
  exception when insufficient_privilege then denied := true; end;
  perform pg_temp.ok(denied, 'ผู้จัดการเพิ่มค่าเช่าไม่ได้');
  denied := false;
  begin update store_cost_budgets set cost_type = 'rent' where store_id = v_store and name = 'ค่าไฟ';
  exception when insufficient_privilege then denied := true; end;
  perform pg_temp.ok(denied, 'ผู้จัดการเปลี่ยนงบอื่นเป็นค่าเช่าไม่ได้');
  update store_cost_budgets set amount = 2600 where store_id = v_store and name = 'ค่าไฟ'; get diagnostics n = row_count;
  perform pg_temp.ok(n = 1, 'ผู้จัดการยังแก้งบอื่นได้');
  perform pg_temp.act(4);
  perform pg_temp.ok((select count(*) from store_cost_budgets where store_id = v_store) = 0, 'พนักงานไม่เห็นงบเลย');
  foreach i in array array[1, 2, 5] loop
    perform pg_temp.act(i);
    perform pg_temp.ok((select count(*) from store_cost_budgets where store_id = v_store) = 3, 'เจ้าของ/แอดมิน/ผู้ดูแลระบบเห็นครบ');
    update store_cost_budgets set amount = 7000 + i where store_id = v_store and cost_type = 'rent'; get diagnostics n = row_count;
    perform pg_temp.ok(n = 1, 'เจ้าของ/แอดมิน/ผู้ดูแลระบบแก้ค่าเช่าได้');
  end loop;
end $$;
reset role;
select pass('งบค่าเช่าเห็นเฉพาะเจ้าของกับแอดมิน');
select * from finish();
rollback;
