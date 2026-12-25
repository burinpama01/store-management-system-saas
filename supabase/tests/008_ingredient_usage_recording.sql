-- ทดสอบการจดใช้วัตถุดิบ (migration 20270103120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

create temp table t(k text primary key, id uuid not null default gen_random_uuid()) on commit drop;
insert into t(k) select unnest(array[
  'org','store','cat','sup','st_bar','st_kit','latte','rice','beer','pass','plan',
  'g_type','hot','iced','blend','g_top','whip',
  'milk','bean','pcup','hlid','cup','flat','dome','straw','egg']);
create function pg_temp.i(p text) returns uuid language sql as $$ select id from t where k = p $$;
create function pg_temp.opt(variadic p text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('option', jsonb_build_object('id', pg_temp.i(x), 'name', x))), '[]') from unnest(p) x $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; raise notice 'ok: %', p_msg; end $$;
-- ยอดใช้สุทธิของรายการ เช่น 'bean=18.0000 cup=1.0000'
create function pg_temp.net(p_item uuid, p_kind text default null) returns text language sql as $$
  select coalesce(string_agg(k || '=' || trim_scale(q), ' ' order by k), '') from (
    select t.k, sum(u.qty) q from ingredient_usage u join t on t.id = u.ingredient_id
     where u.order_item_id = p_item and (p_kind is null or (p_kind = 'waste') = (u.kind = 'waste'))
     group by t.k having sum(u.qty) <> 0) x $$;
create function pg_temp.ord(p_status text default 'open') returns uuid language sql as $$
  insert into orders(organization_id, store_id, order_number, status, paid_at)
  values (pg_temp.i('org'), pg_temp.i('store'), gen_random_uuid()::text, p_status, case when p_status = 'paid' then now() end) returning id $$;
create function pg_temp.item(p_order uuid, p_product text, p_mod jsonb default '[]', p_qty int default 1, p_unit int default 1) returns uuid language sql as $$
  insert into order_items(order_id, product_id, product_name, modifiers, quantity, unit_price, total_price, unit_quantity)
  values (p_order, pg_temp.i(p_product), p_product, p_mod, p_qty, 10, 10 * p_qty, p_unit) returning id $$;

insert into auth.users(id, email) values ('99990000-0000-0000-0000-000000000001', 'usage-staff@example.test'), ('99990000-0000-0000-0000-000000000002', 'usage-mgr@example.test'), ('99990000-0000-0000-0000-000000000003', 'usage-own@example.test');
insert into organizations(id, name, slug, owner_id) values (pg_temp.i('org'), 'T', 'usage-test-org', '99990000-0000-0000-0000-000000000003');
insert into stores(id, organization_id, name, slug) values (pg_temp.i('store'), pg_temp.i('org'), 'T', 'usage-test-store');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select u, pg_temp.i('org'), case when r = 'owner' then null else pg_temp.i('store') end, r, now()
  from (values ('99990000-0000-0000-0000-000000000001'::uuid,'staff'),('99990000-0000-0000-0000-000000000002'::uuid,'manager'),('99990000-0000-0000-0000-000000000003'::uuid,'owner')) v(u,r);
insert into kitchen_stations(id, organization_id, store_id, name, stock_side) values
  (pg_temp.i('st_bar'), pg_temp.i('org'), pg_temp.i('store'), 'บาร์', 'bar'),
  (pg_temp.i('st_kit'), pg_temp.i('org'), pg_temp.i('store'), 'ครัว', 'kitchen');
