-- ทดสอบขายแล้วตัดยอด แก้วสุดท้าย ของที่ใช้เอง ของเสียเป็นบาท และต้นทุนเฉลี่ย (migration 20270110120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ไม่ส่งแจ้งเตือนถึงใคร · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

create temp table t(k text primary key, id uuid not null default gen_random_uuid()) on commit drop;
insert into t(k) select unnest(array['org','orgx','store','store2','storex','cat','st_bar','latte','ame','beer','plain','g_temp','hot','iced','g_roast','dark','mid',
  'milk','bean','beanm','cup','pcup','lid','egg','dragon','other','owner','admin','manager','staff','staff2','outsider','gone','r1','r2','r3','r4','r5','r6','bill']);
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
create function pg_temp.hand(p_ing text) returns numeric language sql as $$ select on_hand from ingredient_stock where ingredient_id = pg_temp.i(p_ing) $$;
create function pg_temp.opt(variadic p text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('option', jsonb_build_object('id', o.id, 'name', o.name)) order by o.name), '[]') from modifier_options o where o.id in (select pg_temp.i(x) from unnest(p) x) $$;
-- ขาย 1 รายการ คืน id ของ order_item
create function pg_temp.sell(p_product text, p_qty int, p_opts jsonb default '[]', p_store text default 'store') returns uuid language plpgsql as $$
declare v_order uuid; v_item uuid;
begin
  insert into orders(organization_id, store_id, order_number, status) select organization_id, id, gen_random_uuid()::text, 'open' from stores where id = pg_temp.i(p_store) returning id into v_order;
  insert into order_items(order_id, product_id, product_name, modifiers, quantity, unit_price, total_price, unit_quantity, kitchen_station_id)
  values (v_order, pg_temp.i(p_product), p_product, p_opts, p_qty, 10, 10 * p_qty, 1, pg_temp.i('st_bar')) returning id into v_item;
  return v_item;
end $$;
-- ทั้งไฟล์อยู่ในธุรกรรมเดียว now() จึงหยุดนิ่ง: เลื่อนประวัติทั้งหมดให้เก่าลงแทนการรอเวลา
create function pg_temp.age(p interval default '2 hours') returns void language plpgsql as $$
begin
  alter table ingredient_movements disable trigger ingredient_movements_no_update;
  update ingredient_movements set created_at = created_at - p;
  alter table ingredient_movements enable trigger ingredient_movements_no_update;
  update ingredient_counts set last_counted_at = last_counted_at - p, created_at = created_at - p;
  update ingredient_usage set created_at = created_at - p, applied_at = applied_at - p;
  update ingredient_own_use set created_at = created_at - p;
  update orders set created_at = created_at - p;
  update ingredients set updated_at = updated_at - p;
  update ingredient_alert_state set low_at = low_at - p, out_at = out_at - p;
  update ingredient_alert_settings set last_scan_at = last_scan_at - p, updated_at = updated_at - p;
  update ingredient_notices set status = 'sent' where status = 'pending';
end $$;
create function pg_temp.take(p_after interval default '2 minutes') returns jsonb language sql as $$ select ingredient_notice_take(clock_timestamp() + p_after) $$;
create function pg_temp.names(p jsonb) returns text language sql as $$
  select string_agg(i->>'name', ',' order by i->>'name') from jsonb_array_elements(p->'notices') n, jsonb_array_elements(n->'payload'->'items') i where i->>'isNew' = 'true' $$;
create function pg_temp.set_stock(p_ing text, p_qty numeric, p_cost numeric default null) returns void language sql as $$
  select inventory_set_balance(pg_temp.i(p_ing), case when exists (select 1 from ingredient_movements where ingredient_id = pg_temp.i(p_ing)) then 'manual_adjust' else 'opening' end, p_qty, 'ตั้งยอดทดสอบ', p_cost) $$;
create function pg_temp.own(p_who text, p_items jsonb, p_req text, p_cup boolean default false) returns jsonb language sql as $$
  select ingredient_own_use_create(pg_temp.i('store'), pg_temp.i(p_who), p_items, p_cup, null, pg_temp.i(p_req)) $$;
create function pg_temp.near(a numeric, b numeric) returns boolean language sql as $$ select abs(a - b) <= 0.01 $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email) select id, 'sale-' || k || '@example.test' from t where k in ('owner','admin','manager','staff','staff2','outsider','gone');
insert into organizations(id, name, slug, owner_id) values
  (pg_temp.i('org'), 'T', 'sale-test-org', pg_temp.i('owner')), (pg_temp.i('orgx'), 'X', 'sale-test-orgx', pg_temp.i('outsider'));
insert into subscriptions(organization_id, plan, status, current_period_end)
select pg_temp.i(o), 'premium', 'active', now() + interval '30 days' from unnest(array['org','orgx']) o
on conflict (organization_id) do update set plan = 'premium', status = 'active', current_period_end = now() + interval '30 days';
insert into stores(id, organization_id, name, slug, timezone) values
  (pg_temp.i('store'), pg_temp.i('org'), 'T', 'sale-test-store', 'Asia/Bangkok'),
  (pg_temp.i('store2'), pg_temp.i('org'), 'T2', 'sale-test-store2', 'Asia/Bangkok'),
  (pg_temp.i('storex'), pg_temp.i('orgx'), 'X', 'sale-test-storex', 'Asia/Bangkok');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select pg_temp.i(u), pg_temp.i(o), pg_temp.i(s), r, now() from (values
  ('owner','org',null,'owner'), ('admin','org',null,'admin'), ('manager','org','store','manager'), ('staff','org','store','staff'), ('staff2','org','store','staff'),
  ('outsider','orgx',null,'owner')) v(u,o,s,r);
