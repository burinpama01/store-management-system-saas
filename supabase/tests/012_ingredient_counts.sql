-- ทดสอบการตรวจนับวัตถุดิบตามรอบ (migration 20270108120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

create temp table t(k text primary key, id uuid not null default gen_random_uuid()) on commit drop;
insert into t(k) select unnest(array['org','orgx','store','store2','storex','cat','st_bar','st_kit','latte','curry','milk','egg','rice','salt','other',
  'owner','manager','manager2','staff','staff2','outsider','r1','r2','r3',
  'pie','tea','flour','leaf','bag','box','ice']);
grant select on t to authenticated;
create function pg_temp.i(p text) returns uuid language sql as $$ select id from t where k = p $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; raise notice 'ok: %', p_msg; end $$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(p), 'role', 'authenticated')::text, true) $$;
-- ต้องล้มเหลวด้วยข้อความที่ระบุ
create function pg_temp.fails(p_sql text, p_error text, p_msg text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like '%' || p_error || '%' then raise notice 'ok: %', p_msg; return; end if;
    raise exception 'FAIL: % (ได้ %)', p_msg, sqlerrm;
  end;
  raise exception 'FAIL: % (ไม่ล้มเหลว)', p_msg;
end $$;
create function pg_temp.save(p_ing text, p_side text, p_qty numeric, p_req uuid default gen_random_uuid(), p_store text default 'store') returns text language sql as $$
  select ingredient_count_save(pg_temp.i(p_store), pg_temp.i(p_ing), p_side, p_qty, null, p_req)->>'status' $$;
create function pg_temp.cid(p_ing text) returns uuid language sql as $$
  select id from ingredient_counts where ingredient_id = pg_temp.i(p_ing) order by last_counted_at desc nulls last limit 1 $$;
create function pg_temp.decide(p_ing text, p_decision text, p_qty numeric) returns text language sql as $$
  select ingredient_count_decide(pg_temp.i('store'), pg_temp.cid(p_ing), p_decision, p_qty, null)->>'status' $$;
create function pg_temp.hand(p_ing text) returns numeric language sql as $$ select on_hand from ingredient_stock where ingredient_id = pg_temp.i(p_ing) $$;
create function pg_temp.row(p_ing text, p_store text default 'store') returns jsonb language sql as $$
  select x from jsonb_array_elements(ingredient_count_sheet(pg_temp.i(p_store))->'items') x where x->>'ingredientId' = pg_temp.i(p_ing)::text $$;

insert into auth.users(id, email) select id, 'count-' || k || '@example.test' from t where k in ('owner','manager','manager2','staff','staff2','outsider');
insert into organizations(id, name, slug, owner_id) values
  (pg_temp.i('org'), 'T', 'count-test-org', pg_temp.i('owner')), (pg_temp.i('orgx'), 'X', 'count-test-orgx', pg_temp.i('outsider'));
insert into subscriptions(organization_id, plan, status, current_period_end)
select pg_temp.i(o), 'premium', 'active', now() + interval '30 days' from unnest(array['org','orgx']) o
on conflict (organization_id) do update set plan = 'premium', status = 'active', current_period_end = now() + interval '30 days';
insert into stores(id, organization_id, name, slug, timezone) values
  (pg_temp.i('store'), pg_temp.i('org'), 'T', 'count-test-store', 'Asia/Bangkok'),
  (pg_temp.i('store2'), pg_temp.i('org'), 'T2', 'count-test-store2', 'Asia/Bangkok'),
  (pg_temp.i('storex'), pg_temp.i('orgx'), 'X', 'count-test-storex', 'Asia/Bangkok');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select pg_temp.i(u), pg_temp.i(o), pg_temp.i(s), r, now() from (values
  ('owner','org',null,'owner'), ('manager','org','store','manager'), ('manager2','org','store','manager'),
  ('staff','org','store','staff'), ('staff2','org','store','staff'), ('outsider','orgx',null,'owner')) v(u,o,s,r);
insert into kitchen_stations(id, organization_id, store_id, name, stock_side) values
  (pg_temp.i('st_bar'), pg_temp.i('org'), pg_temp.i('store'), 'บาร์', 'bar'),
  (pg_temp.i('st_kit'), pg_temp.i('org'), pg_temp.i('store'), 'ครัว', 'kitchen');
insert into categories(id, organization_id, store_id, name) values (pg_temp.i('cat'), pg_temp.i('org'), pg_temp.i('store'), 'c');
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id) values
  (pg_temp.i('latte'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'latte', 60, pg_temp.i('st_bar')),
  (pg_temp.i('curry'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'curry', 60, pg_temp.i('st_kit'));
insert into ingredients(id, organization_id, store_id, name, purchase_unit, usage_unit, usage_per_purchase, purchase_price)
select pg_temp.i(k), pg_temp.i('org'), pg_temp.i(s), k, 'แพ็ก', 'กรัม', 1000, 50
  from (values ('milk','store'),('egg','store'),('rice','store'),('salt','store'),('other','store2')) v(k,s);
insert into recipe_lines(organization_id, store_id, product_id, ingredient_id, quantity)
select pg_temp.i('org'), pg_temp.i('store'), pg_temp.i(p), pg_temp.i(g), 1
  from (values ('latte','milk'),('curry','milk'),('curry','egg'),('curry','rice')) v(p,g);

-- 1) รอบ: วัน / อาทิตย์เริ่มจันทร์ / เดือน ตามเวลาร้าน
select pg_temp.ok(ingredient_count_period('daily', 'Asia/Bangkok', '2027-01-02 18:30+00') = '2027-01-03', 'รายวันตัดตามเวลาไทย ไม่ใช่ UTC');
select pg_temp.ok(ingredient_count_period('weekly', 'Asia/Bangkok', '2027-01-03 10:00+07') = '2026-12-28', 'รายอาทิตย์เริ่มวันจันทร์ ข้ามปีได้');
select pg_temp.ok(ingredient_count_period('monthly', 'Asia/Bangkok', '2027-01-31 17:30+00') = '2027-02-01', 'รายเดือนตัดตามเวลาไทย');

-- 2) จัดหมวดก่อนเปิดคลัง
select pg_temp.as_user('staff');
select pg_temp.fails(format('select ingredient_count_configure(%L, %L)', pg_temp.i('store'), '[{}]'), 'count_forbidden', 'พนักงานจัดหมวดไม่ได้');
select pg_temp.ok((select jsonb_array_length(ingredient_count_sheet(pg_temp.i('store'))->'items')) = 0, 'คลังปิด พนักงานเห็นรายการว่าง');
select pg_temp.fails($q$select pg_temp.save('egg','kitchen',1)$q$, 'count_inventory_disabled', 'คลังปิด นับไม่ได้');
select pg_temp.as_user('manager');
select pg_temp.ok(ingredient_count_configure(pg_temp.i('store'), jsonb_build_array(
  jsonb_build_object('ingredientId', pg_temp.i('milk'), 'frequency', 'daily', 'minQty', 2000),
  jsonb_build_object('ingredientId', pg_temp.i('egg'), 'frequency', 'daily'),
  jsonb_build_object('ingredientId', pg_temp.i('rice'), 'frequency', 'weekly'))) = 3, 'ผู้จัดการจัดหมวดได้แม้คลังปิด');
