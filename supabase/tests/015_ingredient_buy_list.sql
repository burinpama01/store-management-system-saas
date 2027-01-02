-- ทดสอบรายการออกไปซื้อในเช็กลิสต์ (migration 20270111120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

create temp table t(k text primary key, id uuid not null default gen_random_uuid()) on commit drop;
insert into t(k) select unnest(array['org','orgx','store','store2','storex','cat','sbar','skit','drink','food','ice','milk','egg','cup','other','tbar','tkit','tclose',
  'owner','admin','manager','staff','staff2','outsider','r1','r2','r3','r4','r5','r6','r7','ord1','ord2','rec1','sup']);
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
-- โหลดหน้ารายการซื้อเหมือนพนักงานเปิดใหม่ (ข้ามช่วงพัก 20 วินาที)
create function pg_temp.sheet(p_store text default 'store') returns jsonb language plpgsql as $$
begin
  update ingredient_alert_settings set buy_refreshed_at = '-infinity' where store_id = pg_temp.i(p_store);
  return ingredient_buy_sheet(pg_temp.i(p_store));
end $$;
create function pg_temp.names(p jsonb) returns text language sql as $$ select coalesce(string_agg(x->>'name', ',' order by x->>'name'), '') from jsonb_array_elements(p) x $$;
create function pg_temp.item(p_name text) returns jsonb language sql as $$ select x from jsonb_array_elements(pg_temp.sheet()->'items') x where x->>'name' = p_name $$;
create function pg_temp.hand(p_ing text) returns numeric language sql as $$ select on_hand from ingredient_stock where ingredient_id = pg_temp.i(p_ing) $$;
create function pg_temp.set_stock(p_ing text, p_qty numeric) returns void language sql as $$
  select inventory_set_balance(pg_temp.i(p_ing), case when exists (select 1 from ingredient_movements where ingredient_id = pg_temp.i(p_ing)) then 'manual_adjust' else 'opening' end, p_qty, 'ตั้งยอดทดสอบ', null) $$;
-- now() หยุดนิ่งทั้งไฟล์: เลื่อนการตั้งยอดและบิลเดิมให้เก่าลงแทนการรอเวลา
create function pg_temp.age() returns void language plpgsql as $$
begin
  alter table ingredient_movements disable trigger ingredient_movements_no_update;
  update ingredient_movements set created_at = created_at - interval '1 minute' where store_id = pg_temp.i('store');
  alter table ingredient_movements enable trigger ingredient_movements_no_update;
  update purchase_bills set posted_at = posted_at - interval '1 minute' where store_id = pg_temp.i('store');
end $$;
-- บิล 1 บรรทัดต่อของ: qty เป็นหน่วยซื้อ
create function pg_temp.bill(p_lines jsonb, p_total numeric, p_pay text default 'unpaid') returns jsonb language sql as $$
  select jsonb_build_object('supplierName', 'ร้านใกล้ ๆ', 'billDate', current_date, 'evidenceKind', 'receipt', 'discount', 0, 'vatAmount', 0, 'total', p_total,
    'paymentStatus', case when p_pay = 'unpaid' then 'unpaid' else 'paid' end, 'paymentMethod', nullif(p_pay, 'unpaid'), 'source', 'manual', 'imageIds', '[]'::jsonb,
    'lines', (select jsonb_agg(jsonb_build_object('ingredientId', pg_temp.i(l->>'k'), 'rawName', l->>'k', 'qty', l->'qty', 'unitPrice', round((l->>'baht')::numeric / (l->>'qty')::numeric, 4), 'lineTotal', l->'baht', 'billQty', l->'qty', 'packSize', 1)) from jsonb_array_elements(p_lines) l)) $$;
create function pg_temp.buy(p_names text[], p_lines jsonb, p_total numeric, p_req text) returns jsonb language sql as $$
  select ingredient_buy_submit(pg_temp.i('store'), pg_temp.bill(p_lines, p_total),
    (select array_agg(b.id) from ingredient_buy_items b join ingredients i on i.id = b.ingredient_id where i.name = any(p_names) and b.status = 'open'), pg_temp.i(p_req)) $$;

insert into auth.users(id, email) select id, k || '@buy.test' from t where k in ('owner','admin','manager','staff','staff2','outsider');
insert into organizations(id, name, slug, owner_id) values (pg_temp.i('org'), 'o', 'buy-' || pg_temp.i('org'), pg_temp.i('owner')), (pg_temp.i('orgx'), 'x', 'buyx-' || pg_temp.i('orgx'), pg_temp.i('outsider'));
insert into subscriptions(organization_id, plan, status) values (pg_temp.i('org'), 'enterprise', 'active'), (pg_temp.i('orgx'), 'enterprise', 'active')
  on conflict (organization_id) do update set plan = excluded.plan, status = excluded.status;
insert into stores(id, organization_id, name, slug, timezone) values (pg_temp.i('store'), pg_temp.i('org'), 's', 'buy-' || pg_temp.i('store'), 'Asia/Bangkok'),
  (pg_temp.i('store2'), pg_temp.i('org'), 's2', 'buy-' || pg_temp.i('store2'), 'Asia/Bangkok'), (pg_temp.i('storex'), pg_temp.i('orgx'), 'sx', 'buy-' || pg_temp.i('storex'), 'Asia/Bangkok');
insert into memberships(user_id, organization_id, store_id, role, joined_at) values
  (pg_temp.i('owner'), pg_temp.i('org'), null, 'owner', now()), (pg_temp.i('admin'), pg_temp.i('org'), null, 'admin', now()), (pg_temp.i('manager'), pg_temp.i('org'), pg_temp.i('store'), 'manager', now()),
  (pg_temp.i('staff'), pg_temp.i('org'), pg_temp.i('store'), 'staff', now()), (pg_temp.i('staff2'), pg_temp.i('org'), pg_temp.i('store'), 'staff', now()), (pg_temp.i('outsider'), pg_temp.i('orgx'), null, 'owner', now());
insert into kitchen_stations(id, organization_id, store_id, name, stock_side) values (pg_temp.i('sbar'), pg_temp.i('org'), pg_temp.i('store'), 'บาร์', 'bar'), (pg_temp.i('skit'), pg_temp.i('org'), pg_temp.i('store'), 'ครัว', 'kitchen');
insert into categories(id, organization_id, store_id, name) values (pg_temp.i('cat'), pg_temp.i('org'), pg_temp.i('store'), 'c');
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id) values
  (pg_temp.i('drink'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'เครื่องดื่ม', 35, pg_temp.i('sbar')), (pg_temp.i('food'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'อาหาร', 60, pg_temp.i('skit'));
insert into suppliers(id, organization_id, store_id, name) values (pg_temp.i('sup'), pg_temp.i('org'), pg_temp.i('store'), 'ร้านส่ง');
insert into ingredients(id, organization_id, store_id, name, purchase_unit, usage_unit, usage_per_purchase, purchase_price, reorder_point, count_frequency, buy_source, backup_nearby, backup_lot_qty, backup_note)
select pg_temp.i(k), pg_temp.i('org'), pg_temp.i(s), n, pu, uu, per, 10, mn, 'daily', src, bk, bl, note from (values
  ('ice','store','น้ำแข็ง','ถุง','กรัม',1000,2000,'nearby',false,null::numeric,null), ('milk','store','นม','ลิตร','มล.',1000,2000,'nearby',false,null,null), ('egg','store','ไข่','แผง','ฟอง',30,30,'nearby',false,null,null),
  ('cup','store','แก้วสกรีน','แถว','ใบ',50,200,'supplier',true,50,'แปะสติกเกอร์'), ('other','store2','ของสาขาสอง','แพ็ก','ชิ้น',10,10,'nearby',false,null,null)) v(k,s,n,pu,uu,per,mn,src,bk,bl,note);
insert into recipe_lines(organization_id, store_id, product_id, ingredient_id, quantity) select pg_temp.i('org'), pg_temp.i('store'), pg_temp.i(p), pg_temp.i(g), q from (values
  ('drink','ice',100), ('drink','milk',100), ('drink','cup',1), ('food','milk',50), ('food','egg',1)) v(p,g,q);
insert into ops_checklist_templates(id, organization_id, store_id, name, area, phase, days_of_week, sort_order) values
  (pg_temp.i('tbar'), pg_temp.i('org'), pg_temp.i('store'), 'เปิดบาร์', 'บาร์น้ำ', 'open', '{0,1,2,3,4,5,6}', 1), (pg_temp.i('tkit'), pg_temp.i('org'), pg_temp.i('store'), 'เปิดร้าน', 'ครัว', 'open', '{0,1,2,3,4,5,6}', 2),
  (pg_temp.i('tclose'), pg_temp.i('org'), pg_temp.i('store'), 'ปิดบาร์', 'บาร์น้ำ', 'close', '{0,1,2,3,4,5,6}', 0);
-- ขายวันละ 20 แก้ว 10 วัน ให้มีอัตราใช้ต่อวัน (แก้วที่สั่งไว้จะหมดก่อนของมา)
with o as (insert into orders(organization_id, store_id, order_number, status, paid_at, created_at) select pg_temp.i('org'), pg_temp.i('store'), gen_random_uuid()::text, 'paid', now(), now() - d * interval '1 day' from generate_series(1, 10) d returning id)
insert into order_items(order_id, product_id, product_name, modifiers, quantity, unit_price, total_price, unit_quantity) select id, pg_temp.i('drink'), 'เครื่องดื่ม', '[]', 20, 35, 700, 1 from o;

-- 1) สวิตช์ -------------------------------------------------------------
select pg_temp.ok(not exists (select 1 from ingredient_alert_settings where buy_list_enabled), 'ปิดไว้ทุกร้าน');
select pg_temp.as_user('staff');
select pg_temp.ok((ingredient_buy_sheet(pg_temp.i('store'))->>'enabled')::boolean = false, 'ยังไม่เปิด พนักงานไม่เห็นรายการ');
select pg_temp.fails($q$select ingredient_buy_configure(pg_temp.i('store'), true, 'bar', null, null)$q$, 'count_forbidden', 'พนักงานเปิดไม่ได้');
select pg_temp.as_user('manager');
select pg_temp.fails($q$select ingredient_buy_configure(pg_temp.i('store'), true, 'bar', null, null)$q$, 'count_forbidden', 'ผู้จัดการเปิดไม่ได้');
select pg_temp.as_user('admin');
select pg_temp.fails($q$select ingredient_buy_configure(pg_temp.i('store'), true, 'bar', null, null)$q$, 'count_inventory_disabled', 'คลังปิด เปิดไม่ได้');
update stores set inventory_enabled = true where id in (pg_temp.i('store'), pg_temp.i('store2'), pg_temp.i('storex'));
select pg_temp.fails($q$select ingredient_buy_configure(pg_temp.i('store'), true, 'bar', null, null)$q$, 'buy_ops_disabled', 'เช็กลิสต์ปิด เปิดไม่ได้');
update stores set operations_enabled = true where id = pg_temp.i('store');
select pg_temp.as_user('owner');
select pg_temp.set_stock('ice', 0), pg_temp.set_stock('milk', 1500), pg_temp.set_stock('egg', 10), pg_temp.set_stock('cup', 500);
select ingredient_buy_configure(pg_temp.i('store'), true, 'bar', null, null);
select pg_temp.as_user('outsider');
select pg_temp.fails($q$select ingredient_buy_sheet(pg_temp.i('store'))$q$, 'count_forbidden', 'ร้านอื่นอ่านไม่ได้');
select pg_temp.fails($q$select ingredient_buy_configure(pg_temp.i('store'), false, 'bar', null, null)$q$, 'count_forbidden', 'ร้านอื่นตั้งค่าไม่ได้');

-- 2) รายการขึ้นถูกฝั่ง จำนวนถูก -----------------------------------------
select pg_temp.as_user('staff');
select pg_temp.ok(pg_temp.names(pg_temp.sheet()->'items') = 'นม,น้ำแข็ง,ไข่', 'ขึ้นเฉพาะของที่ซื้อใกล้ร้านและถึงขั้นต่ำ ไม่มีของที่สั่งร้านส่งหรือของสาขาอื่น');
select pg_temp.ok((pg_temp.item('นม')->>'qty')::numeric = 3000 and (pg_temp.item('น้ำแข็ง')->>'qty')::numeric = 4000 and (pg_temp.item('ไข่')->>'qty')::numeric = 60, 'เติมให้ถึง 2 เท่าของขั้นต่ำ ปัดขึ้นเป็นหน่วยซื้อ');
select pg_temp.ok(pg_temp.item('น้ำแข็ง')->>'side' = 'bar' and pg_temp.item('ไข่')->>'side' = 'kitchen', 'ของฝั่งเดียวขึ้นฝั่งนั้น');
select pg_temp.ok(pg_temp.item('นม')->>'side' = 'bar', 'ของใช้ทั้งสองฝั่งขึ้นฝั่งเดียวตามค่ากลางของร้าน');
select pg_temp.ok((pg_temp.item('นม')->>'templateId')::uuid = pg_temp.i('tbar') and (pg_temp.item('ไข่')->>'templateId')::uuid = pg_temp.i('tkit'), 'ไปอยู่ในเช็กลิสต์เปิดร้านของฝั่งนั้น ไม่ใช่ชุดปิดร้าน');
select pg_temp.ok(pg_temp.sheet()::text !~ 'price|cost|ราคา', 'ไม่มีราคาทุนในข้อมูลของพนักงาน');
update ingredients set buy_side = 'kitchen' where id = pg_temp.i('milk');
select pg_temp.ok(pg_temp.item('นม')->>'side' = 'kitchen', 'ตั้งฝั่งรายตัวได้');
update ingredients set buy_side = null where id = pg_temp.i('milk');
select pg_temp.as_user('admin');
select ingredient_buy_configure(pg_temp.i('store'), true, 'kitchen', null, pg_temp.i('tbar'));
select pg_temp.ok(pg_temp.item('นม')->>'side' = 'kitchen' and (pg_temp.item('นม')->>'templateId')::uuid = pg_temp.i('tbar'), 'เปลี่ยนค่ากลางและเลือกชุดเช็กลิสต์เองได้');
select pg_temp.fails($q$select ingredient_buy_configure(pg_temp.i('store2'), false, 'bar', pg_temp.i('tbar'), null)$q$, 'buy_invalid', 'เลือกเช็กลิสต์ของสาขาอื่นไม่ได้');
select ingredient_buy_configure(pg_temp.i('store'), true, 'bar', null, null);