insert into employee_profiles(organization_id, store_id, user_id, display_name) values
  (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('staff'), 'พนักงาน ก'), (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('gone'), 'คนลาออก');
insert into kitchen_stations(id, organization_id, store_id, name, stock_side) values (pg_temp.i('st_bar'), pg_temp.i('org'), pg_temp.i('store'), 'บาร์', 'bar');
insert into categories(id, organization_id, store_id, name) values (pg_temp.i('cat'), pg_temp.i('org'), pg_temp.i('store'), 'c');
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id, sourcing_mode)
select pg_temp.i(k), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), k, 35, pg_temp.i('st_bar'), m from (values ('latte','made'),('ame','made'),('plain','made'),('beer','made')) v(k,m);
insert into suppliers(id, organization_id, store_id, name) values (pg_temp.i('bill'), pg_temp.i('org'), pg_temp.i('store'), 'ร้านส่ง');
select set_config('storeos.resale_rpc', 'on', true);
update products set sourcing_mode = 'resale', supplier_id = pg_temp.i('bill') where id = pg_temp.i('beer');
select set_config('storeos.resale_rpc', '', true);
insert into modifier_groups(id, product_id, name, selection_type) values (pg_temp.i('g_temp'), pg_temp.i('ame'), 'อุณหภูมิ', 'single'), (pg_temp.i('g_roast'), pg_temp.i('ame'), 'คั่ว', 'single');
insert into modifier_options(id, modifier_group_id, name) values
  (pg_temp.i('hot'), pg_temp.i('g_temp'), 'ร้อน'), (pg_temp.i('iced'), pg_temp.i('g_temp'), 'เย็น'), (pg_temp.i('dark'), pg_temp.i('g_roast'), 'คั่วเข้ม'), (pg_temp.i('mid'), pg_temp.i('g_roast'), 'คั่วกลาง');
insert into ingredients(id, organization_id, store_id, name, purchase_unit, usage_unit, usage_per_purchase, purchase_price, yield_pct)
select pg_temp.i(k), pg_temp.i('org'), pg_temp.i(s), n, pu, uu, per, price, y
  from (values ('milk','store','นม','ลิตร','มล.',1000,50,100),('bean','store','เมล็ดคั่วเข้ม','ถุง','กรัม',1000,400,95),('beanm','store','เมล็ดคั่วกลาง','ถุง','กรัม',1000,500,95),
               ('cup','store','แก้วพลาสติก','แถว','ใบ',50,65,100),('pcup','store','แก้วกระดาษ','แถว','ใบ',50,65,100),('lid','store','ฝาเรียบ','แถว','ใบ',50,40,100),
               ('egg','store','ไข่ไก่','แผง','ฟอง',30,120,100),('dragon','store','แก้วมังกร','กก.','กรัม',1000,60,100),('other','store2','อื่น','แพ็ก','ชิ้น',10,10,100)) v(k,s,n,pu,uu,per,price,y);
insert into recipe_lines(organization_id, store_id, product_id, modifier_option_id, ingredient_id, quantity)
select pg_temp.i('org'), pg_temp.i('store'), pg_temp.i(p), pg_temp.i(o), pg_temp.i(g), q from (values
  ('latte',null,'milk',150),('latte',null,'bean',18),('latte',null,'cup',1),('latte',null,'lid',1),
  ('ame','dark','bean',18),('ame','mid','beanm',18),('ame','iced','cup',1),('ame','iced','lid',1),('ame','hot','pcup',1)) v(p,o,g,q);

-- 1) สวิตช์: ปิดไว้ทุกร้าน เจ้าของ/แอดมินเปิด และต้องเปิดคลังก่อน
select pg_temp.ok(not exists (select 1 from stores where recipe_stock_mode <> 'off'), 'ไม่มีร้านไหนถูกเปิดตัดยอดเอง');
select pg_temp.as_user('manager');
select pg_temp.fails($q$select recipe_usage_set_mode(pg_temp.i('store'), 'deduct')$q$, 'only owner/admin', 'ผู้จัดการเปิดตัดยอดไม่ได้');
select pg_temp.as_user('owner');
select pg_temp.fails($q$select recipe_usage_set_mode(pg_temp.i('store'), 'deduct')$q$, 'requires inventory', 'คลังปิด เปิดตัดยอดไม่ได้');
update stores set inventory_enabled = true where id in (pg_temp.i('store'), pg_temp.i('store2'), pg_temp.i('storex'));
select pg_temp.set_stock('milk', 1000), pg_temp.set_stock('bean', 1000), pg_temp.set_stock('cup', 100), pg_temp.set_stock('beanm', 400);
select pg_temp.sell('latte', 1);
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 1000 and not exists (select 1 from ingredient_usage), 'ร้านที่ปิดอยู่ ขายแล้วไม่จดและไม่ตัดยอด');
select recipe_usage_set_mode(pg_temp.i('store'), 'record');
create temp table it(k text primary key, id uuid) on commit drop;
insert into it values ('rec', pg_temp.sell('latte', 2));
select pg_temp.ok(ingredient_usage_apply_all() = 0 and pg_temp.hand('milk') = 1000, 'จดอย่างเดียว: จดแล้วแต่ยอดไม่ลด');
select pg_temp.ok((select unit_cost = 0.05 and unit_qty = 150 and qty = 300 and not deduct from ingredient_usage where ingredient_id = pg_temp.i('milk')), 'จดต้นทุนต่อหน่วยและใช้ต่อแก้วไว้กับแถว');
update stores set recipe_usage_started_at = now() - interval '8 days' where id = pg_temp.i('store');
select recipe_usage_set_mode(pg_temp.i('store'), 'deduct');
select pg_temp.ok((select recipe_usage_started_at = now() - interval '8 days' and recipe_deduct_started_at = now() and recipe_usage_ended_at is null from stores where id = pg_temp.i('store')), 'เปิดตัดยอดต่อจากช่วงจด ไม่เริ่มนับวันใหม่');