select pg_temp.ok(ingredient_count_configure(pg_temp.i('store'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('milk'), 'minQty', 1500))) = 1, 'ส่งเฉพาะขั้นต่ำได้');
select pg_temp.ok((select count_frequency = 'daily' and reorder_point = 1500 from ingredients where id = pg_temp.i('milk')), 'แก้ขั้นต่ำอย่างเดียว หมวดเดิมอยู่');
select pg_temp.fails(format('select ingredient_count_configure(%L, %L)', pg_temp.i('store'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('other'), 'frequency', 'daily'))), 'count_ingredient_not_found', 'จัดหมวดของสาขาอื่นไม่ได้');
select pg_temp.fails(format('select ingredient_count_configure(%L, %L)', pg_temp.i('store'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('egg'), 'frequency', 'yearly'))), 'count_invalid', 'หมวดที่ไม่รู้จักถูกปฏิเสธ');
select pg_temp.ok((ingredient_count_badge(pg_temp.i('store'))->>'due')::int = 0, 'คลังปิด ไม่มีจุดแดง');
update stores set inventory_enabled = true where id in (pg_temp.i('store'), pg_temp.i('storex'));

-- 3) จุดแดงรายวันและหน้านับ
select pg_temp.as_user('staff');
select pg_temp.ok((ingredient_count_badge(pg_temp.i('store'))->>'due')::int = 2, 'จุดแดงนับเฉพาะรายวันที่ยังไม่นับ');
select pg_temp.ok(pg_temp.row('milk')->'dueSides' = '["bar","kitchen"]' and pg_temp.row('egg')->'dueSides' = '["kitchen"]' and pg_temp.row('rice')->'sides' = '["kitchen"]'
  and pg_temp.row('salt')->'sides' = '["all"]' and pg_temp.row('salt')->'dueSides' = '[]', 'นมนับสองฝั่ง ไข่ฝั่งเดียว ของที่ไม่มีสูตรนับรวม');
