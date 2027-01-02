-- ทดสอบเตือนวัตถุดิบใกล้หมด สรุปเช้า และของที่สั่งแล้วรอ (migration 20270109120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ไม่ส่งแจ้งเตือนถึงใคร · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

create temp table t(k text primary key, id uuid not null default gen_random_uuid()) on commit drop;
insert into t(k) select unnest(array['org','orgx','store','store2','storex','cat','st_bar','drink','sup','cup','milk','bean','lid','cocoa','ice','other',
  'owner','admin','manager','staff','outsider','q1','q2','q3','q4','q5','q6','q7','bill']);
grant select on t to authenticated;
create function pg_temp.i(p text) returns uuid language sql as $$ select id from t where k = p $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; raise notice 'ok: %', p_msg; end $$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(p), 'role', 'authenticated')::text, true) $$;
create function pg_temp.fails(p_sql text, p_error text, p_msg text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like '%' || p_error || '%' then raise notice 'ok: %', p_msg; return; end if;
    raise exception 'FAIL: % (ได้ %)', p_msg, sqlerrm;
  end;
  raise exception 'FAIL: % (ไม่ล้มเหลว)', p_msg;
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Bangkok')::date $$;
create function pg_temp.save(p_ing text, p_qty numeric) returns text language sql as $$
  select ingredient_count_save(pg_temp.i('store'), pg_temp.i(p_ing), (ingredient_count_sides(pg_temp.i(p_ing)))[1], p_qty, null, gen_random_uuid())->>'status' $$;
create function pg_temp.row(p_ing text) returns jsonb language sql as $$
  select to_jsonb(r) from ingredient_restock_rows(pg_temp.i('store')) r where r.ingredient_id = pg_temp.i(p_ing) $$;
-- เรียกแบบเดียวกับที่เว็บเรียก: 2 นาทีข้างหน้า = ยอดนิ่งแล้ว
create function pg_temp.take(p_after interval default '2 minutes') returns jsonb language sql as $$ select ingredient_notice_take(clock_timestamp() + p_after) $$;
create function pg_temp.names(p jsonb) returns text language sql as $$
  select string_agg(i->>'name', ',' order by i->>'name') from jsonb_array_elements(p->'notices') n, jsonb_array_elements(n->'payload'->'items') i $$;
-- นับใหม่แล้วให้ตรวจเตือนเดี๋ยวนี้ (ย้อนเวลาตรวจครั้งก่อนเพราะทั้งไฟล์อยู่ในธุรกรรมเดียว)
create function pg_temp.scan() returns jsonb language sql as $$
  update ingredient_alert_settings set last_scan_at = now() - interval '1 hour', updated_at = now() - interval '2 hours' where store_id = pg_temp.i('store');
  update ingredient_alert_state set low_at = low_at - interval '1 hour', out_at = out_at - interval '1 hour';
  update ingredient_notices set status = 'sent' where status = 'pending';
  select pg_temp.take() $$;
create function pg_temp.receive(p_ing text, p_qty numeric) returns void language sql as $$
  insert into ingredient_movements(organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, created_at)
  select organization_id, store_id, ingredient_id, 'receive', p_qty, on_hand, on_hand + p_qty, clock_timestamp() from ingredient_stock where ingredient_id = pg_temp.i(p_ing);
  update ingredient_stock set on_hand = on_hand + p_qty where ingredient_id = pg_temp.i(p_ing) $$;
create function pg_temp.approve(p_ing text) returns void language sql as $$
  select ingredient_count_decide(pg_temp.i('store'), c.id, 'approve', c.counted_qty, null) from ingredient_counts c
   where c.ingredient_id = pg_temp.i(p_ing) and c.status = 'pending' $$;

insert into auth.users(id, email) select id, 'low-' || k || '@example.test' from t where k in ('owner','admin','manager','staff','outsider');
insert into organizations(id, name, slug, owner_id) values
  (pg_temp.i('org'), 'T', 'low-test-org', pg_temp.i('owner')), (pg_temp.i('orgx'), 'X', 'low-test-orgx', pg_temp.i('outsider'));
insert into subscriptions(organization_id, plan, status, current_period_end)
select pg_temp.i(o), 'premium', 'active', now() + interval '30 days' from unnest(array['org','orgx']) o
on conflict (organization_id) do update set plan = 'premium', status = 'active', current_period_end = now() + interval '30 days';
insert into stores(id, organization_id, name, slug, timezone) values
  (pg_temp.i('store'), pg_temp.i('org'), 'T', 'low-test-store', 'Asia/Bangkok'),
  (pg_temp.i('store2'), pg_temp.i('org'), 'T2', 'low-test-store2', 'Asia/Bangkok'),
  (pg_temp.i('storex'), pg_temp.i('orgx'), 'X', 'low-test-storex', 'Asia/Bangkok');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select pg_temp.i(u), pg_temp.i(o), pg_temp.i(s), r, now() from (values
  ('owner','org',null,'owner'), ('admin','org',null,'admin'), ('manager','org','store','manager'), ('staff','org','store','staff'), ('outsider','orgx',null,'owner')) v(u,o,s,r);
insert into kitchen_stations(id, organization_id, store_id, name, stock_side) values (pg_temp.i('st_bar'), pg_temp.i('org'), pg_temp.i('store'), 'บาร์', 'bar');
insert into categories(id, organization_id, store_id, name) values (pg_temp.i('cat'), pg_temp.i('org'), pg_temp.i('store'), 'c');
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id) values
  (pg_temp.i('drink'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'drink', 60, pg_temp.i('st_bar'));
insert into suppliers(id, organization_id, store_id, name, lead_days) values (pg_temp.i('sup'), pg_temp.i('org'), pg_temp.i('store'), 'ร้านส่ง', 3);
insert into ingredients(id, organization_id, store_id, name, purchase_unit, usage_unit, usage_per_purchase, purchase_price)
select pg_temp.i(k), pg_temp.i('org'), pg_temp.i(s), k, pu, uu, n, 50
  from (values ('cup','store','แถว','ใบ',50),('milk','store','ลิตร','มล.',1000),('bean','store','ถุง','กรัม',500),('lid','store','แถว','ใบ',50),
               ('cocoa','store','ถุง','กรัม',500),('ice','store','ถุง','กรัม',1000),('other','store2','แพ็ก','ชิ้น',10)) v(k,s,pu,uu,n);
insert into recipe_lines(organization_id, store_id, product_id, ingredient_id, quantity) values
  (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('drink'), pg_temp.i('cup'), 1);
-- ขายวันละ 36 แก้ว 10 วัน (+ บิลยกเลิกที่ต้องไม่ถูกนับ)
with o as (insert into orders(organization_id, store_id, order_number, status, paid_at, created_at)
  select pg_temp.i('org'), pg_temp.i('store'), gen_random_uuid()::text, s, now(), now() - d * interval '1 day' from generate_series(1, 10) d, unnest(array['paid','voided']) s returning id)
insert into order_items(order_id, product_id, product_name, modifiers, quantity, unit_price, total_price, unit_quantity)
select id, pg_temp.i('drink'), 'drink', '[]', 36, 10, 360, 1 from o;

-- 1) สิทธิ์และค่าเริ่มต้น
select pg_temp.ok(not exists (select 1 from ingredient_alert_settings where enabled), 'ไม่มีร้านไหนถูกเปิดการเตือนเอง');
select pg_temp.as_user('staff');
select pg_temp.fails($q$select ingredient_restock_sheet(pg_temp.i('store'))$q$, 'count_forbidden', 'พนักงานเปิดหน้าต้องสั่งไม่ได้');
select pg_temp.as_user('manager');
select pg_temp.fails($q$select ingredient_alert_configure(pg_temp.i('store'), true, '08:00', 'supplier')$q$, 'count_forbidden', 'ผู้จัดการเปิดการเตือนไม่ได้');
select pg_temp.as_user('owner');
select pg_temp.fails($q$select ingredient_alert_configure(pg_temp.i('store'), true, '08:00', 'supplier')$q$, 'count_inventory_disabled', 'คลังปิด เปิดการเตือนไม่ได้');
select pg_temp.fails($q$select ingredient_order_create(pg_temp.i('store'), pg_temp.i('cup'), 10, null, null, null, pg_temp.i('q1'))$q$, 'count_inventory_disabled', 'คลังปิด กดสั่งแล้วไม่ได้');
update stores set inventory_enabled = true where id in (pg_temp.i('store'), pg_temp.i('storex'));
select ingredient_count_configure(pg_temp.i('store'), (select jsonb_agg(jsonb_build_object('ingredientId', pg_temp.i(k), 'frequency', f, 'minQty', q))
  from (values ('cup','daily',108),('milk','daily',6000),('bean','daily',900),('lid','weekly',100),('cocoa','monthly',500)) v(k,f,q)));