-- 2) ขายแล้วตัดยอดตรงกับสูตร
insert into it values ('a', pg_temp.sell('latte', 2));
select pg_temp.ok(pg_temp.hand('milk') = 1000, 'ตอนขายยังไม่แตะยอดคลัง');
select pg_temp.ok(ingredient_usage_apply_all() > 0 and pg_temp.hand('milk') = 700 and pg_temp.hand('cup') = 98 and pg_temp.near(pg_temp.hand('bean'), 962.11), 'ลาเต้ 2 แก้ว: นม 300 แก้ว 2 เมล็ด 18/0.95 x 2');
select pg_temp.ok(ingredient_usage_apply_all() = 0 and pg_temp.hand('milk') = 700, 'เรียกซ้ำไม่ตัดซ้ำ');
select pg_temp.ok((select count(*) = 1 and min(qty_delta) = -300 from ingredient_movements where ingredient_id = pg_temp.i('milk') and movement_type = 'sale_usage'), 'ลงสมุดเข้าออกหนึ่งรายการ');
select pg_temp.ok(not exists (select 1 from ingredient_stock where ingredient_id = pg_temp.i('lid')) and not exists (select 1 from ingredient_usage where ingredient_id = pg_temp.i('lid') and deduct and applied_at is null), 'ฝาไม่เคยตั้งยอด: ไม่ตัดและไม่ค้างในคิว');
select pg_temp.set_stock('lid', 100);
select pg_temp.sell('ame', 3, pg_temp.opt('hot','dark'));
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('lid') = 100 and pg_temp.hand('cup') = 98, 'ตัวเลือกร้อนไม่ตัดแก้วพลาสติกและฝา');
select pg_temp.ok(pg_temp.near(pg_temp.hand('bean'), 905.27), 'อเมริกาโน่คั่วเข้ม 3 แก้วตัดเมล็ดคั่วเข้ม');

-- ยกเลิก
update order_items set voided = true where id = (select id from it where k = 'a');
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 1000 and pg_temp.hand('cup') = 100, 'ยกเลิกก่อนทำ คืนยอดครบ');
update order_items set voided = true where id = (select id from it where k = 'rec');
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 1000, 'บิลที่ขายตอนจดอย่างเดียว ยกเลิกทีหลังยอดไม่เพิ่ม');
insert into it values ('b', pg_temp.sell('latte', 1));
update order_items set fulfillment_status = 'preparing' where id = (select id from it where k = 'b');
update order_items set voided = true where id = (select id from it where k = 'b');
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 850 and exists (select 1 from ingredient_movements where ingredient_id = pg_temp.i('milk') and movement_type = 'waste' and qty_delta = -150), 'ยกเลิกหลังเริ่มทำ ไม่คืนยอด ลงเป็นของเสีย');
insert into it values ('c', pg_temp.sell('latte', 2));
update order_items set quantity = 1 where id = (select id from it where k = 'c');
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 700, 'ลดจำนวนก่อนทำ ตัดเท่าที่เหลือ');
update order_items set quantity = 2 where id = (select id from it where k = 'c');
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 550, 'เพิ่มจำนวน ตัดเพิ่ม');
update stores set inventory_enabled = false where id = pg_temp.i('store');
select pg_temp.sell('latte', 1);
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 550, 'ปิดคลัง ยอดหยุดลดทันที');
update stores set inventory_enabled = true where id = pg_temp.i('store');

-- 3) การนับและรับของ ตัดของที่ขายค้างให้ก่อนเสมอ
select pg_temp.age();
select ingredient_count_configure(pg_temp.i('store'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('milk'), 'frequency', 'daily'), jsonb_build_object('ingredientId', pg_temp.i('lid'), 'frequency', 'daily'),
  jsonb_build_object('ingredientId', pg_temp.i('egg'), 'frequency', 'daily')));