select pg_temp.ok((ingredient_count_sheet(pg_temp.i('store'))::text) !~* 'price|cost', 'พนักงานไม่เห็นราคาหรือต้นทุน');
select pg_temp.fails($q$select pg_temp.save('salt','all',1)$q$, 'count_not_scheduled', 'ยังไม่จัดหมวด นับไม่ได้');
select pg_temp.fails($q$select pg_temp.save('egg','bar',1)$q$, 'count_invalid_side', 'ผิดฝั่งนับไม่ได้');
select pg_temp.fails($q$select pg_temp.save('egg','kitchen',-1)$q$, 'count_invalid_qty', 'ยอดติดลบไม่ได้');

-- 4) นับสองฝั่ง: ครบทั้งคู่จึงรออนุมัติ และยอดคลังยังไม่เปลี่ยน
select pg_temp.ok(pg_temp.save('milk','bar',1000, pg_temp.i('r1')) = 'open', 'นมนับฝั่งบาร์แล้ว ยังรอครัว');
select pg_temp.ok(pg_temp.row('milk')->'dueSides' = '["kitchen"]' and (ingredient_count_badge(pg_temp.i('store'))->>'due')::int = 2, 'จุดแดงยังอยู่จนครบสองฝั่ง');
select pg_temp.as_user('staff2');
select pg_temp.ok(pg_temp.save('milk','kitchen',500.5) = 'pending', 'ครบสองฝั่ง รออนุมัติ');
select pg_temp.ok((ingredient_count_badge(pg_temp.i('store'))->>'due')::int = 1 and pg_temp.hand('milk') is null, 'จุดแดงลดลง ยอดคลังยังไม่เปลี่ยน');
select pg_temp.ok(ingredient_count_sheet(pg_temp.i('store'))->'pending' = '[]' and (ingredient_count_badge(pg_temp.i('store'))->>'pending')::int = 0, 'พนักงานไม่เห็นรายการรออนุมัติ');
select pg_temp.ok((pg_temp.row('milk')->>'level')::numeric = 1500.5 and pg_temp.row('milk')->>'low' is null, 'ระดับล่าสุดใช้ผลนับที่รออนุมัติ มากกว่าขั้นต่ำไม่เตือน');
select pg_temp.as_user('staff');
select pg_temp.ok(pg_temp.save('milk','bar',9999, pg_temp.i('r1')) = 'pending', 'ส่งคำขอเดิมซ้ำได้สถานะเดิม');
select pg_temp.ok((select counted_qty from ingredient_counts where id = pg_temp.cid('milk')) = 1500.5, 'ส่งคำขอเดิมซ้ำ ไม่เขียนทับ');
select pg_temp.fails($q$select pg_temp.decide('milk','approve',1500.5)$q$, 'count_forbidden', 'พนักงานอนุมัติไม่ได้');
select pg_temp.as_user('manager');
select pg_temp.fails($q$select pg_temp.decide('milk','approve',1)$q$, 'count_changed', 'ยอดเปลี่ยนหลังเปิดดู อนุมัติไม่ได้');
select pg_temp.ok(pg_temp.decide('milk','approve',1500.5) = 'approved' and pg_temp.hand('milk') = 1500.5, 'อนุมัติครั้งแรก = ยอดยกมา');
select pg_temp.ok(pg_temp.decide('milk','approve',1500.5) = 'approved', 'กดอนุมัติซ้ำได้สถานะเดิม');
select pg_temp.ok((select count(*) from ingredient_movements where ingredient_id = pg_temp.i('milk')) = 1, 'กดอนุมัติซ้ำ ไม่ปรับซ้ำ');
select pg_temp.ok((select movement_type = 'opening' and unit_cost = 0.05 and reference_type = 'ingredient_count' from ingredient_movements where ingredient_id = pg_temp.i('milk')), 'สมุดบันทึกชนิดและต้นทุนเริ่มต้นถูก');