insert into categories(id, organization_id, store_id, name) values (pg_temp.i('cat'), pg_temp.i('org'), pg_temp.i('store'), 'c');
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id) values
  (pg_temp.i('latte'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'latte', 60, pg_temp.i('st_bar')),
  (pg_temp.i('rice'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'rice', 60, pg_temp.i('st_kit')),
  (pg_temp.i('beer'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'beer', 60, null),
  (pg_temp.i('pass'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'pass', 500, null);
select set_config('storeos.resale_rpc', 'on', true);
insert into suppliers(id, organization_id, store_id, name) values (pg_temp.i('sup'), pg_temp.i('org'), pg_temp.i('store'), 's');
update products set sourcing_mode = 'resale', supplier_id = pg_temp.i('sup') where id = pg_temp.i('beer');
insert into modifier_groups(id, product_id, name, selection_type, is_required, min_selections, max_selections) values
  (pg_temp.i('g_type'), pg_temp.i('latte'), 'ประเภท', 'single', true, 1, 1),
  (pg_temp.i('g_top'), pg_temp.i('latte'), 'ท็อปปิ้ง', 'multiple', false, 0, 3);
insert into modifier_options(id, modifier_group_id, name, price_adjustment, is_default, sort_order) values
  (pg_temp.i('hot'), pg_temp.i('g_type'), 'ร้อน', 0, false, 0),
  (pg_temp.i('iced'), pg_temp.i('g_type'), 'เย็น', 5, true, 1),
  (pg_temp.i('blend'), pg_temp.i('g_type'), 'ปั่น', 10, false, 2),
  (pg_temp.i('whip'), pg_temp.i('g_top'), 'วิปครีม', 10, false, 0);
insert into ingredients(id, organization_id, store_id, name, purchase_unit, usage_unit, usage_per_purchase, purchase_price, yield_pct)
select t.id, pg_temp.i('org'), pg_temp.i('store'), k, 'แถว', 'ใบ', 50, 50, case when k = 'egg' then 80 else 100 end
  from t where k in ('milk','bean','pcup','hlid','cup','flat','dome','straw','egg');
insert into recipe_lines(organization_id, store_id, product_id, modifier_option_id, ingredient_id, quantity, replaces_ingredient_id)
select pg_temp.i('org'), pg_temp.i('store'), pg_temp.i(p), pg_temp.i(o), pg_temp.i(g), q, pg_temp.i(r)
  from (values ('latte', null, 'milk', 150, null), ('latte', null, 'bean', 18, null),
    ('latte','hot','pcup',1,null), ('latte','hot','hlid',1,null),
    ('latte','iced','cup',1,null), ('latte','iced','flat',1,null), ('latte','iced','straw',1,null),
    ('latte','blend','cup',1,null), ('latte','blend','dome',1,null), ('latte','blend','straw',1,null),
    ('latte','whip','dome',1,'flat'),
    ('rice',null,'milk',30,null), ('rice',null,'egg',2,null), ('beer',null,'cup',1,null), ('pass',null,'milk',150,null)) v(p,o,g,q,r);
insert into prepaid_pass_plans(id, organization_id, store_id, sale_product_id, name, credits, price, terms)
values (pg_temp.i('plan'), pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('pass'), 'p', 10, 500, repeat('เงื่อนไข ', 10));

do $$
declare o uuid; o2 uuid; x uuid; y uuid; n bigint; r jsonb;
begin
  -- ปิดสวิตช์ = ไม่จด
  x := pg_temp.item(pg_temp.ord(), 'latte', pg_temp.opt('iced'));
  perform pg_temp.ok(pg_temp.net(x) = '', 'off ไม่จดอะไร');
  update stores set recipe_stock_mode = 'record', recipe_usage_started_at = now() where id = pg_temp.i('store');
  update order_items set quantity = 3 where id = x;
  perform pg_temp.ok(pg_temp.net(x) = '', 'บิลก่อนเปิดสวิตช์ แก้จำนวนทีหลังไม่จดครึ่ง ๆ');

  -- แก้วกับฝา: ฝา 1 ฝาเสมอ
  o := pg_temp.ord();
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('hot'))) = 'bean=18 hlid=1 milk=150 pcup=1', 'ร้อน');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('hot','whip'))) = 'bean=18 hlid=1 milk=150 pcup=1', 'ร้อน+วิป ใช้ฝาร้อนเดิม');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('iced'))) = 'bean=18 cup=1 flat=1 milk=150 straw=1', 'เย็น');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('iced','whip'))) = 'bean=18 cup=1 dome=1 milk=150 straw=1', 'เย็น+วิป ฝาโดมแทนฝาเรียบ');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('blend'))) = 'bean=18 cup=1 dome=1 milk=150 straw=1', 'ปั่น');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('blend','whip'))) = 'bean=18 cup=1 dome=1 milk=150 straw=1', 'ปั่น+วิป ฝาโดม 1');
  -- ต้นทุนใช้กติกาเดียวกัน: เย็น+วิป = 171 หน่วย × 1 บาท
  perform pg_temp.ok((select unit_cost from order_item_costs c join order_items oi on oi.id = c.order_item_id
                       where oi.order_id = o and oi.modifiers = pg_temp.opt('iced','whip')) = 171, 'ต้นทุนไม่คิดฝาสองฝา');
  -- แทนต่อกันเป็นทอด และหลายตัวเลือกแทนของเดิมด้วยของเดียวกัน
  update recipe_lines set replaces_ingredient_id = pg_temp.i('hlid')
   where modifier_option_id in (pg_temp.i('iced'), pg_temp.i('blend')) and ingredient_id in (pg_temp.i('flat'), pg_temp.i('dome'));
  insert into recipe_lines(organization_id, store_id, product_id, ingredient_id, quantity)
  values (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('latte'), pg_temp.i('hlid'), 1);
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('iced','whip'))) = 'bean=18 cup=1 dome=1 milk=150 straw=1', 'ฝาร้อน→เรียบ→โดม');
  update recipe_lines set replaces_ingredient_id = pg_temp.i('hlid') where modifier_option_id = pg_temp.i('whip');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'latte',pg_temp.opt('blend','whip'))) = 'bean=18 cup=1 dome=1 milk=150 straw=1', 'แทนของเดียวกันซ้ำ นับครั้งเดียว');
  update recipe_lines set replaces_ingredient_id = pg_temp.i('flat') where modifier_option_id = pg_temp.i('whip');
  update recipe_lines set replaces_ingredient_id = null where modifier_option_id in (pg_temp.i('iced'), pg_temp.i('blend'));
  delete from recipe_lines where product_id = pg_temp.i('latte') and modifier_option_id is null and ingredient_id = pg_temp.i('hlid');

  -- ฝั่ง, yield, จำนวน × หน่วยขาย
  x := pg_temp.item(o, 'rice', '[]', 2, 3);
  perform pg_temp.ok(pg_temp.net(x) = 'egg=15 milk=180', 'จำนวน × หน่วยขาย ÷ yield');
  perform pg_temp.ok((select bool_and(side = 'kitchen') from ingredient_usage where order_item_id = x), 'ข้าวไข่ข้นตัดฝั่งครัว');
  perform pg_temp.ok(not exists (select 1 from ingredient_usage where order_id = o and product_id = pg_temp.i('latte') and side <> 'bar'), 'ลาเต้ฝั่งบาร์');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'beer')) = '', 'สินค้าซื้อมาขายไม่จด');
  perform pg_temp.ok(pg_temp.net(pg_temp.item(o,'pass')) = '', 'วันขายแพ็กไม่จด');

  -- เดลิเวอรี: จับคู่ชื่อ / ใช้ค่าเริ่มต้นแล้วติดป้ายประมาณ
  x := pg_temp.item(o, 'latte', '[{"option":{"name":" ปั่น "}}]');
  perform pg_temp.ok(pg_temp.net(x) = 'bean=18 cup=1 dome=1 milk=150 straw=1' and (select not bool_or(is_estimated) from ingredient_usage where order_item_id = x), 'เดลิเวอรีจับคู่ชื่อ');
  x := pg_temp.item(o, 'latte', '[{"option":{"name":"ไม่รู้จัก"}}]');
  perform pg_temp.ok(pg_temp.net(x) = 'bean=18 cup=1 flat=1 milk=150 straw=1' and (select bool_and(is_estimated) from ingredient_usage where order_item_id = x), 'ไม่ตรงใช้ค่าเริ่มต้น + ประมาณ');
  x := pg_temp.item(o, 'latte', '"ขยะ"');
  perform pg_temp.ok(x is not null, 'modifiers รูปแปลกไม่ทำให้ขายล้ม');

  -- ลด/เพิ่มจำนวน ยกเลิกก่อนทำ ทำซ้ำ
  x := pg_temp.item(o, 'latte', pg_temp.opt('iced'), 3);
  update order_items set quantity = 2 where id = x;
  perform pg_temp.ok(pg_temp.net(x) = 'bean=36 cup=2 flat=2 milk=300 straw=2', 'ลดจำนวน 3→2');
  update order_items set quantity = 5 where id = x;
  perform pg_temp.ok(pg_temp.net(x) = 'bean=90 cup=5 flat=5 milk=750 straw=5', 'เพิ่มจำนวน 2→5');
  update order_items set voided = true where id = x;
  update order_items set voided = true where id = x;
  update orders set status = 'cancelled' where id = o;
  perform pg_temp.ok(pg_temp.net(x) = '', 'ยกเลิกก่อนทำคืนครบ ซ้ำแล้วไม่คืนเกิน');
  perform pg_temp.ok((select coalesce(sum(qty), 0) from ingredient_usage where order_id = o) = 0, 'ยกเลิกทั้งบิลคืนครบทุกรายการ');

  -- ทำแล้ว = ของเสีย
  o := pg_temp.ord(); x := pg_temp.item(o, 'latte', pg_temp.opt('hot'));
  update order_items set fulfillment_status = 'preparing' where id = x;
  update order_items set voided = true where id = x;
  update orders set status = 'cancelled' where id = o;
  perform pg_temp.ok(pg_temp.net(x, 'use') = '' and pg_temp.net(x, 'waste') = 'bean=18 hlid=1 milk=150 pcup=1', 'ครัวเริ่มทำแล้ว = ของเสีย ไม่ซ้ำ');
  perform pg_temp.ok((select bool_and(basis = 'kitchen') from ingredient_usage where order_item_id = x and kind = 'waste'), 'ที่มา = ครัว');
  o := pg_temp.ord('paid'); x := pg_temp.item(o, 'latte', pg_temp.opt('hot'));
  update orders set status = 'voided' where id = o;
  perform pg_temp.ok((select bool_and(basis = 'paid') from ingredient_usage where order_item_id = x and kind = 'waste') and pg_temp.net(x,'waste') <> '', 'จ่ายแล้วยกเลิก = ของเสีย ที่มา = paid');

  -- รวมบิลโต๊ะ: ย้ายรายการ + บิลเดิม cancelled พร้อม merged_into
  o := pg_temp.ord(); o2 := pg_temp.ord(); x := pg_temp.item(o, 'latte', pg_temp.opt('iced'));
  select count(*) into n from ingredient_usage;
  update order_items set order_id = o2 where id = x;
  update orders set status = 'cancelled', merged_into_order_id = o2 where id = o;
  perform pg_temp.ok((select count(*) from ingredient_usage) = n, 'รวมบิลไม่จดเพิ่มและไม่คืน');
  update orders set status = 'cancelled' where id = o2;
  perform pg_temp.ok(pg_temp.net(x) = '', 'ยกเลิกบิลรวมคืนครั้งเดียว');

  -- ลบบิลซ้ำ (cascade)
  o := pg_temp.ord(); x := pg_temp.item(o, 'rice');
  delete from orders where id = o;
  perform pg_temp.ok(pg_temp.net(x) = '', 'ลบบิลคืนครบ');

  -- แก้สูตรทีหลังบิลเก่าไม่เปลี่ยน + ปิดสวิตช์แล้วยังคืนของที่เคยจด
  o := pg_temp.ord(); x := pg_temp.item(o, 'rice'); y := pg_temp.item(o, 'latte', pg_temp.opt('iced'));
  update recipe_lines set quantity = 99 where product_id = pg_temp.i('rice') and ingredient_id = pg_temp.i('milk');
  perform pg_temp.ok(pg_temp.net(x) = 'egg=2.5 milk=30', 'แก้สูตรไม่กระทบบิลเก่า');
  update stores set recipe_stock_mode = 'off' where id = pg_temp.i('store');
  update order_items set voided = true where id = x;
  perform pg_temp.ok(pg_temp.net(x) = '', 'ปิดสวิตช์แล้วยังคืนให้ครบ');

  -- เอาออกจากสูตรแล้วก็ยังลบวัตถุดิบที่มีประวัติการใช้ไม่ได้
  begin
    delete from recipe_lines where ingredient_id = pg_temp.i('egg');
    delete from ingredients where id = pg_temp.i('egg');
    perform pg_temp.ok(false, 'ลบวัตถุดิบที่มีประวัติได้');
  exception when foreign_key_violation then
    raise notice 'ok: ลบวัตถุดิบที่มีประวัติการใช้ไม่ได้';
  end;

  -- ไม่แตะยอดคลัง
  perform pg_temp.ok(not exists (select 1 from ingredient_stock where store_id = pg_temp.i('store'))
                 and not exists (select 1 from ingredient_movements where store_id = pg_temp.i('store')), 'ไม่แตะยอดคลังเลย');

  -- รายงาน
  perform set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-000000000003","role":"authenticated"}', true);
  r := ingredient_usage_report(pg_temp.i('store'), now() - interval '1 hour', now() + interval '1 hour');
  perform pg_temp.ok((r->>'recordedItems')::int = 1 and (r->>'soldItems')::int = 2, 'รายงาน: ขาย/จด (บิลก่อนเปิดสวิตช์นับเป็นตกหล่น) ' || (r->>'soldItems'));
  perform pg_temp.ok((select (e->>'bar')::numeric from jsonb_array_elements(r->'ingredients') e where e->>'name' = 'cup') = 1, 'รายงาน: แก้วฝั่งบาร์ 1');
  perform pg_temp.ok((select (e->>'wastePaid')::numeric from jsonb_array_elements(r->'ingredients') e where e->>'name' = 'pcup') = 1, 'รายงาน: ของเสียหลังจ่าย');

  -- การจดล้มต้องไม่ทำให้ขายล้ม และต้องมี log
  update stores set recipe_stock_mode = 'record' where id = pg_temp.i('store');
  alter table ingredient_usage add constraint boom check (qty < 0) not valid;
  x := pg_temp.item(pg_temp.ord(), 'rice');
  perform pg_temp.ok(x is not null and pg_temp.net(x) = '', 'จดล้ม บิลยังขายได้');
  perform pg_temp.ok(exists (select 1 from system_event_logs where source = 'costing.usage' and store_id = pg_temp.i('store')), 'จดล้มมี log');