select pg_temp.sell('latte', 1);
select pg_temp.as_user('staff');
select pg_temp.ok(ingredient_count_save(pg_temp.i('store'), pg_temp.i('milk'), 'bar', 400, null, gen_random_uuid())->>'status' = 'matched', 'ขายไปแล้วยังไม่ถึงรอบตัด นับได้ตรงกับระบบทันที');
select pg_temp.sell('latte', 1);
select pg_temp.as_user('manager');
select pg_temp.set_stock('milk', 1000);
select pg_temp.ok(pg_temp.hand('milk') = 1000 and ingredient_usage_apply_all() = 0, 'ปรับยอดด้วยมือ ตัดของค้างก่อนแล้วค่อยตั้งยอดใหม่');
-- ของที่ยังไม่เคยมียอด: นับครั้งแรก แล้วขายระหว่างรออนุมัติ
insert into recipe_lines(organization_id, store_id, product_id, ingredient_id, quantity) values (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('plain'), pg_temp.i('egg'), 2);
select pg_temp.as_user('staff');
select ingredient_count_save(pg_temp.i('store'), pg_temp.i('egg'), 'bar', 30, null, pg_temp.i('r6'));
update ingredient_counts set last_counted_at = last_counted_at - interval '1 hour' where ingredient_id = pg_temp.i('egg');
select pg_temp.sell('plain', 1);
select ingredient_usage_apply_all();
select pg_temp.ok(not exists (select 1 from ingredient_stock where ingredient_id = pg_temp.i('egg')) and exists (select 1 from ingredient_usage where ingredient_id = pg_temp.i('egg') and deduct and applied_at is null), 'ขายระหว่างรออนุมัติยอดแรก เก็บไว้ก่อน');
select pg_temp.as_user('owner');
select ingredient_count_decide(pg_temp.i('store'), c.id, 'approve', c.counted_qty, null) from ingredient_counts c where c.ingredient_id = pg_temp.i('egg');
select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('egg') = 28, 'อนุมัติยอดแรก 30 แล้วตัดที่ขายหลังนับ เหลือ 28');

-- 4) ต้นทุนเฉลี่ยเมื่อซื้อหลายทาง
select pg_temp.set_stock('cup', 100);
select inventory_receive_line(pg_temp.i('cup'), 100, 2.69, null, pg_temp.i('owner'));
update ingredients set purchase_price = 134.5 where id = pg_temp.i('cup');
select pg_temp.ok(pg_temp.near(ingredient_cost_now(pg_temp.i('cup')), (1.30 + 2.69) / 2), 'แก้วสองราคา ต้นทุนเป็นค่าเฉลี่ยของที่เหลือ ไม่ใช่ราคาบิลล่าสุด');
select pg_temp.ok(pg_temp.near((select unit_cost from costing_plate_cost(pg_temp.i('ame'), null, array[pg_temp.i('iced')])), 1.995 + 0.8), 'ต้นทุนเมนูใช้ค่าเฉลี่ยตาม');
update stores set recipe_stock_mode = 'record' where id = pg_temp.i('store');
select pg_temp.ok(pg_temp.near((select unit_cost from costing_plate_cost(pg_temp.i('ame'), null, array[pg_temp.i('iced')])), 2.69 + 0.8), 'ร้านที่ยังไม่ตัดยอด ต้นทุนเมนูใช้ราคาล่าสุดเหมือนเดิม');
update stores set recipe_stock_mode = 'deduct' where id = pg_temp.i('store');

-- 5) เตือนใกล้หมดจากการขาย
select pg_temp.set_stock('bean', 1000), pg_temp.set_stock('milk', 1000), pg_temp.set_stock('lid', 500), pg_temp.set_stock('cup', 500);
select ingredient_alert_configure(pg_temp.i('store'), true, null, 'supplier');
update ingredients set reorder_point = 700 where id = pg_temp.i('milk');
select pg_temp.take();
select pg_temp.age();
select pg_temp.sell('latte', 1); select ingredient_usage_apply_all();
select pg_temp.ok(not ingredient_notice_waiting(now()), 'ขายแล้วของยังพอ ไม่ปลุกงานส่ง');
insert into it values ('d', pg_temp.sell('latte', 1)); select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') = 700 and ingredient_notice_waiting(now()), 'ลดลงมาถึงขั้นต่ำพอดี ตรวจทันที ไม่ต้องรอยอดนิ่ง');
select pg_temp.ok(pg_temp.names(pg_temp.take('1 second')) = 'นม', 'เตือนใกล้หมดครั้งแรก');
select pg_temp.sell('latte', 1); select ingredient_usage_apply_all();
select pg_temp.ok(not ingredient_notice_waiting(now() + interval '1 second') and pg_temp.names(pg_temp.take()) is null, 'ขายต่อ ไม่เตือนซ้ำ');
select pg_temp.age();
update order_items set voided = true where id = (select id from it where k = 'd'); select ingredient_usage_apply_all();
update order_items set voided = true where id in (select order_item_id from ingredient_usage where ingredient_id = pg_temp.i('milk') and kind = 'use' order by id desc limit 1); select ingredient_usage_apply_all();
update ingredient_alert_settings set sale_due_at = now();
select pg_temp.ok(pg_temp.hand('milk') > 700 and pg_temp.names(pg_temp.take()) is null, 'ยกเลิกบิลจนยอดกลับสูงกว่าขั้นต่ำ');
select pg_temp.sell('latte', 2); select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('milk') < 700 and pg_temp.names(pg_temp.take()) is null, 'แล้วขายใหม่ ไม่เตือนซ้ำ');
select pg_temp.age();
select inventory_receive_line(pg_temp.i('milk'), 1000, 0.05, null, pg_temp.i('owner')); select pg_temp.take(); select pg_temp.age();
select pg_temp.sell('latte', 7); select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.names(pg_temp.take()) = 'นม', 'รับของเข้าแล้ว เตือนรอบใหม่ได้');