-- 5) ใกล้หมดและหมด
select pg_temp.as_user('staff');
select pg_temp.save('milk','bar',1000);
select pg_temp.ok(pg_temp.row('milk')->'dueSides' = '["kitchen"]', 'นับใหม่หลังอนุมัติ = เริ่มทุกฝั่งใหม่');
select pg_temp.save('milk','kitchen',500);
select pg_temp.ok(pg_temp.row('milk')->>'low' = 'low' and (ingredient_count_badge(pg_temp.i('store'))->>'low')::int = 1, 'เท่ากับขั้นต่ำ = ใกล้หมด เตือนพนักงานทันทีที่นับ');
select pg_temp.ok(pg_temp.save('egg','kitchen',0) = 'pending' and pg_temp.row('egg')->>'low' = 'out', 'นับได้ศูนย์ = หมด แม้ไม่ได้ตั้งขั้นต่ำ');
select pg_temp.ok(ingredient_count_badge(pg_temp.i('store'))->'lowNames' = '["egg","milk"]', 'แถบเตือนบอกชื่อ ของหมดขึ้นก่อน');

-- 6) ของเข้าระหว่างรออนุมัติ: บันทึกเป็นส่วนต่าง ไม่ทับ
insert into ingredient_movements(organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, created_at)
values (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('milk'), 'receive', 2000, 1500.5, 3500.5, clock_timestamp());
update ingredient_stock set on_hand = 3500.5 where ingredient_id = pg_temp.i('milk');
select pg_temp.as_user('manager');
select pg_temp.ok(pg_temp.decide('milk','approve',1500) = 'approved' and pg_temp.hand('milk') = 3500, 'รับของ 2000 หลังนับ ยอดเป็น 1500 + 2000');

-- 7) ตรงกับระบบ = จบเอง · ตีกลับ = ต้องนับใหม่
select pg_temp.as_user('staff');
select pg_temp.save('milk','bar',3000);
select pg_temp.ok(pg_temp.save('milk','kitchen',500) = 'matched', 'ตรงกับระบบ ไม่ต้องอนุมัติ');
select pg_temp.as_user('manager');
select pg_temp.ok(pg_temp.decide('egg','reject',0) = 'rejected' and pg_temp.hand('egg') is null, 'ตีกลับได้ ยอดคลังไม่เปลี่ยน');
select pg_temp.ok(not exists (select 1 from ingredient_movements where ingredient_id = pg_temp.i('egg')), 'ตีกลับ ไม่มีรายการเข้าออก');
select pg_temp.ok(pg_temp.row('egg')->'dueSides' = '["kitchen"]', 'ตีกลับแล้วขึ้นให้นับใหม่');

-- 8) ห้ามอนุมัติของตัวเอง ยกเว้นเจ้าของ
select pg_temp.save('egg','kitchen',12);
select pg_temp.fails($q$select pg_temp.decide('egg','approve',12)$q$, 'count_self_approval', 'ผู้จัดการอนุมัติของตัวเองไม่ได้');
select pg_temp.ok((ingredient_count_sheet(pg_temp.i('store'))->'pending'->0->>'isOwn')::boolean, 'หน้าจอรู้ว่าเป็นผลนับของตัวเอง');
select pg_temp.as_user('manager2');
select pg_temp.ok(pg_temp.decide('egg','approve',12) = 'approved' and pg_temp.hand('egg') = 12, 'ผู้จัดการอีกคนอนุมัติได้');
select pg_temp.as_user('owner');
select pg_temp.save('egg','kitchen',10);
select pg_temp.ok(pg_temp.decide('egg','approve',10) = 'approved' and pg_temp.hand('egg') = 10, 'เจ้าของอนุมัติของตัวเองได้');
select pg_temp.ok((select count(*) from ingredient_movements where ingredient_id = pg_temp.i('egg') and movement_type = 'count_adjust') = 1, 'ครั้งต่อไปเป็นปรับจากการนับ');