select pg_temp.ok((ingredient_restock_sheet(pg_temp.i('store'))->'settings') = '{"enabled": false, "summaryTime": "08:00", "defaultSource": "supplier"}', 'ค่าเริ่มต้น: ปิด สรุป 08:00 สั่งร้านส่ง');
select pg_temp.as_user('staff'); select pg_temp.save('cup', 10);
select pg_temp.ok(pg_temp.take()->'notices' = '[]' and not ingredient_notice_waiting(now() + interval '1 hour'), 'ยังไม่เปิดการเตือน นับของใกล้หมดก็ไม่มีอะไรถูกส่ง');
select pg_temp.as_user('admin');
select ingredient_alert_configure(pg_temp.i('store'), true, null, 'supplier');
select pg_temp.as_user('outsider');
select pg_temp.fails($q$select ingredient_restock_sheet(pg_temp.i('store'))$q$, 'count_forbidden', 'ร้านอื่นอ่านไม่ได้');
set local role authenticated;
select pg_temp.fails('select 1 from ingredient_orders', 'permission denied', 'อ่านตารางตรงไม่ได้');
select pg_temp.fails('select 1 from ingredient_notices', 'permission denied', 'อ่านกล่องขาออกไม่ได้');
select pg_temp.fails('select ingredient_notice_take()', 'permission denied', 'ผู้ใช้ทั่วไปสั่งส่งไม่ได้');
reset role;