-- 6) แก้วสุดท้าย
select pg_temp.set_stock('bean', 30), pg_temp.set_stock('beanm', 400), pg_temp.set_stock('milk', 5000), pg_temp.set_stock('pcup', 50); select pg_temp.take(); select pg_temp.age('90 minutes');
select pg_temp.sell('ame', 1, pg_temp.opt('iced','mid')); select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.names(pg_temp.take()) is null, 'คั่วกลางยังพอ ไม่เตือน');
insert into it values ('last', pg_temp.sell('ame', 1, pg_temp.opt('iced','dark'))); select ingredient_usage_apply_all();
create temp table n(k text primary key, j jsonb) on commit drop;
insert into n values ('last', pg_temp.take('1 second'));
select pg_temp.ok(pg_temp.names((select j from n)) = 'เมล็ดคั่วเข้ม', 'เหลือ 11 กรัม ทำอีกแก้วไม่ได้ = เตือนแก้วสุดท้าย แม้ไม่ได้ตั้งขั้นต่ำ');
select pg_temp.ok((select i->>'low' = 'out' and (i->>'level')::numeric between 11 and 11.1 and i->'lastCup'->>'name' = 'ame' and i->'lastCup'->'options' @> '["คั่วเข้ม"]' from n, jsonb_path_query(j, '$.notices[*].payload.items[*]') i), 'บอกเมนูและตัวเลือกที่เป็นแก้วสุดท้าย');
select pg_temp.ok((select (i->'lastCup'->'others'->0->>'cups')::int = 20 and i->'lastCup'->'others'->0->'options' @> '["คั่วกลาง"]' from n, jsonb_path_query(j, '$.notices[*].payload.items[*]') i), 'แบบที่ยังทำได้: คั่วกลาง 20 แก้ว (381.05/18.95)');
select pg_temp.ok((select i->'menus' = '["latte", "ame"]' or i->'menus' = '["ame", "latte"]' from n, jsonb_path_query(j, '$.notices[*].payload.items[*]') i), 'บอกเมนูที่กระทบ');
select pg_temp.sell('ame', 1, pg_temp.opt('iced','dark')); select ingredient_usage_apply_all();
select pg_temp.ok(pg_temp.hand('bean') < 0 and pg_temp.names(pg_temp.take()) is null, 'ขายต่อจนติดลบได้ และไม่เตือนซ้ำ');
select pg_temp.ok((select low = 'out' from ingredient_count_rows(pg_temp.i('store')) where ingredient_id = pg_temp.i('bean')), 'ป้ายในแอปขึ้นหมด');
select pg_temp.age();
select pg_temp.as_user('manager');
select inventory_receive_line(pg_temp.i('bean'), 1000, 0.4, null, pg_temp.i('owner')); select pg_temp.take();
select pg_temp.ok((select low is null from ingredient_count_rows(pg_temp.i('store')) where ingredient_id = pg_temp.i('bean')) and not exists (select 1 from ingredient_alert_state where ingredient_id = pg_temp.i('bean')), 'รับของเข้า ป้ายหายและเริ่มรอบใหม่');
-- บิลเดียวหลายอย่าง = ข้อความเดียว · ปัดเศษพอดีแก้วไม่ถือว่าหมด
select pg_temp.set_stock('cup', 1), pg_temp.set_stock('lid', 1), pg_temp.set_stock('milk', 300); select pg_temp.take(); select pg_temp.age('90 minutes');
update ingredients set reorder_point = null where id = pg_temp.i('milk');
select pg_temp.sell('latte', 1); select ingredient_usage_apply_all();
update n set j = pg_temp.take();
select pg_temp.ok((select jsonb_array_length(j->'notices') = 1 and pg_temp.names(j) = 'ฝาเรียบ,แก้วพลาสติก' from n), 'แก้วกับฝาหมดพร้อมกัน รวมข้อความเดียว และนมเหลือ 150 พอดีหนึ่งแก้ว ไม่เตือน');