-- 3) ค้างข้ามวัน ---------------------------------------------------------
select pg_temp.as_user('staff');
select pg_temp.ok((select count(*) from ingredient_buy_items where store_id = pg_temp.i('store') and status = 'open') = 3, 'โหลดกี่ครั้งก็มีรายการเดียวต่อของ');
update ingredient_buy_items set first_on = first_on - 1 where store_id = pg_temp.i('store') and status = 'open';
select pg_temp.as_user('owner'); select pg_temp.set_stock('milk', 500); select pg_temp.as_user('staff');
select pg_temp.ok((pg_temp.item('นม')->>'waitingDays')::int = 1 and (pg_temp.item('นม')->>'qty')::numeric = 4000 and (select count(*) from ingredient_buy_items where ingredient_id = pg_temp.i('milk')) = 1,
  'เมื่อวานไม่ได้ซื้อ: รายการเดิมยกมา บอกว่าค้าง 1 วัน และปรับจำนวนใหม่');
-- ยอดเก่าเกินรอบนับ: รายการที่ค้างไม่หายไปเอง
alter table ingredient_movements disable trigger ingredient_movements_no_update;
update ingredient_movements set created_at = created_at - interval '3 days' where ingredient_id = pg_temp.i('ice');
alter table ingredient_movements enable trigger ingredient_movements_no_update;
select pg_temp.ok(pg_temp.names(pg_temp.sheet()->'items') like '%น้ำแข็ง%', 'ยอดเก่าจนต้องนับใหม่ รายการค้างยังอยู่');
update ingredient_alert_settings set buy_refreshed_at = now() - interval '1 day' where store_id = pg_temp.i('store');
select pg_temp.ok(ingredient_buy_refresh_all() = 1 and ingredient_buy_refresh_all() = 0, 'ไม่มีใครเปิดดู ระบบคิดให้วันละครั้ง');