-- 2) คำนวณ: วันรอ ขั้นต่ำแนะนำ ล็อต
select pg_temp.as_user('manager');
select pg_temp.ok((pg_temp.row('cup')->>'daily_use')::numeric = 36, 'ใช้วันละ 36 ไม่นับบิลยกเลิก');
select pg_temp.ok((pg_temp.row('cup')->>'suggested_min')::numeric = 108, 'รอ 1 วัน + สำรอง 2 วัน = 108 ใบ');
update ingredients set default_supplier_id = pg_temp.i('sup') where id = pg_temp.i('cup');
select pg_temp.ok((pg_temp.row('cup')->>'suggested_min')::numeric = 180, 'ไม่ตั้งวันรอ ใช้วันรอของผู้ขาย 3 วัน');
update ingredients set lead_days = 7 where id = pg_temp.i('cup');
select pg_temp.ok((pg_temp.row('cup')->>'suggested_min')::numeric = 324, 'วันรอของวัตถุดิบชนะ: 7 วัน = 324 ใบ');
update ingredients set buy_source = 'nearby' where id = pg_temp.i('cup');
select pg_temp.ok((pg_temp.row('cup')->>'lead_days')::int = 0 and pg_temp.row('cup')->>'supplier_name' is null, 'ซื้อใกล้ร้านรอ 0 วัน');
update ingredients set buy_source = null, lead_days = 25, order_lot_qty = 1000, reorder_point = 972 where id = pg_temp.i('cup');
select pg_temp.as_user('staff'); select pg_temp.save('cup', 972);
select pg_temp.ok((pg_temp.row('cup')->>'buy_qty')::numeric = 1000, 'รอ 25 วัน สั่ง 1 ล็อต');
update ingredients set lead_days = 26, reorder_point = 1008 where id = pg_temp.i('cup'); select pg_temp.save('cup', 1008);
select pg_temp.ok((pg_temp.row('cup')->>'buy_qty')::numeric = 2000, 'รอเกิน 25 วัน ล็อตเดียวไม่พอ แนะนำ 2 ล็อต');
select pg_temp.ok(pg_temp.row('ice')->>'action' is null and pg_temp.row('cocoa')->>'action' = 'count', 'ไม่ตั้งขั้นต่ำไม่ยุ่ง ตั้งแล้วไม่เคยนับบอกให้นับก่อน');