-- 7) ใช้เอง
select pg_temp.set_stock('bean', 1000), pg_temp.set_stock('milk', 1000), pg_temp.set_stock('cup', 100), pg_temp.set_stock('lid', 100), pg_temp.set_stock('egg', 30), pg_temp.set_stock('dragon', 500); select pg_temp.take(); select pg_temp.age();
select pg_temp.as_user('staff');
select pg_temp.ok((select count(*) from jsonb_array_elements(ingredient_own_use_sheet(pg_temp.i('store'))->'people')) = 5 and not (ingredient_own_use_sheet(pg_temp.i('store'))->'people')::text like '%คนลาออก%', 'เลือกได้เฉพาะคนที่ยังอยู่ในร้าน');
select pg_temp.ok(ingredient_own_use_sheet(pg_temp.i('store'))->'people'->0->>'name' = 'พนักงาน ก' and ingredient_own_use_sheet(pg_temp.i('store'))->'people' @> '[{"name": "เจ้าของ", "kind": "owner"}]', 'ตัวเองขึ้นก่อน เจ้าของมีในรายชื่อ');
create temp table before_sales as select (select count(*) from orders) as o, (select count(*) from order_items) as i;
select pg_temp.fails($q$select pg_temp.own(null, jsonb_build_array(jsonb_build_object('productId', pg_temp.i('ame'), 'quantity', 1)), 'r1')$q$, 'own_use_no_person', 'ไม่เลือกชื่อ บันทึกไม่ได้');
select pg_temp.fails($q$select pg_temp.own('gone', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('ame'), 'quantity', 1)), 'r1')$q$, 'own_use_no_person', 'คนที่ลาออกแล้วเลือกไม่ได้');
select pg_temp.fails($q$select pg_temp.own('staff', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('beer'), 'quantity', 1)), 'r1')$q$, 'own_use_not_made', 'สินค้าที่ตัดสต็อกคนละระบบ ไม่รับ');
select pg_temp.fails($q$select pg_temp.own('staff', jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('other'), 'quantity', 1)), 'r1')$q$, 'own_use_item_not_found', 'วัตถุดิบของสาขาอื่นใช้ไม่ได้');
select pg_temp.fails($q$select pg_temp.own('staff', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('ame'), 'quantity', 0)), 'r1')$q$, 'own_use_invalid_qty', 'จำนวน 0 ไม่ได้');
select pg_temp.own('owner', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('ame'), 'optionIds', jsonb_build_array(pg_temp.i('iced'), pg_temp.i('dark')), 'quantity', 1)), 'r1');
select pg_temp.ok(pg_temp.near(pg_temp.hand('bean'), 981.05) and pg_temp.hand('cup') = 99 and pg_temp.hand('lid') = 99, 'เจ้าของดื่มอเมริกาโน่เย็น 1 แก้ว ตัดทันทีตรงกับสูตร');
select pg_temp.ok((pg_temp.own('owner', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('ame'), 'quantity', 1)), 'r1')->>'repeated')::boolean and pg_temp.hand('cup') = 99, 'ส่งซ้ำด้วยคำขอเดิม ไม่ตัดซ้ำ');
select pg_temp.own('staff', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('ame'), 'optionIds', jsonb_build_array(pg_temp.i('iced'), pg_temp.i('dark')), 'quantity', 2)), 'r2', true);
select pg_temp.ok(pg_temp.near(pg_temp.hand('bean'), 943.16) and pg_temp.hand('cup') = 99 and pg_temp.hand('lid') = 99, 'แก้วส่วนตัว ตัดเมล็ดแต่ไม่ตัดแก้วและฝา');
select pg_temp.ok(not ingredient_is_cupware('แก้วมังกร', 'กรัม', null) and ingredient_is_cupware('ถุงหิ้ว', 'ใบ', true) and not ingredient_is_cupware('แก้วไวน์', 'ใบ', false), 'แก้วมังกรไม่ใช่แก้ว และตั้งเองทับได้');
select pg_temp.own('staff', jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('egg'), 'quantity', 2)), 'r3');
select pg_temp.ok(pg_temp.hand('egg') = 28, 'หยิบไข่ 2 ฟอง');
delete from recipe_lines where product_id = pg_temp.i('plain');
select pg_temp.ok(pg_temp.own('staff2', jsonb_build_array(jsonb_build_object('productId', pg_temp.i('plain'), 'quantity', 1)), 'r4')->'noRecipe' = '["plain"]', 'เมนูไม่มีสูตร บันทึกได้แต่บอกว่าไม่ได้ตัดของ');
select pg_temp.ok((select o = (select count(*) from orders) and i = (select count(*) from order_items) from before_sales) and not exists (select 1 from ingredient_usage where kind = 'use' and order_id is null), 'ไม่มีบิลเกิดขึ้น ยอดขายไม่เปลี่ยน');
select pg_temp.ok(not (ingredient_own_use_sheet(pg_temp.i('store')))::text ~* 'cost|ต้นทุน|price', 'พนักงานไม่เห็นต้นทุน');
select pg_temp.as_user('staff2');
select pg_temp.ok(jsonb_array_length(ingredient_own_use_sheet(pg_temp.i('store'))->'entries') = 1, 'พนักงานเห็นเฉพาะของตัวเอง');
select pg_temp.fails($q$select ingredient_own_use_cancel(pg_temp.i('store'), (select id from ingredient_own_use where request_id = pg_temp.i('r3')))$q$, 'own_use_not_found', 'ยกเลิกของคนอื่นไม่ได้');
select pg_temp.as_user('manager');
select pg_temp.ok(jsonb_array_length(ingredient_own_use_sheet(pg_temp.i('store'))->'entries') = 4, 'ผู้จัดการเห็นทั้งร้าน');
select pg_temp.fails($q$select ingredient_own_use_report(pg_temp.i('store'), now() - interval '1 day', now() + interval '1 day')$q$, 'forbidden', 'ผู้จัดการเปิดรายชื่อรายคนไม่ได้');
select pg_temp.as_user('staff');
select pg_temp.fails($q$select ingredient_waste_report(pg_temp.i('store'), now() - interval '1 day', now() + interval '1 day')$q$, 'forbidden', 'พนักงานเปิดรายงานของเสียไม่ได้');
set local role authenticated;
select pg_temp.fails('select 1 from ingredient_own_use', 'permission denied', 'อ่านตารางใช้เองตรงไม่ได้');
select pg_temp.fails('select 1 from ingredient_own_use_lines', 'permission denied', 'อ่านต้นทุนรายบรรทัดตรงไม่ได้');
select pg_temp.fails($q$select ingredient_usage_apply_all()$q$, 'permission denied', 'ผู้ใช้สั่งตัดยอดเองไม่ได้');
reset role;
select pg_temp.as_user('outsider');
select pg_temp.fails($q$select ingredient_own_use_sheet(pg_temp.i('store'))$q$, 'count_forbidden', 'ร้านอื่นเปิดไม่ได้');
select pg_temp.fails($q$select pg_temp.own('staff', '[]', 'r5')$q$, 'count_forbidden', 'ร้านอื่นบันทึกไม่ได้');