select pg_temp.age();
-- 4) ซื้อแล้ว -------------------------------------------------------------
select pg_temp.fails($q$select pg_temp.buy(array['นม'], '[{"k":"milk","qty":2,"baht":90},{"k":"egg","qty":1,"baht":10}]', 100, 'r1')$q$, 'buy_invalid', 'บิลมีของอื่นปนไม่ได้');
select pg_temp.fails($q$select pg_temp.buy(array['นม','ไข่'], '[{"k":"milk","qty":2,"baht":90}]', 90, 'r1')$q$, 'buy_invalid', 'ติ๊กแล้วต้องมีในบิลครบ');
select pg_temp.fails($q$select pg_temp.buy(array['นม'], '[{"k":"milk","qty":2,"baht":90}]', 95, 'r1')$q$, 'does not match', 'ยอดไม่ตรงใช้กติกาบิลเดิม');
select pg_temp.ok(pg_temp.item('นม') is not null and not exists (select 1 from purchase_bills where store_id = pg_temp.i('store')), 'พลาดแล้วไม่มีอะไรค้าง');
select pg_temp.ok((pg_temp.buy(array['นม','ไข่'], '[{"k":"milk","qty":4,"baht":60},{"k":"egg","qty":2,"baht":40}]', 100, 'r1')->>'status') = 'pending', 'พนักงานซื้อสองอย่างได้บิลเดียว รออนุมัติ');
select pg_temp.ok((ingredient_buy_submit(pg_temp.i('store'), pg_temp.bill('[{"k":"milk","qty":4,"baht":60}]', 60), array[gen_random_uuid()], pg_temp.i('r1'))->>'repeated')::boolean, 'กดซ้ำหลังเน็ตหลุด ได้บิลเดิม');
select pg_temp.ok((select count(*) from purchase_bills where store_id = pg_temp.i('store')) = 1 and pg_temp.hand('milk') = 500, 'มีบิลเดียว และยอดยังไม่เพิ่มก่อนอนุมัติ');
create temp table taken on commit drop as select id from ingredient_buy_items where ingredient_id = pg_temp.i('milk');
grant select on taken to authenticated;
select pg_temp.as_user('staff2');
select pg_temp.fails($q$select ingredient_buy_submit(pg_temp.i('store'), pg_temp.bill('[{"k":"milk","qty":4,"baht":60}]', 60), (select array_agg(id) from taken), pg_temp.i('r2'))$q$, 'buy_taken', 'อีกคนติ๊กของเดียวกันไม่ได้บิลที่สอง');
select pg_temp.ok(pg_temp.names(pg_temp.sheet()->'items') = 'น้ำแข็ง' and pg_temp.names(pg_temp.sheet()->'bought') = 'นม,ไข่', 'ทุกคนเห็นว่าซื้อแล้ว ไม่ขึ้นให้ซื้อซ้ำ');
select pg_temp.ok((select bool_and((x->>'boughtBy')::uuid = pg_temp.i('staff') and not (x->>'approved')::boolean) from jsonb_array_elements(pg_temp.sheet()->'bought') x), 'จำว่าใครซื้อ และบอกว่ารออนุมัติ');