end $$;

-- สิทธิ์: พนักงานอ่านไม่ได้ เขียนตรงไม่ได้ เปิดสวิตช์ไม่ได้
do $$
begin
  perform pg_temp.ok(not has_table_privilege('authenticated', 'ingredient_usage', 'insert')
                 and not has_table_privilege('authenticated', 'ingredient_usage', 'delete')
                 and not has_table_privilege('anon', 'ingredient_usage', 'select'), 'ผู้ใช้เขียนสมุดตรงไม่ได้');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ingredient_usage_reverse(uuid,numeric,text)', 'execute'), 'เรียกกลับรายการตรงไม่ได้');
end $$;
grant select on t to authenticated;
create function pg_temp.try_report(p uuid) returns text language plpgsql as $$
begin return ingredient_usage_report(p, now() - interval '1 hour', now() + interval '1 hour')->>'soldItems'; exception when others then return 'denied: ' || sqlerrm; end $$;
create function pg_temp.try_mode() returns text language plpgsql as $$
begin return recipe_usage_set_mode((select id from t where k='store'), 'off'); exception when others then return 'denied: ' || sqlerrm; end $$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-000000000001","role":"authenticated"}', true);
do $$ begin
  perform pg_temp.ok((select count(*) from ingredient_usage) = 0, 'พนักงานไม่เห็นการใช้');
  perform pg_temp.ok(pg_temp.try_mode() like 'denied%', 'พนักงานเปิด/ปิดไม่ได้');
  perform pg_temp.ok(pg_temp.try_report((select id from t where k='store')) like 'denied%', 'พนักงานเปิดรายงานไม่ได้');