-- 8) รายงาน
select pg_temp.as_user('admin');
insert into n values ('waste', ingredient_waste_report(pg_temp.i('store'), now() - interval '1 minute', now() + interval '1 minute')), ('own', ingredient_own_use_report(pg_temp.i('store'), now() - interval '1 minute', now() + interval '1 minute'));
select pg_temp.ok((select pg_temp.near((j->'ownOwner'->>'cost')::numeric, 18.947 * (select avg_unit_cost from ingredient_stock where ingredient_id = pg_temp.i('bean')) + (select avg_unit_cost from ingredient_stock where ingredient_id = pg_temp.i('cup')) + 0.8) from n where k = 'waste'), 'ต้นทุนใช้เองของเจ้าของ = เมล็ด + แก้ว + ฝา');
select pg_temp.ok((select (select sum((p->>'cost')::numeric) from jsonb_array_elements(j->'people') p) from n where k = 'own')
  = (select (j->'ownOwner'->>'cost')::numeric + (j->'ownStaff'->>'cost')::numeric from n where k = 'waste'), 'ยอดรายคนรวมกันเท่ากับบรรทัดใช้เอง');
select pg_temp.ok((select j->'people' @> '[{"name": "พนักงาน ก", "kind": "staff", "menus": 2, "picks": 1, "top": {"name": "ame"}}]' from n where k = 'own'), 'พนักงาน ก: 2 แก้ว หยิบของ 1 ครั้ง');
create temp table old_cost as select j->'ownStaff'->>'cost' as c from n where k = 'waste';
update ingredients set purchase_price = purchase_price * 3 where store_id = pg_temp.i('store');
update ingredient_stock set avg_unit_cost = avg_unit_cost * 3 where store_id = pg_temp.i('store');
select pg_temp.ok(ingredient_waste_report(pg_temp.i('store'), now() - interval '1 minute', now() + interval '1 minute')->'ownStaff'->>'cost' = (select c from old_cost), 'ราคาเปลี่ยน รายงานเก่าไม่เปลี่ยน');
select pg_temp.as_user('staff');
select ingredient_own_use_cancel(pg_temp.i('store'), (select id from ingredient_own_use where request_id = pg_temp.i('r3')));
select pg_temp.ok(pg_temp.hand('egg') = 30 and (ingredient_own_use_cancel(pg_temp.i('store'), (select id from ingredient_own_use where request_id = pg_temp.i('r3')))->>'repeated')::boolean and pg_temp.hand('egg') = 30, 'กดผิดยกเลิกเอง คืนยอดครั้งเดียว');
select pg_temp.age('30 hours');
select pg_temp.fails($q$select ingredient_own_use_cancel(pg_temp.i('store'), (select id from ingredient_own_use where request_id = pg_temp.i('r2')))$q$, 'own_use_too_old', 'พนักงานยกเลิกของเมื่อวานไม่ได้');