-- 5) บิลไม่ผ่าน / ผ่าน / ยกเลิก --------------------------------------------
select pg_temp.as_user('manager');
select purchase_bill_reject((select id from purchase_bills where store_id = pg_temp.i('store')), 'ราคาผิด');
select pg_temp.ok((pg_temp.item('นม')->>'returned')::boolean and pg_temp.names(pg_temp.sheet()->'items') = 'นม,น้ำแข็ง,ไข่' and (pg_temp.item('นม')->>'waitingDays')::int = 1, 'บิลไม่ผ่าน รายการกลับมาพร้อมวันค้างเดิม');
select pg_temp.as_user('staff');
select pg_temp.age();
select pg_temp.buy(array['นม'], '[{"k":"milk","qty":1,"baht":30}]', 30, 'r3');
select pg_temp.ok((pg_temp.item('นม')->>'qty')::numeric = 3000, 'ซื้อมาไม่พอ ที่เหลือขึ้นใหม่โดยหักของที่รออนุมัติ');
select pg_temp.as_user('owner');
select purchase_bill_approve((select id from purchase_bills where store_id = pg_temp.i('store') and status = 'pending'));
select pg_temp.ok(pg_temp.hand('milk') = 1500, 'อนุมัติแล้วยอดเพิ่มครั้งเดียว');
select pg_temp.ok((select count(*) from ingredient_buy_items where ingredient_id = pg_temp.i('milk') and status = 'done') = 1 and (select (x->>'approved')::boolean from jsonb_array_elements(pg_temp.sheet()->'bought') x where x->>'name' = 'นม'), 'รายการเปลี่ยนเป็นผ่านแล้ว');
select purchase_bill_void((select id from purchase_bills where store_id = pg_temp.i('store') and status = 'posted'), 'ลงผิด');
select pg_temp.sheet() is not null;
select pg_temp.ok(pg_temp.hand('milk') = 500 and pg_temp.item('นม') is not null and (select count(*) from ingredient_buy_items where ingredient_id = pg_temp.i('milk') and status = 'open') = 1, 'ยกเลิกบิลที่ผ่านแล้ว ของยังขาดจึงขึ้นให้ซื้อใหม่รายการเดียว');

