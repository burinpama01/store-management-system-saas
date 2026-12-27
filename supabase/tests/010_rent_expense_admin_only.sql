-- ทดสอบสิทธิ์รายจ่ายค่าเช่า (migration 20270105120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

insert into auth.users(id, email) select ('99990000-0000-0000-0000-00000000020' || n)::uuid, 'rentx-' || n || '@example.test' from generate_series(1, 5) n;
insert into organizations(id, name, slug, owner_id) values ('99990000-0000-0000-0000-0000000002a0', 'T', 'rentx-test-org', '99990000-0000-0000-0000-000000000201');
insert into stores(id, organization_id, name, slug) values ('99990000-0000-0000-0000-0000000002b0', '99990000-0000-0000-0000-0000000002a0', 'T', 'rentx-test-store');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select u::uuid, '99990000-0000-0000-0000-0000000002a0', case when r = 'owner' then null else '99990000-0000-0000-0000-0000000002b0'::uuid end, r, now()
  from (values ('99990000-0000-0000-0000-000000000201','owner'),('99990000-0000-0000-0000-000000000202','admin'),
               ('99990000-0000-0000-0000-000000000203','manager'),('99990000-0000-0000-0000-000000000204','cashier'),('99990000-0000-0000-0000-000000000205','staff')) v(u,r);
insert into accounting_categories(id, organization_id, store_id, name, type, cost_type)
select i::uuid, '99990000-0000-0000-0000-0000000002a0', '99990000-0000-0000-0000-0000000002b0', n, t, c
  from (values ('99990000-0000-0000-0000-0000000002c1','สถานที่','expense','rent'),('99990000-0000-0000-0000-0000000002c2','ค่าเช่าโกดัง','expense',null),
               ('99990000-0000-0000-0000-0000000002c3','จิปาถะ','expense',null),('99990000-0000-0000-0000-0000000002c4','รับอื่น','income',null)) v(i,n,t,c);
insert into transactions(organization_id, store_id, type, category_id, category_name, amount, note, date, created_by_user_id)
select '99990000-0000-0000-0000-0000000002a0', '99990000-0000-0000-0000-0000000002b0', t, c::uuid, n, a, note, current_date, '99990000-0000-0000-0000-000000000201'
  from (values ('expense','99990000-0000-0000-0000-0000000002c1','สถานที่',7000,null),('expense','99990000-0000-0000-0000-0000000002c2','ชื่อเก่า',900,null),
               ('expense','99990000-0000-0000-0000-0000000002c3','จิปาถะ',800,'จ่ายค่าเช่า ธ.ค.'),('expense','99990000-0000-0000-0000-0000000002c3','จิปาถะ',50,null),
               ('income','99990000-0000-0000-0000-0000000002c4','รับอื่น',300,'ได้ค่าเช่าตู้')) v(t,c,n,a,note);

create function pg_temp.act(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-00000000020' || p_n || '","role":"authenticated"}', true) $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create function pg_temp.add(p_cat text, p_name text, p_note text) returns boolean language plpgsql as $$
begin
  insert into transactions(organization_id, store_id, type, category_id, category_name, amount, note, date, created_by_user_id)
  values ('99990000-0000-0000-0000-0000000002a0','99990000-0000-0000-0000-0000000002b0','expense',p_cat::uuid,p_name,1,p_note,current_date,auth.uid());
  return true;
exception when insufficient_privilege then return false; end $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
do $$
declare n int; i int; s uuid := '99990000-0000-0000-0000-0000000002b0';
begin
  foreach i in array array[3, 4, 5] loop
    perform pg_temp.act(i);
    perform pg_temp.ok((select string_agg(amount::int::text, ',' order by amount) from transactions where store_id = s) = '50,300', 'ผู้จัดการ/แคชเชียร์/พนักงานเห็นเฉพาะรายการที่ไม่ใช่ค่าเช่า และรายรับไม่ถูกซ่อน');
    perform pg_temp.ok(not pg_temp.add('99990000-0000-0000-0000-0000000002c1', 'สถานที่', null), 'เพิ่มในหมวดประเภทค่าเช่าไม่ได้');
    perform pg_temp.ok(not pg_temp.add('99990000-0000-0000-0000-0000000002c3', 'จิปาถะ', 'ค่าเช่า'), 'เพิ่มค่าเช่าในหมายเหตุไม่ได้');
  end loop;
  perform pg_temp.act(3);
  update transactions set amount = 1 where store_id = s and amount >= 800; get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'ผู้จัดการแก้รายจ่ายค่าเช่าไม่ได้');
  perform pg_temp.act(4);
  perform pg_temp.ok(pg_temp.add('99990000-0000-0000-0000-0000000002c3', 'จิปาถะ', 'น้ำแข็ง'), 'แคชเชียร์ยังบันทึกรายจ่ายอื่นได้');
  foreach i in array array[1, 2] loop
    perform pg_temp.act(i);
    perform pg_temp.ok((select count(*) from transactions where store_id = s and amount >= 300) = 4, 'เจ้าของ/แอดมินเห็นครบ');
    perform pg_temp.ok(pg_temp.add('99990000-0000-0000-0000-0000000002c1', 'สถานที่', 'ค่าเช่า'), 'เจ้าของ/แอดมินบันทึกค่าเช่าได้');
    update accounting_categories set sort_order = 9 where store_id = s; get diagnostics n = row_count;
    perform pg_temp.ok(n = 4, 'เจ้าของ/แอดมินแก้หมวดได้ครบ');
  end loop;
  delete from transactions where store_id = s and amount = 7000; get diagnostics n = row_count;
  perform pg_temp.ok(n = 1, 'แอดมินลบค่าเช่าได้');
end $$;
reset role;

-- ผู้จัดการที่ได้สิทธิ์จัดการบัญชีเพิ่ม: เปลี่ยนหมวดค่าเช่าไม่ได้ หมวดอื่นได้
create policy "t_manage" on accounting_categories for all to authenticated using (true) with check (true);
set local role authenticated;
do $$ declare n int; begin
  perform pg_temp.act(3);
  update accounting_categories set name = name || 'x' where store_id = '99990000-0000-0000-0000-0000000002b0'; get diagnostics n = row_count;
  perform pg_temp.ok(n = 2, 'แก้ได้เฉพาะหมวดที่ไม่ใช่ค่าเช่า');
end $$;
reset role;
select pass('รายจ่ายค่าเช่าเห็นเฉพาะเจ้าของกับแอดมิน');
select * from finish();
rollback;