-- ขาดตอนนับ แยกตามสาเหตุ
select pg_temp.as_user('owner');
select pg_temp.set_stock('milk', 1000), pg_temp.set_stock('egg', 30);
select pg_temp.age('1 hour');
update stores set recipe_deduct_started_at = now() - interval '10 days' where id = pg_temp.i('store');
select pg_temp.as_user('staff');
delete from ingredient_counts where ingredient_id in (pg_temp.i('egg'), pg_temp.i('milk'));
select pg_temp.ok(ingredient_count_save(pg_temp.i('store'), pg_temp.i('egg'), 'all', 26, null, pg_temp.i('r5'))->>'status' = 'pending' and ingredient_count_set_reason(pg_temp.i('store'), pg_temp.i('egg'), pg_temp.i('r5'), 'own_use'), 'นับขาด 4 ฟอง เลือกสาเหตุใช้เองแต่ลืมบันทึก');
select pg_temp.ok(ingredient_count_sheet(pg_temp.i('store'))->'items' @> '[{"entries": [{"reason": "own_use"}]}]', 'หน้านับคืนสาเหตุ');
select ingredient_count_save(pg_temp.i('store'), pg_temp.i('milk'), 'bar', 900, null, gen_random_uuid());
select pg_temp.as_user('staff2');
select pg_temp.ok(not ingredient_count_set_reason(pg_temp.i('store'), pg_temp.i('egg'), pg_temp.i('r5'), 'waste'), 'คนอื่นแก้สาเหตุแทนไม่ได้');
select pg_temp.as_user('owner');
select ingredient_count_decide(pg_temp.i('store'), c.id, 'approve', c.counted_qty, null) from ingredient_counts c where c.store_id = pg_temp.i('store') and c.status = 'pending';
update n set j = ingredient_waste_report(pg_temp.i('store'), now() - interval '1 minute', now() + interval '1 minute') where k = 'waste';
select pg_temp.ok((select pg_temp.near((j->>'ownForgotten')::numeric, 4 * (select avg_unit_cost from ingredient_stock where ingredient_id = pg_temp.i('egg'))) and pg_temp.near((j->>'shortUnknown')::numeric, 100 * (select avg_unit_cost from ingredient_stock where ingredient_id = pg_temp.i('milk'))) from n where k = 'waste'), 'ใช้เองที่ลืมกด กับขาดไม่ทราบสาเหตุ แยกบรรทัดกัน');
select pg_temp.ok((select j->'shortTop'->0->>'name' = 'นม' from n where k = 'waste'), 'บอกของที่ขาดมากสุด');
update stores set recipe_deduct_started_at = now() - interval '30 minutes' where id = pg_temp.i('store');
select pg_temp.ok((ingredient_waste_report(pg_temp.i('store'), now() - interval '1 minute', now() + interval '1 minute')->>'shortUnknown')::numeric = 0, 'ยอดก่อนหน้าตั้งไว้ก่อนเปิดตัดยอด ไม่นับเป็นของขาด');
select pg_temp.ok((ingredient_waste_report(pg_temp.i('store'), now() - interval '40 days', now() + interval '1 minute')->>'cancelledMade')::numeric > 0, 'ทำแล้วยกเลิกเป็นบาท');

-- ยอดใช้เองเมื่อวานในสรุปเช้า
update ingredients set reorder_point = 5000 where id = pg_temp.i('milk');
update ingredient_own_use set created_at = ((now() at time zone 'Asia/Bangkok')::date - 1 + time '12:00') at time zone 'Asia/Bangkok';
select pg_temp.ok(ingredient_summary_make(pg_temp.i('store'), (now() at time zone 'Asia/Bangkok')::date), 'มีของต้องซื้อ ส่งสรุป');
select pg_temp.ok((select (payload->'ownUse'->>'count')::int = 3 and (payload->'ownUse'->>'cost')::numeric > 0 from ingredient_notices where kind = 'summary' and store_id = pg_temp.i('store')), 'สรุปเช้ามียอดใช้เองเมื่อวาน ไม่รวมที่ยกเลิก');

-- จดอย่างเดียว: ใช้เองก็จดอย่างเดียว · ปิด = กดไม่ได้
select recipe_usage_set_mode(pg_temp.i('store'), 'record');
select pg_temp.ok((select recipe_deduct_ended_at is not null and recipe_usage_ended_at is null from stores where id = pg_temp.i('store')), 'ถอยกลับเป็นจดอย่างเดียวได้');
update n set j = to_jsonb(pg_temp.hand('egg')) where k = 'own';
select ingredient_own_use_create(pg_temp.i('store'), pg_temp.i('staff'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('egg'), 'quantity', 2)), false, null, gen_random_uuid());
select pg_temp.ok((select j::text::numeric from n where k = 'own') = pg_temp.hand('egg'), 'ช่วงจดเทียบ ใช้เองไม่ตัดยอด เหมือนการขาย');
select recipe_usage_set_mode(pg_temp.i('store'), 'off');
select pg_temp.fails($q$select ingredient_own_use_create(pg_temp.i('store'), pg_temp.i('staff'), jsonb_build_array(jsonb_build_object('ingredientId', pg_temp.i('egg'), 'quantity', 2)), false, null, gen_random_uuid())$q$, 'own_use_off', 'ร้านที่ปิดอยู่ บันทึกใช้เองไม่ได้');
select pg_temp.ok(ingredient_own_use_sheet(pg_temp.i('store'))->>'enabled' = 'false', 'ร้านที่ปิดอยู่ไม่เห็นปุ่ม');

-- 9) การตัดล้ม การขายยังผ่าน
update stores set recipe_stock_mode = 'deduct' where id = pg_temp.i('store');
alter table ingredient_movements add constraint test_break check (movement_type <> 'sale_usage') not valid;
select pg_temp.sell('latte', 1); select ingredient_usage_apply_all();
select pg_temp.ok(exists (select 1 from ingredient_usage where deduct and applied_at is null) and exists (select 1 from system_event_logs where source = 'costing.usage' and action = 'apply'), 'ตัดยอดล้ม การขายยังสำเร็จและมีบันทึกข้อผิดพลาด');
alter table ingredient_movements drop constraint test_break;
select pg_temp.ok(ingredient_usage_apply_all() > 0, 'รอบถัดไปตัดของที่ค้างให้เอง');

select pass('ขายแล้วตัดยอด แก้วสุดท้าย ใช้เอง และของเสียเป็นบาท');
select * from finish();
rollback;