-- 6) เจ้าของซื้อเอง = เข้าเลย ----------------------------------------------
select pg_temp.ok((pg_temp.buy(array['น้ำแข็ง'], '[{"k":"ice","qty":5,"baht":50}]', 50, 'r4')->>'status') = 'posted' and pg_temp.hand('ice') = 5000, 'เจ้าของติ๊กเอง ยอดเข้าทันที');
select pg_temp.ok(pg_temp.names(pg_temp.sheet()->'items') = 'นม,ไข่', 'ของที่พอแล้วหายจากรายการ');

-- 7) ของหลักมาไม่ทัน → ซื้อเสริม → ของมาแล้วหายเอง ----------------------------
select pg_temp.set_stock('cup', 60), pg_temp.age();
select ingredient_order_create(pg_temp.i('store'), pg_temp.i('cup'), 1000, current_date + 8, 'supplier', null, pg_temp.i('ord1'));
select pg_temp.ok(pg_temp.item('แก้วสกรีน')->>'kind' = 'backup' and pg_temp.item('แก้วสกรีน')->>'note' = 'แปะสติกเกอร์' and mod((pg_temp.item('แก้วสกรีน')->>'qty')::numeric, 50) = 0, 'แก้วที่สั่งไว้มาไม่ทัน ขึ้นให้ซื้อใกล้ร้าน พร้อมสิ่งที่ต้องทำ');
select pg_temp.buy(array['แก้วสกรีน'], (select jsonb_build_array(jsonb_build_object('k', 'cup', 'qty', qty / 50, 'baht', 80)) from ingredient_buy_items where ingredient_id = pg_temp.i('cup') and status = 'open'), 80, 'r6');
select pg_temp.age();
select pg_temp.ok(pg_temp.item('แก้วสกรีน') is null and (select count(*) from ingredient_buy_items where ingredient_id = pg_temp.i('cup')) = 1, 'ซื้อเสริมครบแล้วไม่ขึ้นให้ซื้อซ้ำระหว่างรอของหลัก');
select pg_temp.set_stock('cup', 60), pg_temp.age();
select pg_temp.ok(pg_temp.item('แก้วสกรีน')->>'kind' = 'backup', 'ใช้ไปจนไม่พออีก ขึ้นให้ซื้อเสริมรอบใหม่');
select ingredient_order_receive(pg_temp.i('store'), (select id from ingredient_orders where store_id = pg_temp.i('store')), 1000, pg_temp.i('rec1'));
select pg_temp.sheet() is not null;
select pg_temp.ok(pg_temp.item('แก้วสกรีน') is null and (select count(*) from ingredient_buy_items where ingredient_id = pg_temp.i('cup') and status = 'gone') = 1, 'ของหลักมาแล้ว รายการซื้อเสริมหายไปเอง');
update ingredients set buy_source = 'supplier' where id = pg_temp.i('egg');
select pg_temp.ok(pg_temp.item('ไข่') is null, 'เปลี่ยนเป็นสั่งร้านส่ง รายการหายไป');