end $$;
select set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-000000000002","role":"authenticated"}', true);
do $$ declare n int; begin
  perform pg_temp.ok((select count(*) from ingredient_usage) > 0, 'ผู้จัดการเห็นการใช้');
  perform pg_temp.ok(pg_temp.try_mode() like 'denied%', 'ผู้จัดการเปิด/ปิดไม่ได้');
  perform pg_temp.ok(pg_temp.try_report((select id from t where k='store')) not like 'denied%', 'ผู้จัดการเปิดรายงานได้');
  perform pg_temp.ok(pg_temp.try_report('cccccccc-0000-0000-0000-000000000001') like 'denied%', 'เปิดรายงานร้านอื่นไม่ได้');
  -- บันทึกสูตรผ่าน RPC + โค้ดเก่าส่ง 3 ค่า
  n := costing_save_option_lines((select id from t where k='whip'),
    jsonb_build_array(jsonb_build_object('ingredientId', (select id from t where k='dome'), 'quantity', 1, 'replacesIngredientId', (select id from t where k='flat'))), false, false);
  perform pg_temp.ok(n = 1 and exists (select 1 from recipe_lines where modifier_option_id = (select id from t where k='whip') and replaces_ingredient_id = (select id from t where k='flat')), 'บันทึกใช้แทนผ่าน RPC');
  n := costing_save_option_lines(p_option_id => (select id from t where k='whip'), p_lines => '[]'::jsonb, p_apply_same_name => false);
  perform pg_temp.ok(n = 1, 'โค้ดเก่า 3 ค่ายังเรียกได้');