-- 3) เตือนจากยอดนับ
update ingredients set lead_days = 14, reorder_point = 576 where id = pg_temp.i('cup');
select pg_temp.save('cup', 2000), pg_temp.save('milk', 9000), pg_temp.save('bean', 950), pg_temp.save('lid', 300);
select pg_temp.ok(pg_temp.scan()->'notices' = '[]', 'ทุกอย่างเกินขั้นต่ำ ไม่เตือน');
select pg_temp.save('milk', 6000), pg_temp.save('bean', 0);
update ingredient_alert_settings set last_scan_at = now() - interval '1 second', updated_at = now() - interval '1 day' where store_id = pg_temp.i('store');
select pg_temp.ok(ingredient_notice_take(clock_timestamp() + interval '20 seconds')->'notices' = '[]', 'ยังนับอยู่ รอให้นิ่งก่อน');
create temp table n1 on commit drop as select pg_temp.take() as j;
select pg_temp.ok(jsonb_array_length((select j->'notices' from n1)) = 1 and pg_temp.names((select j from n1)) = 'bean,milk', 'นับติดกันหลายอย่าง รวมเป็นข้อความเดียว ก่อนผู้จัดการอนุมัติ');
select pg_temp.ok((select j->'notices'->0->'payload'->'items'->0->>'low' from n1) = 'out', 'ของที่หมดขึ้นก่อน');
select pg_temp.ok((select j from n1)::text !~* 'price|cost', 'ข้อความไม่มีราคาหรือต้นทุน');
select pg_temp.ok(pg_temp.take()->'notices' = '[]', 'เรียกซ้ำทันทีไม่ได้งานเดิม (จองอยู่)');
select pg_temp.save('milk', 5000);
select pg_temp.ok(pg_temp.scan()->'notices' = '[]', 'นับใหม่แล้วยังต่ำ ไม่เตือนซ้ำ');
select pg_temp.save('milk', 0);
select pg_temp.ok(pg_temp.names(pg_temp.scan()) = 'milk', 'จากใกล้หมดเป็นหมด เตือนอีกหนึ่งครั้ง');
select pg_temp.ok(pg_temp.scan()->'notices' = '[]', 'หมดแล้วไม่เตือนซ้ำ');
select pg_temp.as_user('owner'); select pg_temp.approve('milk');
select pg_temp.ok(pg_temp.scan()->'notices' = '[]', 'อนุมัติผลนับเดิม ไม่เตือนซ้ำ');
select pg_temp.receive('milk', 1000);
select pg_temp.ok(pg_temp.scan()->'notices' = '[]', 'รับของแล้วยังต่ำกว่าขั้นต่ำ ไม่เตือนใกล้หมดซ้ำ');
select pg_temp.as_user('staff'); select pg_temp.save('milk', 0);
select pg_temp.ok(pg_temp.names(pg_temp.scan()) = 'milk', 'รับของแล้วหมดอีก เตือนหมดได้อีกครั้ง');
select pg_temp.save('milk', 9000); select pg_temp.scan(); select pg_temp.save('milk', 6000);
select pg_temp.ok(pg_temp.names(pg_temp.scan()) = 'milk', 'เติมจนเกินขั้นต่ำแล้วลดลงอีก เตือนรอบใหม่');
select pg_temp.as_user('manager');
update ingredients set updated_at = now() - interval '1 day' where store_id = pg_temp.i('store');
update ingredient_alert_settings set last_scan_at = clock_timestamp(), updated_at = now() - interval '1 day' where store_id = pg_temp.i('store');
select pg_temp.ok(not exists (select 1 from ingredient_alert_due(now() + interval '10 minutes')), 'ไม่มีอะไรเปลี่ยน ไม่ต้องตรวจ');
update ingredient_alert_settings set last_scan_at = now() - interval '1 second' where store_id = pg_temp.i('store');
update ingredient_counts set last_counted_at = now() - interval '1 hour' where store_id = pg_temp.i('store');
update ingredients set updated_at = now() - interval '1 day' where store_id = pg_temp.i('store');
select ingredient_count_configure(pg_temp.i('store'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('lid'), 'minQty', 400)));
select pg_temp.ok((select updated_at from ingredients where id = pg_temp.i('lid')) = now(), 'แก้ขั้นต่ำจากแอปแล้วถูกตรวจใหม่');
select pg_temp.ok(pg_temp.names(pg_temp.scan()) = 'lid', 'ยกขั้นต่ำสูงกว่ายอดที่มี เตือนทันที');