-- 8) สิทธิ์ตารางและปิด -------------------------------------------------------
set local role authenticated;
select pg_temp.fails($q$select count(*) from ingredient_buy_items$q$, 'permission denied', 'อ่านตารางตรง ๆ ไม่ได้');
select pg_temp.fails($q$select ingredient_buy_refresh(pg_temp.i('store'))$q$, 'permission denied', 'เรียกตัวคิดรายการเองไม่ได้');
reset role;
select ingredient_buy_configure(pg_temp.i('store'), false, 'bar', null, null);
select pg_temp.as_user('staff');
select pg_temp.ok((ingredient_buy_sheet(pg_temp.i('store'))->>'enabled')::boolean = false, 'ปิดแล้วพนักงานไม่เห็น');
select pg_temp.fails($q$select pg_temp.buy(array['นม'], '[{"k":"milk","qty":2,"baht":60}]', 60, 'r5')$q$, 'buy_list_off', 'ปิดแล้วส่งไม่ได้');
select pg_temp.as_user('owner');
select pg_temp.fails($q$select purchase_bill_post(pg_temp.i('store'), pg_temp.bill('[{"k":"milk","qty":1,"baht":30}]', 31))$q$, 'does not match', 'บิลซื้อปกติใช้กติกาเดิม');
select pg_temp.ok((purchase_bill_post(pg_temp.i('store'), pg_temp.bill('[{"k":"milk","qty":1,"baht":30}]', 30))->>'status') = 'posted' and pg_temp.hand('milk') = 1500, 'บิลซื้อปกติไม่กระทบ');
select pass('รายการออกไปซื้อ');
select * from finish();
rollback;