-- 9) ผลนับเก่าที่มียอดใหม่กว่าแล้ว
update ingredient_counts set period_start = period_start - 1 where ingredient_id = pg_temp.i('egg');
select pg_temp.save('egg','kitchen',8);
update ingredient_counts set period_start = period_start - 2 where id = pg_temp.cid('egg');
select pg_temp.save('egg','kitchen',7);
select pg_temp.ok((select count(*) filter (where status = 'superseded') = 1 and count(*) filter (where status = 'pending') = 1 from ingredient_counts where ingredient_id = pg_temp.i('egg')), 'นับใหม่แล้ว ผลเก่าที่ค้างถูกแทน');
select inventory_set_balance(pg_temp.i('egg'), 'manual_adjust', 20, 'ปรับบนเว็บ');
update ingredient_counts set last_counted_at = now() - interval '1 minute' where ingredient_id = pg_temp.i('egg') and status = 'pending';
select pg_temp.ok((select ingredient_count_decide(pg_temp.i('store'), id, 'approve', 7, null)->>'status' from ingredient_counts
  where ingredient_id = pg_temp.i('egg') and status = 'pending') = 'superseded' and pg_temp.hand('egg') = 20, 'มีคนปรับบนเว็บหลังนับ ผลนับไม่ทับ');

-- 10) ข้ามร้าน/องค์กร และเขียนตารางตรงไม่ได้
select pg_temp.as_user('outsider');
select pg_temp.fails($q$select ingredient_count_sheet(pg_temp.i('store'))$q$, 'count_forbidden', 'คนนอกองค์กรอ่านไม่ได้');
select pg_temp.fails($q$select ingredient_count_badge(pg_temp.i('store'))$q$, 'count_forbidden', 'คนนอกองค์กรอ่านจุดแดงไม่ได้');
select pg_temp.fails($q$select pg_temp.save('egg','kitchen',1,gen_random_uuid(),'storex')$q$, 'count_ingredient_not_found', 'ใช้วัตถุดิบของร้านอื่นกับร้านตัวเองไม่ได้');
select pg_temp.fails(format('select ingredient_count_decide(%L, %L, %L, 7, null)', pg_temp.i('storex'), pg_temp.cid('egg'), 'approve'), 'count_not_found', 'อนุมัติผลนับของร้านอื่นไม่ได้');
select pg_temp.as_user('staff');
select pg_temp.fails($q$select ingredient_count_sheet(pg_temp.i('store2'))$q$, 'count_forbidden', 'พนักงานอ่านสาขาอื่นไม่ได้');
set local role authenticated;
select pg_temp.ok((select count(*) from ingredient_counts) = 0 and (select count(*) from ingredient_count_entries) = 0, 'พนักงานอ่านตารางตรงไม่เห็น');
select pg_temp.fails('update ingredient_counts set status = ''approved''', 'permission denied', 'แก้ตารางตรงไม่ได้');
select pg_temp.fails($q$select * from ingredient_count_rows(pg_temp.i('store'))$q$, 'permission denied', 'เรียกฟังก์ชันภายในไม่ได้');
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.fails($q$select ingredient_count_sheet(pg_temp.i('store'))$q$, 'count_not_authenticated', 'ไม่ล็อกอินอ่านไม่ได้');

-- 11) รายอาทิตย์/รายเดือนที่ใกล้หมดหรือหมดเร็ว ขึ้นรายวันเอง หมวดที่ตั้งไว้ไม่เปลี่ยน
create function pg_temp.conf(p_ing text, p_patch jsonb) returns integer language sql as $$
  select ingredient_count_configure(pg_temp.i('store'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i(p_ing)) || p_patch)) $$;
create function pg_temp.due() returns integer language sql as $$ select (ingredient_count_badge(pg_temp.i('store'))->>'due')::int $$;
-- เลื่อนผลนับล่าสุดย้อนหลัง p_days วัน (รวมวันเริ่มรอบ ให้เหมือนนับวันนั้นจริง)
create function pg_temp.ago(p_ing text, p_days numeric) returns void language sql as $$
  update ingredient_counts set last_counted_at = last_counted_at - p_days * interval '1 day',
         period_start = ingredient_count_period(frequency, 'Asia/Bangkok', last_counted_at - p_days * interval '1 day')
   where id = pg_temp.cid(p_ing) $$;