-- 4) ส่งไม่สำเร็จ
select ingredient_notice_finish((select id from ingredient_notices where status = 'pending' order by created_at desc, id limit 1), false);
select pg_temp.ok((pg_temp.take('10 minutes')->'notices'->0->>'attempt')::int = 2, 'ส่งไม่สำเร็จลองใหม่');
update ingredient_notices set attempts = 5 where status = 'pending';
select pg_temp.take('20 minutes');
select pg_temp.ok(exists (select 1 from ingredient_notices where status = 'failed') and not exists (select 1 from ingredient_notices where status = 'pending'), 'ครบ 5 ครั้งหยุดส่ง');

-- 5) สั่งแล้ว · รับแล้ว
select pg_temp.as_user('staff');
select pg_temp.fails($q$select ingredient_order_create(pg_temp.i('store'), pg_temp.i('lid'), 500, null, null, null, pg_temp.i('q1'))$q$, 'count_forbidden', 'พนักงานกดสั่งแล้วไม่ได้');
select pg_temp.as_user('manager');
select pg_temp.fails($q$select ingredient_order_create(pg_temp.i('store'), pg_temp.i('other'), 500, null, null, null, pg_temp.i('q1'))$q$, 'count_ingredient_not_found', 'สั่งของสาขาอื่นไม่ได้');
select pg_temp.fails($q$select ingredient_order_create(pg_temp.i('store'), pg_temp.i('lid'), 0, null, null, null, pg_temp.i('q1'))$q$, 'restock_invalid_qty', 'จำนวนศูนย์ไม่ได้');
select pg_temp.fails($q$select ingredient_order_create(pg_temp.i('store'), pg_temp.i('lid'), 5, pg_temp.today() - 1, null, null, pg_temp.i('q1'))$q$, 'restock_invalid_date', 'วันถึงย้อนหลังไม่ได้');
select pg_temp.ok((pg_temp.row('lid')->>'action') = 'buy', 'ก่อนสั่ง ฝาอยู่ในกลุ่มต้องสั่ง');
select pg_temp.ok(ingredient_order_create(pg_temp.i('store'), pg_temp.i('lid'), 500, null, null, 'สั่งทางไลน์', pg_temp.i('q1'))->>'expectedOn' = (pg_temp.today() + 1)::text, 'ไม่ใส่วัน เติมจากวันรอให้');
select pg_temp.ok((ingredient_order_create(pg_temp.i('store'), pg_temp.i('lid'), 500, null, null, null, pg_temp.i('q1'))->>'repeated')::boolean and (select count(*) from ingredient_orders) = 1, 'กดซ้ำไม่สร้างสองรายการ');
select pg_temp.ok(pg_temp.row('lid')->>'action' is null and (pg_temp.row('lid')->>'incoming_qty')::numeric = 500, 'สั่งแล้วหายจากกลุ่มต้องสั่ง');
create function pg_temp.oid(p text) returns uuid language sql as $$ select id from ingredient_orders where request_id = pg_temp.i(p) $$;
select pg_temp.ok(ingredient_order_receive(pg_temp.i('store'), pg_temp.oid('q1'), 200, pg_temp.i('q2'))->>'status' = 'waiting', 'ได้ไม่ครบ ที่เหลือยังรอ');
select pg_temp.ok((ingredient_order_receive(pg_temp.i('store'), pg_temp.oid('q1'), 200, pg_temp.i('q2'))->>'repeated')::boolean, 'กดรับซ้ำไม่นับซ้ำ');
select pg_temp.ok((pg_temp.row('lid')->>'incoming_qty')::numeric = 500 and (pg_temp.row('lid')->>'level')::numeric = 300, 'กดรับแล้วยอดคลังไม่เปลี่ยน แต่รู้ว่าของถึงแล้ว');
insert into purchase_bills(id, organization_id, store_id, bill_date, subtotal, total, status, payment_status, payment_method, posted_by)
values (pg_temp.i('bill'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.today(), 160, 160, 'pending', 'paid', 'cash', pg_temp.i('staff'));
insert into purchase_bill_lines(bill_id, line_no, ingredient_id, raw_name, qty, unit_price, line_total) values (pg_temp.i('bill'), 1, pg_temp.i('lid'), 'ฝา', 4, 40, 160);
select pg_temp.ok((pg_temp.row('lid')->>'incoming_qty')::numeric = 500, 'มีบิลซื้อรออนุมัติของล็อตเดียวกัน ไม่นับของที่ถึงแล้วซ้ำ');
select pg_temp.ok(ingredient_order_change(pg_temp.i('store'), pg_temp.oid('q1'), 'stop', null)->>'status' = 'closed', 'ร้านส่งไม่มีให้แล้ว ปิดยอดที่เหลือ');
select pg_temp.ok((pg_temp.row('lid')->>'incoming_qty')::numeric = 200, 'เหลือเฉพาะของที่ถึงแล้ว');
select pg_temp.fails($q$select ingredient_order_receive(pg_temp.i('store'), pg_temp.oid('q1'), 1, pg_temp.i('q3'))$q$, 'restock_order_done', 'รายการที่จบแล้วรับเพิ่มไม่ได้');
select pg_temp.as_user('staff'); select pg_temp.save('lid', 550);
select pg_temp.ok((pg_temp.row('lid')->>'incoming_qty')::numeric = 0, 'นับใหม่แล้ว ของที่ถึงอยู่ในยอดนับ ไม่บวกซ้ำ');

-- 6) ของจะหมดก่อนของมาถึง: เหลือ 200 ใช้วันละ 36 ของถึงอีก 10 วัน
update ingredients set backup_nearby = true, backup_note = 'แปะสติกเกอร์' where id = pg_temp.i('cup');
select pg_temp.as_user('manager');
select ingredient_order_create(pg_temp.i('store'), pg_temp.i('cup'), 1000, pg_temp.today() + 10, null, null, pg_temp.i('q4'));
select pg_temp.as_user('staff'); select pg_temp.save('cup', 200);
select pg_temp.ok((pg_temp.row('cup')->>'short_days')::int = 5 and (pg_temp.row('cup')->>'short_qty')::numeric = 250, 'ขาดราว 5 วัน ซื้อแก้วเปล่า 5 แถว 250 ใบ');
create temp table n2 on commit drop as select pg_temp.scan() as j;
select pg_temp.ok((select (x->'short'->>'qty')::numeric = 250 and not (x->>'isNew')::boolean and x->>'backupNote' = 'แปะสติกเกอร์'
  from n2, jsonb_array_elements(j->'notices'->0->'payload'->'items') x where x->>'name' = 'cup'), 'สั่งไว้พอแล้วไม่เตือนใกล้หมด แต่เตือนว่าจะหมดก่อนของมา');