end $$;
select set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-000000000003","role":"authenticated"}', true);
do $$ begin perform pg_temp.ok(pg_temp.try_mode() = 'off', 'เจ้าของปิดได้ ' || pg_temp.try_mode()); end $$;
reset role;

-- merge: เมนูอื่นได้เฉพาะบรรทัดใหม่ สูตรเดิมอยู่ครบ
do $$
declare p2 uuid; g2 uuid; o2 uuid;
begin
  insert into products(organization_id, store_id, category_id, name, base_price) values (pg_temp.i('org'), pg_temp.i('store'), pg_temp.i('cat'), 'mocha', 60) returning id into p2;
  insert into modifier_groups(product_id, name, selection_type) values (p2, 'ประเภท', 'single') returning id into g2;
  insert into modifier_options(modifier_group_id, name) values (g2, 'เย็น') returning id into o2;
  insert into recipe_lines(organization_id, store_id, product_id, modifier_option_id, ingredient_id, quantity)
  values (pg_temp.i('org'), pg_temp.i('store'), p2, o2, pg_temp.i('straw'), 7);
  delete from recipe_lines where modifier_option_id = pg_temp.i('iced') and ingredient_id = pg_temp.i('cup');
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-000000000002","role":"authenticated"}', true);
  perform costing_save_option_lines(pg_temp.i('iced'), jsonb_build_array(
    jsonb_build_object('ingredientId', pg_temp.i('straw'), 'quantity', 1),
    jsonb_build_object('ingredientId', pg_temp.i('flat'), 'quantity', 1),
    jsonb_build_object('ingredientId', pg_temp.i('cup'), 'quantity', 1)), true, true);
  reset role;
  perform pg_temp.ok((select string_agg(t.k || trim_scale(rl.quantity), ' ' order by t.k) from recipe_lines rl join t on t.id = rl.ingredient_id
                       where rl.modifier_option_id = o2) = 'cup1 straw7', 'merge เติมเฉพาะแก้วที่เพิ่ม ไม่ทับของเดิม');
end $$;
-- ลบทั้งร้านยังทำได้ (ประวัติไปพร้อมร้าน)
delete from order_items where product_id in (select id from products where store_id = pg_temp.i('store'));
delete from stores where id = pg_temp.i('store');
do $$ begin perform pg_temp.ok(not exists (select 1 from ingredient_usage where store_id = pg_temp.i('store')), 'ลบร้านได้'); end $$;
select pass('จดการใช้วัตถุดิบถูกทุกกรณี');
select * from finish();
rollback;