create function pg_temp.receive(p_ing text, p_qty numeric) returns void language sql as $$
  insert into ingredient_movements(organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, created_at)
  select pg_temp.i('org'), pg_temp.i('store'), pg_temp.i(p_ing), 'receive', p_qty, on_hand, on_hand + p_qty, clock_timestamp() from ingredient_stock where ingredient_id = pg_temp.i(p_ing);
  update ingredient_stock set on_hand = on_hand + p_qty where ingredient_id = pg_temp.i(p_ing) $$;
create function pg_temp.is(p_ing text, p_round text, p_moved text, p_due boolean) returns boolean language sql as $$
  select (r->>'round') is not distinct from p_round and (r->>'moved') is not distinct from p_moved and (jsonb_array_length(r->'dueSides') > 0) = p_due from pg_temp.row(p_ing) r $$;
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id) values
  (pg_temp.i('pie'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'pie', 60, pg_temp.i('st_kit')),
  (pg_temp.i('tea'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'tea', 60, pg_temp.i('st_bar'));
insert into ingredients(id, organization_id, store_id, name, purchase_unit, usage_unit, usage_per_purchase, purchase_price)
select pg_temp.i(k), pg_temp.i('org'), pg_temp.i('store'), k, 'แพ็ก', 'กรัม', 1000, 50 from unnest(array['flour','leaf','bag','box','ice']) k;
insert into recipe_lines(organization_id, store_id, product_id, ingredient_id, quantity)
select pg_temp.i('org'), pg_temp.i('store'), pg_temp.i(p), pg_temp.i(g), 10 from (values ('pie','flour'),('tea','leaf'),('tea','ice'),('pie','ice')) v(p,g);
select pg_temp.as_user('owner');
select ingredient_count_configure(pg_temp.i('store'), (select jsonb_agg(jsonb_build_object('ingredientId', pg_temp.i(k), 'frequency', f))
  from (values ('flour','weekly'),('leaf','weekly'),('bag','monthly'),('box','monthly'),('ice','weekly')) v(k,f)));
select pg_temp.conf('flour', '{"minQty": 100}');
select pg_temp.ok(pg_temp.is('flour','weekly',null,true) and pg_temp.is('bag','monthly',null,true) and (pg_temp.row('flour')->>'autoDaily')::boolean, 'ยังไม่เคยนับ อยู่หมวดที่ตั้งไว้ และเปิดขึ้นเองเป็นค่าเริ่มต้น');
create temp table base_due as select pg_temp.due() as n;
grant select on base_due to authenticated;

select pg_temp.save('flour','kitchen',500);
select pg_temp.decide('flour','approve',500);
select pg_temp.ok(pg_temp.is('flour','weekly',null,false), 'ของพอ นับแล้วจบรอบอาทิตย์');
select pg_temp.save('flour','kitchen',80, pg_temp.i('r3'));
select pg_temp.ok(pg_temp.is('flour','daily','low',false) and pg_temp.due() = (select n from base_due), 'นับเจอว่าใกล้หมด ขึ้นรายวัน แต่วันนี้นับแล้วไม่ให้นับซ้ำ');
select pg_temp.save('flour','kitchen',9999, pg_temp.i('r3'));
select pg_temp.ok((select count(*) = 1 and min(counted_qty) = 80 from ingredient_counts where ingredient_id = pg_temp.i('flour')), 'ส่งคำขอเดิมซ้ำหลังของย้ายรอบ ไม่เกิดผลนับใหม่');
select pg_temp.decide('flour','approve',80);
select pg_temp.ago('flour', 1);
select pg_temp.ok(pg_temp.is('flour','daily','low',true) and pg_temp.due() = (select n + 1 from base_due), 'วันถัดไปยังใกล้หมด ขึ้นให้นับรายวันและจุดแดงนับรวม');
select pg_temp.as_user('staff');
select pg_temp.ok(pg_temp.due() = (select n + 1 from base_due) and pg_temp.save('flour','kitchen',90) = 'pending', 'พนักงานเห็นและนับได้');
select pg_temp.ok((select frequency = 'daily' from ingredient_counts where id = pg_temp.cid('flour')) and (select count_frequency = 'weekly' from ingredients where id = pg_temp.i('flour')), 'เก็บเป็นผลนับรายวัน หมวดที่คนตั้งยังเป็นรายอาทิตย์');
select pg_temp.receive('flour', 1000);
select pg_temp.ok(pg_temp.is('flour','weekly',null,false) and (pg_temp.row('flour')->>'level')::numeric = 1090, 'รับของเข้าจนพอ กลับรายอาทิตย์เอง แม้ผลนับยังรออนุมัติ และไม่ต้องนับซ้ำในอาทิตย์นี้');
select pg_temp.as_user('owner');
select pg_temp.decide('flour','approve',90);
select pg_temp.ok(pg_temp.hand('flour') = 1090 and pg_temp.is('flour','weekly',null,false), 'อนุมัติแล้วยอดเท่ากับที่แสดงก่อนอนุมัติ');

-- หมด ขึ้นได้แม้ไม่ตั้งขั้นต่ำ · ปิดรายตัวแล้วอยู่หมวดเดิม แต่คำเตือนใกล้หมดยังอยู่
select pg_temp.save('bag','all',0);
select pg_temp.ok(pg_temp.is('bag','daily','out',false), 'หมด ขึ้นรายวันแม้ไม่ได้ตั้งขั้นต่ำ');
select pg_temp.conf('bag', '{"autoDaily": false}');
select pg_temp.ok(pg_temp.is('bag','monthly',null,false) and pg_temp.row('bag')->>'low' = 'out' and not (pg_temp.row('bag')->>'autoDaily')::boolean, 'ปิดขึ้นเองรายตัว อยู่รายเดือน แต่ยังเตือนว่าหมด');
select pg_temp.conf('bag', '{"minQty": 5}');
select pg_temp.ok((select not count_auto_daily and count_frequency = 'monthly' from ingredients where id = pg_temp.i('bag')), 'แก้ขั้นต่ำ ไม่ไปเปิดสวิตช์หรือเปลี่ยนหมวด');
select pg_temp.fails($q$select pg_temp.conf('bag', '{"autoDaily": "yes"}')$q$, 'count_invalid', 'ค่าสวิตช์ที่ไม่ใช่จริง/เท็จถูกปฏิเสธ');
select pg_temp.fails($q$select pg_temp.conf('bag', '{"autoDaily": null}')$q$, 'count_invalid', 'ค่าสวิตช์ว่างถูกปฏิเสธ');

-- หมดเร็วจากยอดขาย: ชา 70 แก้วใน 7 วัน x 10 กรัม = วันละ 100 · บิลยกเลิกและรายการที่ลบไม่นับ
with o as (insert into orders(id, organization_id, store_id, order_number, status, paid_at)
  select gen_random_uuid(), pg_temp.i('org'), pg_temp.i('store'), gen_random_uuid()::text, s, now() from unnest(array['paid','voided']) s returning id, status)
insert into order_items(order_id, product_id, product_name, modifiers, quantity, unit_price, total_price, unit_quantity, voided)
select o.id, pg_temp.i('tea'), 'tea', '[]', 70, 10, 700, 1, v from o cross join (values (false), (true)) x(v) where o.status = 'paid' or not v;
select pg_temp.save('leaf','bar',1000);
select pg_temp.ok(pg_temp.is('leaf','weekly',null,false) and (pg_temp.row('leaf')->>'daysLeft')::numeric = 10, 'ใช้วันละ 100 เหลือ 1000 = 10 วัน ไม่ต้องขึ้น');
select pg_temp.decide('leaf','approve',1000);
select pg_temp.ago('leaf', 8);
select pg_temp.ok(pg_temp.is('leaf','daily','fast',true) and (pg_temp.row('leaf')->>'daysLeft')::numeric = 2 and pg_temp.row('leaf')->>'low' is null, 'นับไว้ 8 วันก่อน เหลือใช้อีก 2 วัน ขึ้นรายวันเพราะหมดเร็ว แม้ไม่ได้ตั้งขั้นต่ำ');
select pg_temp.receive('leaf', 500);
select pg_temp.ok((pg_temp.row('leaf')->>'daysLeft')::numeric = 7 and pg_temp.row('leaf')->>'moved' is null, 'รับของเข้า กลับหมวดเดิม');

-- หมดเร็วจากผลนับสองครั้ง: ของที่ไม่มีสูตร
select pg_temp.save('box','all',1000);
select pg_temp.decide('box','approve',1000);
select pg_temp.ago('box', 0.5);
update ingredient_counts set frequency = 'daily', period_start = period_start - 400 where id = pg_temp.cid('box');
select pg_temp.save('box','all',500);
select pg_temp.ok(pg_temp.row('box')->>'daysLeft' is null, 'นับห่างกันครึ่งวัน ยังไม่ใช้คิดอัตรา');
update ingredient_counts set last_counted_at = last_counted_at - interval '3.5 days' where ingredient_id = pg_temp.i('box') and counted_qty = 1000;
select pg_temp.ok(pg_temp.is('box','monthly',null,false) and (pg_temp.row('box')->>'daysLeft')::numeric = 4, 'หายไป 500 ใน 4 วัน เหลือ 500 = 4 วัน ยังไม่ขึ้น');
select pg_temp.save('box','all',300);
select pg_temp.ok(pg_temp.is('box','daily','fast',false), 'หายไป 700 ใน 4 วัน เหลือไม่ถึง 3 วัน ขึ้นรายวัน');

-- 12) เปลี่ยนหมวดกลางรอบ: รอบที่ค้างจบในรอบเดิม ประวัติอยู่ครบ ไม่ต้องนับซ้ำ
select pg_temp.save('ice','bar',50000);
select pg_temp.conf('ice', '{"frequency": "monthly"}');
select pg_temp.ok(pg_temp.is('ice','weekly','started',true) and pg_temp.row('ice')->>'frequency' = 'monthly' and pg_temp.row('ice')->'dueSides' = '["kitchen"]', 'นับไปฝั่งเดียวแล้วเปลี่ยนหมวด ยังนับต่อในรอบเดิม');
select pg_temp.ok(pg_temp.save('ice','kitchen',30000) = 'pending' and pg_temp.is('ice','monthly',null,false), 'นับครบแล้วจึงย้ายไปหมวดใหม่ และถือว่านับแล้วในเดือนนี้');
select pg_temp.ok((select count(*) = 1 and min(counted_qty) = 80000 from ingredient_counts where ingredient_id = pg_temp.i('ice')), 'ยอดสองฝั่งรวมเป็นผลนับเดียว');
select pg_temp.conf('ice', '{"frequency": "daily"}');
select pg_temp.ok(pg_temp.is('ice','daily',null,false) and pg_temp.decide('ice','approve',80000) = 'approved', 'สลับเป็นรายวัน วันนี้นับแล้วไม่ต้องนับซ้ำ ผลที่ค้างยังอนุมัติได้');
select pg_temp.conf('ice', '{"frequency": null}');
select pg_temp.ok(pg_temp.is('ice',null,null,false) and (select count(*) from ingredient_counts where ingredient_id = pg_temp.i('ice')) = 1, 'เอาออกจากรอบนับ ประวัติยังอยู่');
select pg_temp.conf('ice', '{"frequency": "weekly"}');
select pg_temp.decide('box','reject',300);
select pg_temp.ok(pg_temp.row('box')->'dueSides' = '["all"]', 'ตีกลับของที่ขึ้นรายวันเอง ต้องนับใหม่');
select pg_temp.as_user('staff');
select pg_temp.fails($q$select pg_temp.conf('ice', '{"autoDaily": false}')$q$, 'count_forbidden', 'พนักงานปิดสวิตช์ไม่ได้');
set local role authenticated;
select pg_temp.fails($q$select * from ingredient_count_use(pg_temp.i('store'))$q$, 'permission denied', 'เรียกตัวคำนวณอัตราใช้ตรงไม่ได้');
reset role;

-- 13) แพ็กเกจไม่มีระบบสต็อก
update subscriptions set plan = 'free' where organization_id = pg_temp.i('org');
select pg_temp.as_user('owner');
select pg_temp.fails($q$select ingredient_count_sheet(pg_temp.i('store'))$q$, 'count_plan_locked', 'แพ็กเกจไม่มีระบบสต็อก');

select pass('ingredient counts');
select * from finish();
rollback;