select pg_temp.ok(coalesce(pg_temp.names(pg_temp.scan()), '') !~ 'cup', 'เตือนของไม่พอครั้งเดียวต่อรายการ');
select pg_temp.as_user('manager');
select ingredient_order_change(pg_temp.i('store'), pg_temp.oid('q4'), 'reschedule', pg_temp.today() + 12);
select pg_temp.ok(pg_temp.names(pg_temp.scan()) ~ 'cup', 'เลื่อนวันแล้วยังไม่พอ เตือนใหม่');
select ingredient_order_create(pg_temp.i('store'), pg_temp.i('cup'), 400, null, 'nearby', null, pg_temp.i('q5'));
select pg_temp.ok(pg_temp.row('cup')->>'short_order_id' is null, 'มีของสำรองมาก่อนและพอ ไม่ถือว่าขาด');
select pg_temp.ok((select supplier_id is null and expected_on = pg_temp.today() from ingredient_orders where id = pg_temp.oid('q5')), 'ซื้อใกล้ร้านถึงวันนี้ ไม่ผูกร้านส่ง');
select pg_temp.ok(ingredient_order_change(pg_temp.i('store'), pg_temp.oid('q5'), 'stop', null)->>'status' = 'cancelled', 'ยังไม่ได้ของเลย = ยกเลิก');
select ingredient_order_change(pg_temp.i('store'), pg_temp.oid('q4'), 'stop', null);
select pg_temp.ok(pg_temp.names(pg_temp.scan()) ~ 'cup', 'ยกเลิกที่สั่งไว้ กลับมาเตือนใกล้หมด');

-- 7) สรุปเช้า
create function pg_temp.at(p text, p_day int default 1) returns timestamptz language sql as $$ select (pg_temp.today() + p_day + p::time) at time zone 'Asia/Bangkok' $$;
select pg_temp.as_user('owner');
update ingredient_notices set status = 'sent' where status = 'pending';
select ingredient_alert_configure(pg_temp.i('store'), true, '08:00', 'supplier');
update ingredient_alert_settings set last_scan_at = 'infinity' where store_id = pg_temp.i('store'); -- ดูเฉพาะสรุป
select pg_temp.ok(ingredient_notice_take(pg_temp.at('07:59'))->'notices' = '[]', 'ยังไม่ถึงเวลา ไม่ส่ง');
select pg_temp.ok(ingredient_notice_take(pg_temp.at('11:30', 2))->'notices' = '[]', 'เลยเวลาไปนานแล้ว ไม่ส่งสรุปเช้าย้อนหลัง');
delete from ingredient_alert_state;
create temp table n3 on commit drop as select ingredient_notice_take(pg_temp.at('08:00')) as j;
select pg_temp.ok((select j->'notices'->0->>'kind' = 'summary' and jsonb_array_length(j->'notices') = 1 from n3), 'ถึง 08:00 ส่งสรุปหนึ่งข้อความ');
select pg_temp.ok((select string_agg(x->>'name' || ':' || (x->>'action'), ',' order by x->>'name') from n3, jsonb_array_elements(j->'notices'->0->'payload'->'items') x)
  = 'bean:buy,cocoa:count,cup:buy,milk:buy', 'สรุปมีของที่ต้องซื้อและของที่ต้องนับก่อน ไม่มีของที่พอแล้ว');
select pg_temp.ok((select count(*) from ingredient_alert_state) = 3, 'ของในสรุปถือว่าเตือนแล้ว');
update ingredient_notices set status = 'sent' where status = 'pending';
select pg_temp.ok(ingredient_notice_take(pg_temp.at('08:10'))->'notices' = '[]', 'วันเดียวกันไม่ส่งซ้ำ');
update ingredient_alert_settings set last_scan_at = now() - interval '1 hour' where store_id = pg_temp.i('store');
select pg_temp.ok(ingredient_notice_take(pg_temp.at('08:20'))->'notices' = '[]', 'อยู่ในสรุปแล้วไม่เตือนแยก');
select pg_temp.as_user('staff');
select pg_temp.save('cup', 5000), pg_temp.save('milk', 50000), pg_temp.save('bean', 5000), pg_temp.save('lid', 5000), pg_temp.save('cocoa', 5000);
update ingredient_alert_settings set last_scan_at = 'infinity' where store_id = pg_temp.i('store');
select pg_temp.ok(ingredient_notice_take(pg_temp.at('08:00', 2))->'notices' = '[]', 'ไม่มีอะไรต้องซื้อ ไม่ส่งข้อความ');
select pg_temp.ok((select status from ingredient_notices where summary_date = pg_temp.today() + 2) = 'skipped', 'จองวันไว้แล้ว ไม่ตรวจซ้ำทุกนาที');
select pg_temp.as_user('manager');
select ingredient_order_create(pg_temp.i('store'), pg_temp.i('ice'), 1000, pg_temp.today(), null, null, pg_temp.i('q6'));
update ingredient_orders set ordered_on = ordered_on - 3, expected_on = expected_on - 2 where id = pg_temp.oid('q6');
select pg_temp.ok((ingredient_notice_take(pg_temp.at('08:00', 3))->'notices'->0->'payload'->'orders'->0->>'overdueDays')::int = 2, 'ของมาช้าอย่างเดียวก็ส่งสรุป บอกว่าเกินกี่วัน');
-- ยอดเก่าเกินรอบนับ
update ingredient_counts set last_counted_at = now() - interval '3 days', period_start = period_start - 3 where ingredient_id = pg_temp.i('bean');
update ingredient_counts set last_counted_at = now() - interval '5 days' where ingredient_id = pg_temp.i('lid');
select pg_temp.ok(pg_temp.row('bean')->>'action' = 'count' and pg_temp.row('bean')->>'buy_qty' is null, 'ของรายวันนับไว้ 3 วันก่อน ต้องนับก่อน ไม่เดาจำนวน');
select pg_temp.ok(pg_temp.row('lid')->>'action' is null, 'ของรายอาทิตย์นับไว้ 5 วันก่อน ยังใช้ได้');

-- 8) ปิดแล้วเงียบ · ร้านอื่นไม่กระทบ · ลบตารางไม่ได้จากการลบร้าน
select pg_temp.as_user('owner');
select ingredient_alert_configure(pg_temp.i('store'), false, '08:00', 'supplier');
update ingredient_notices set status = 'sent' where status = 'pending';
select pg_temp.ok(not ingredient_notice_waiting(pg_temp.at('08:00', 4)), 'ปิดการเตือน ไม่มีงาน cron');
select ingredient_alert_configure(pg_temp.i('store'), true, '08:00', 'supplier');
update stores set inventory_enabled = false where id = pg_temp.i('store');
select pg_temp.ok(not ingredient_notice_waiting(pg_temp.at('08:00', 4)), 'ปิดคลัง การเตือนหยุดเอง');
update stores set inventory_enabled = true where id = pg_temp.i('store');
update subscriptions set plan = 'starter' where organization_id = pg_temp.i('org');
select pg_temp.ok(not ingredient_notice_waiting(pg_temp.at('08:00', 4)), 'แพ็กเกจไม่มีระบบสต็อก ไม่ส่ง');
select pg_temp.ok((select count(*) from cron.job where jobname = 'ingredient-alerts' and schedule = '* * * * *' and command like '%ingredient_notice_waiting()%') = 1, 'pg_cron มีงานเดียว และเรียกเว็บเฉพาะเมื่อมีงาน');
select pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  and p.proname in ('ingredient_daily_use','ingredient_restock_rows','ingredient_restock_items','ingredient_restock_orders','ingredient_alert_due','ingredient_alert_scan','ingredient_summary_make','ingredient_notice_take','ingredient_notice_finish','ingredient_notice_waiting')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'ฟังก์ชันภายในเรียกจากแอปหรือเว็บไม่ได้');

select pass('ingredient low stock');
select * from finish();
rollback;
