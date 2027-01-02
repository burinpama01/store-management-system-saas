-- ทดสอบรายงานแยกบาร์กับครัว + บันทึกยกเลิกบิล/ลบบิลพัก/คนให้ส่วนลด (migration 20270112120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

-- 1 เจ้าของ · 2 แอดมิน · 3 ผู้จัดการ · 4 แคชเชียร์ · 5 พนักงาน · 6 เจ้าของร้านอื่น · 7 แคชเชียร์ที่ได้สิทธิ์ดูรายงาน
insert into auth.users(id, email) select ('99990000-0000-0000-0000-00000000060' || n)::uuid, 'side-' || n || '@example.test' from generate_series(1, 7) n;
insert into organizations(id, name, slug, owner_id) values
  ('99990000-0000-0000-0000-0000000006a0', 'T', 'side-test-org', '99990000-0000-0000-0000-000000000601'),
  ('99990000-0000-0000-0000-0000000006a9', 'X', 'side-test-org-x', '99990000-0000-0000-0000-000000000606');
insert into stores(id, organization_id, name, slug, timezone) values
  ('99990000-0000-0000-0000-0000000006b0', '99990000-0000-0000-0000-0000000006a0', 'T', 'side-test-store', 'Asia/Bangkok'),
  ('99990000-0000-0000-0000-0000000006b9', '99990000-0000-0000-0000-0000000006a9', 'X', 'side-test-store-x', 'Asia/Bangkok');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select u::uuid, o::uuid, s::uuid, r, now() from (values
  ('99990000-0000-0000-0000-000000000601', '99990000-0000-0000-0000-0000000006a0', null, 'owner'),
  ('99990000-0000-0000-0000-000000000602', '99990000-0000-0000-0000-0000000006a0', null, 'admin'),
  ('99990000-0000-0000-0000-000000000603', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'manager'),
  ('99990000-0000-0000-0000-000000000604', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'cashier'),
  ('99990000-0000-0000-0000-000000000605', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'staff'),
  ('99990000-0000-0000-0000-000000000606', '99990000-0000-0000-0000-0000000006a9', null, 'owner'),
  ('99990000-0000-0000-0000-000000000607', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'cashier')) v(u, o, s, r);
insert into subscriptions(organization_id, plan, status, current_period_end) values ('99990000-0000-0000-0000-0000000006a0', 'premium', 'active', now() + interval '30 days')
  on conflict (organization_id) do update set plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end;
insert into membership_permission_overrides(membership_id, organization_id, store_id, permission_key, granted, granted_by_user_id)
select id, organization_id, store_id, 'reports.view', true, '99990000-0000-0000-0000-000000000601' from memberships where user_id = '99990000-0000-0000-0000-000000000607';
-- สถานี: c1 บาร์ · c2 ครัว · c3 ยังไม่ตั้งฝั่ง
insert into kitchen_stations(id, organization_id, store_id, name, stock_side) values
  ('99990000-0000-0000-0000-0000000006c1', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'บาร์', 'bar'),
  ('99990000-0000-0000-0000-0000000006c2', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'ครัว', 'kitchen'),
  ('99990000-0000-0000-0000-0000000006c3', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'เคาน์เตอร์', null);
insert into categories(id, organization_id, store_id, name) values
  ('99990000-0000-0000-0000-0000000006d0', '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', 'ทั้งหมด');
-- เมนู: 1 กาแฟ(บาร์) 2 ข้าว(ครัว) 3 ขนม(ไม่มีสถานี) 4 ของที่ระลึก(สถานีไม่มีฝั่ง)
insert into products(id, organization_id, store_id, category_id, name, base_price, kitchen_station_id)
select ('99990000-0000-0000-0000-0000000006e' || n)::uuid, '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0',
       '99990000-0000-0000-0000-0000000006d0', nm, 50, st::uuid
  from (values (1, 'กาแฟ', '99990000-0000-0000-0000-0000000006c1'), (2, 'ข้าว', '99990000-0000-0000-0000-0000000006c2'),
               (3, 'ขนม', null), (4, 'ของที่ระลึก', '99990000-0000-0000-0000-0000000006c3')) v(n, nm, st);

create function pg_temp.act(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_n = 0 then '{"role":"service_role"}'
    else '{"sub":"99990000-0000-0000-0000-00000000060' || p_n || '","role":"authenticated"}' end, true) $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create function pg_temp.fails(p_sql text, p_code text, p_msg text) returns void language plpgsql as $$
declare v_err text := '(ผ่าน)';
begin
  begin execute p_sql; exception when others then v_err := sqlerrm || ' ' || sqlstate; end;
  if v_err not like '%' || p_code || '%' then raise exception 'FAIL: % — ได้ %', p_msg, v_err; end if;
end $$;
/* บิล: รายการ = [เมนู, จำนวน, ยอดบรรทัด, ต้นทุนต่อชิ้น|null] */
create function pg_temp.bill(p_no text, p_at timestamptz, p_total numeric, p_discount numeric, p_lines jsonb, p_status text default 'paid',
                             p_note text default null, p_discount_note text default null) returns uuid language plpgsql as $$
declare v_id uuid; v_item uuid; l jsonb;
begin
  insert into orders(organization_id, store_id, order_number, status, subtotal, discount, total, note, discount_note, cashier_id, created_at)
  values ('99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', p_no, 'open', 0, p_discount, p_total, p_note, p_discount_note,
          '99990000-0000-0000-0000-000000000604', p_at) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into order_items(order_id, product_id, product_name, quantity, unit_price, total_price)
    values (v_id, ('99990000-0000-0000-0000-0000000006e' || (l ->> 0))::uuid, 'เมนู ' || (l ->> 0), (l ->> 1)::int, 0, (l ->> 2)::numeric) returning id into v_item;
    delete from order_item_costs where order_item_id = v_item;
    if l ->> 3 is not null then
      insert into order_item_costs(order_item_id, order_id, organization_id, store_id, product_id, unit_cost)
      values (v_item, v_id, '99990000-0000-0000-0000-0000000006a0', '99990000-0000-0000-0000-0000000006b0', null, (l ->> 3)::numeric);
    end if;
  end loop;
  update orders set status = p_status, paid_at = case when p_status = 'paid' then p_at end where id = v_id;
  return v_id;
end $$;
create function pg_temp.side(p_json jsonb, p_side text, p_key text) returns numeric language sql as $$
  select (e ->> p_key)::numeric from jsonb_array_elements(p_json -> 'sides') e where e ->> 'side' = p_side $$;
create function pg_temp.sum_sides(p_json jsonb, p_key text) returns numeric language sql as $$
  select coalesce(sum((e ->> p_key)::numeric), 0) from jsonb_array_elements(p_json -> 'sides') e $$;
grant execute on all functions in schema pg_temp to authenticated;

do $$
declare
  s uuid := '99990000-0000-0000-0000-0000000006b0';
  o uuid := '99990000-0000-0000-0000-0000000006a0';
  d date := date '2026-06-15';
  at timestamptz := timestamptz '2026-06-15 12:00+07';
  r jsonb; old_bar numeric; old_kitchen numeric; v_id uuid; v_id2 uuid; v_ticket uuid; e pos_cancel_events%rowtype; n int; v_ins jsonb;
begin
  -- ---------------- ข้อมูลขาย: ทำในฐานะ server
  perform pg_temp.act(0);
  perform pg_temp.bill('S1', at, 100, 0, '[[1,2,100,10]]');                                   -- บาร์ล้วน
  perform pg_temp.bill('S2', at, 99.99, 0.01, '[[1,1,33.34,10],[2,1,33.33,12],[3,1,33.33,null]]'); -- ลดสตางค์เดียว + เมนูไม่มีสูตร/ไม่มีสถานี
  perform pg_temp.bill('S3', at, 70, 30, '[[1,1,50,10],[2,1,50,12]]', 'paid', null, 'GP LINE MAN 30%'); -- GP = ส่วนลดท้ายบิล
  perform pg_temp.bill('S4', at, 130, 0, '[[2,2,100,12]]', 'paid', 'ออนไลน์ ON1 · ส่งถึงบ้าน | ค่าส่ง 30.00');
  perform pg_temp.bill('S5', at, 120, 10, '[[2,2,100,12]]', 'paid', 'ออนไลน์ ON2 · ส่งถึงบ้าน | ค่าส่ง 30.00', 'คูปอง A');       -- ลดอาหาร 10 ค่าส่ง 30
  perform pg_temp.bill('S6', at, 110, 20, '[[2,2,100,12]]', 'paid', 'ออนไลน์ ON3 · ส่งถึงบ้าน | ค่าส่ง 30.00', 'คูปองค่าส่ง B'); -- ลดค่าส่ง 20
  perform pg_temp.bill('S7', at, 10, 0, '[[4,1,10,null]]');                                   -- สถานีไม่มีฝั่ง
  perform pg_temp.bill('S8', at, 500, 0, '[[1,1,500,10]]', 'voided');                          -- ยกเลิก ไม่นับขาย
  perform pg_temp.bill('S9', at - interval '1 day', 40, 0, '[[1,1,40,10]]');                   -- ช่วงก่อน
  perform pg_temp.bill('S10', at, 0, 50, '[[1,1,50,10]]');                                     -- ลดทั้งบิล ยอด 0 (ยังมีต้นทุน)
  -- รายการที่ยกเลิกในบิลไม่ถูกนับ
  v_id := pg_temp.bill('S11', at, 50, 0, '[[1,1,50,10],[2,1,99,12]]');
  update order_items set voided = true where order_id = v_id and total_price = 99;
  -- บิลก่อนเก็บสถานี: ล้างสถานีออก = ใช้สถานีปัจจุบันของเมนู ติดป้ายประมาณ
  v_id := pg_temp.bill('S12', at, 60, 0, '[[1,1,60,10]]');
  update order_items set kitchen_station_id = null, kitchen_station_name = null, station_side = null where order_id = v_id;

  perform pg_temp.act(3);
  r := get_side_sales(s, d, d);
  perform pg_temp.ok((r ->> 'total')::numeric = (select sum(total) from orders where store_id = s and status = 'paid' and paid_at >= at - interval '1 hour'), 'ยอดทั้งร้านตรงกับบิล');
  perform pg_temp.ok(pg_temp.sum_sides(r, 'revenue') = (r ->> 'total')::numeric, 'ทุกฝั่งรวมกันเท่ายอดร้านทุกสตางค์ ' || (r)::text);
  perform pg_temp.ok(pg_temp.sum_sides(r, 'prevRevenue') = 40 and (r ->> 'prevTotal')::numeric = 40, 'ช่วงก่อน');
  perform pg_temp.ok(pg_temp.side(r, 'extra', 'revenue') = 30 + 30 + 10, 'ค่าส่งแยกบรรทัด หลังหักคูปองค่าส่งเท่านั้น');
  perform pg_temp.ok(pg_temp.side(r, 'kitchen', 'revenue') = 33.33 + 35 + 100 + 90 + 100, 'ยอดครัว ' || pg_temp.side(r, 'kitchen', 'revenue'));
  perform pg_temp.ok(pg_temp.side(r, 'bar', 'revenue') + pg_temp.side(r, 'none', 'revenue') = 100 + 66.66 + 35 + 50 + 60 + 10, 'ยอดบาร์ + ไม่ระบุ');
  perform pg_temp.ok(pg_temp.side(r, 'none', 'revenue') between 43.32 and 43.33, 'เมนูไม่มีสถานีกับสถานีไม่มีฝั่ง = ไม่ระบุ');
  perform pg_temp.ok(pg_temp.side(r, 'bar', 'estimatedRevenue') = 60 and pg_temp.side(r, 'kitchen', 'estimatedRevenue') = 0, 'ป้ายประมาณเฉพาะบิลที่ไม่มีสถานี');
  perform pg_temp.ok(pg_temp.side(r, 'bar', 'cost') = 70, 'ต้นทุนบาร์ 7 ชิ้น ' || pg_temp.side(r, 'bar', 'cost'));
  perform pg_temp.ok(pg_temp.side(r, 'kitchen', 'cost') = 12 * 8, 'ต้นทุนครัวไม่นับรายการที่ยกเลิก');
  perform pg_temp.ok(pg_temp.side(r, 'none', 'cost') is null and pg_temp.side(r, 'none', 'costedRevenue') = 0, 'ไม่มีสูตร = ไม่นับเป็นกำไร');
  perform pg_temp.ok(pg_temp.side(r, 'bar', 'qty') = 7 and pg_temp.side(r, 'kitchen', 'qty') = 8, 'จำนวนชิ้น');
  perform pg_temp.ok((select sum((m ->> 'revenue')::numeric) from jsonb_array_elements(r -> 'menus') m) + 70 = (r ->> 'total')::numeric, 'เมนูขายดี + ค่าส่ง = ยอดร้าน (ร้านนี้มีไม่ถึง 10 เมนู)');

  -- รายงานเชิงลึกคิดกำไรจากยอดหลังส่วนลด และคูปองไม่นับซ้ำ
  v_ins := get_sales_insights(s, d, d);
  perform pg_temp.ok((select sum((p ->> 'netRevenue')::numeric) from jsonb_array_elements(v_ins -> 'products') p) = (r ->> 'total')::numeric - 70, 'ยอดสุทธิรายเมนูรวมกันเท่ายอดร้านไม่รวมค่าส่ง');
  perform pg_temp.ok((select sum((p ->> 'costedNetRevenue')::numeric) from jsonb_array_elements(v_ins -> 'products') p) = pg_temp.sum_sides(r, 'costedRevenue'), 'กำไรสองรายงานใช้ฐานเดียวกัน');
  perform pg_temp.ok((select sum((p ->> 'revenue')::numeric) from jsonb_array_elements(v_ins -> 'products') p) > (r ->> 'total')::numeric, 'ยอดรายเมนูก่อนส่วนลดยังคงเดิม');
  perform pg_temp.act(0);
  update orders set coupon_discount_amount = 10 where order_number = 'S5';
  perform pg_temp.act(3);
  perform pg_temp.ok((get_sales_insights(s, d, d) -> 'summary' ->> 'discount')::numeric = (v_ins -> 'summary' ->> 'discount')::numeric
                     and (v_ins -> 'summary' ->> 'discount')::numeric = 0.01 + 30 + 10 + 20 + 50, 'ส่วนลดรวมไม่บวกคูปองซ้ำ');

  -- ย้ายเมนูและสลับฝั่งของสถานี: บิลที่จดฝั่งไว้ไม่ย้าย
  old_bar := pg_temp.side(r, 'bar', 'revenue'); old_kitchen := pg_temp.side(r, 'kitchen', 'revenue');
  perform pg_temp.act(0);
  update products set kitchen_station_id = '99990000-0000-0000-0000-0000000006c2' where id = '99990000-0000-0000-0000-0000000006e1';
  update kitchen_stations set stock_side = 'bar' where id = '99990000-0000-0000-0000-0000000006c2';
  update kitchen_stations set stock_side = 'kitchen' where id = '99990000-0000-0000-0000-0000000006c1';
  perform pg_temp.act(3);
  r := get_side_sales(s, d, d);
  perform pg_temp.ok(pg_temp.side(r, 'bar', 'revenue') = old_bar and pg_temp.side(r, 'kitchen', 'revenue') = old_kitchen, 'สลับฝั่งทั้งสถานีแล้วบิลเก่าไม่ย้าย');
  perform pg_temp.act(0);
  -- บิลที่มีสถานีแต่ไม่ได้จดฝั่ง (ก่อนมีคอลัมน์นี้) ใช้ฝั่งปัจจุบันของสถานีในบิล ไม่ใช่ของเมนู และไม่ใช่ค่าประมาณ
  update order_items set station_side = null where order_id = (select id from orders where order_number = 'S1');
  perform pg_temp.act(3);
  r := get_side_sales(s, d, d);
  perform pg_temp.ok(pg_temp.side(r, 'kitchen', 'revenue') = old_kitchen + 100 and pg_temp.side(r, 'kitchen', 'estimatedRevenue') = 0, 'บิลเก่าใช้สถานีในบิล');
  perform pg_temp.ok(pg_temp.sum_sides(r, 'revenue') = (r ->> 'total')::numeric, 'ย้ายแล้วยังรวมเท่าเดิม');

  -- ---------------- สิทธิ์
  perform pg_temp.act(7);
  r := get_side_sales(s, d, d);
  perform pg_temp.ok(r ->> 'canSeeCost' = 'false' and r::text not like '%"cost"%' and r::text not ilike '%costedRevenue%' and r::text not ilike '%prevCost%' and pg_temp.sum_sides(r, 'revenue') = (r ->> 'total')::numeric,
    'แคชเชียร์ที่ได้สิทธิ์ดูรายงาน: เห็นยอดขาย ไม่มีต้นทุนในคำตอบ');
  perform pg_temp.act(4); perform pg_temp.fails(format('select get_side_sales(%L, %L, %L)', s, d, d), '42501', 'แคชเชียร์ไม่มีสิทธิ์ดูรายงาน');
  perform pg_temp.act(5); perform pg_temp.fails(format('select get_side_sales(%L, %L, %L)', s, d, d), '42501', 'พนักงานดูไม่ได้');
  perform pg_temp.act(6); perform pg_temp.fails(format('select get_side_sales(%L, %L, %L)', s, d, d), '42501', 'ร้านอื่นดูไม่ได้');
  perform pg_temp.act(3); perform pg_temp.fails(format('select get_side_sales(%L, %L, %L)', s, d, d + 400), '22023', 'ช่วงยาวเกิน');

  -- ---------------- สุ่ม 200 บิล: รวมเท่ายอดร้านทุกสตางค์
  perform pg_temp.act(0);
  for n in 1..200 loop
    declare l jsonb; w numeric; dsc numeric;
    begin
      select jsonb_agg(jsonb_build_array(1 + (random() * 3)::int, 1, round((random() * 300)::numeric, 2), null)) into l from generate_series(1, 1 + (random() * 8)::int);
      select sum((x ->> 2)::numeric) into w from jsonb_array_elements(l) x;
      dsc := round((random() * w)::numeric * (n % 3) / 2, 2);
      perform pg_temp.bill('R' || n, timestamptz '2026-05-10 12:00+07', w - dsc, dsc, l);
    end;
  end loop;
  perform pg_temp.act(1);
  r := get_side_sales(s, '2026-05-10', '2026-05-10');
  perform pg_temp.ok((r ->> 'total')::numeric > 0 and pg_temp.sum_sides(r, 'revenue') = (r ->> 'total')::numeric and pg_temp.side(r, 'extra', 'revenue') is null, 'สุ่ม 200 บิลรวมตรง');
  perform pg_temp.ok(not exists (
    select 1 from orders ord join report_order_line_net(s, '2026-05-01', '2026-06-01') ln on ln.order_id = ord.id group by ord.id, ord.total having sum(ln.net) <> ord.total or min(ln.net) < 0), 'ทุกบิลรวมตรงและไม่มีบรรทัดติดลบ');

  -- ---------------- บันทึกยกเลิกบิล
  delete from orders where order_number like 'R%';
  perform pg_temp.act(0);
  delete from pos_cancel_events;
  v_id := pg_temp.bill('V1', now(), 80, 0, '[[1,1,80,null]]', 'open');
  perform pg_temp.act(1);
  perform void_grocery_pos_order_with_rewards(v_id, s, '99990000-0000-0000-0000-000000000601', 'กดผิด');
  select * into strict e from pos_cancel_events where order_id = v_id;
  perform pg_temp.ok(e.kind = 'bill' and e.source = 'staff' and e.reason = 'กดผิด' and e.amount = 80 and e.bill_number = 'V1' and e.bill_status = 'voided'
    and e.actor_user_id = '99990000-0000-0000-0000-000000000601' and e.opened_by_user_id = '99990000-0000-0000-0000-000000000604' and e.occurred_at > now() - interval '1 minute', 'ยกเลิกบิล: ใคร เหตุผล เวลา ยอด');
  perform pg_temp.act(0); v_id := pg_temp.bill('V2', now(), 20, 0, '[[1,1,20,null]]', 'open');
  perform pg_temp.act(1); perform void_grocery_pos_order_with_rewards(v_id, s, '99990000-0000-0000-0000-000000000601', 'ยกเลิกจาก POS bill history');
  perform pg_temp.ok((select reason is null from pos_cancel_events where order_id = v_id), 'ข้อความอัตโนมัติของเว็บรุ่นเก่า = ไม่มีเหตุผล');

  -- ออเดอร์ QR: ปฏิเสธทั้งใบ ยอดไม่กลายเป็น 0 และไม่จดซ้ำ
  perform pg_temp.act(0); v_id := pg_temp.bill('Q1', now(), 130, 0, '[[1,1,50,null],[2,1,80,null]]', 'open');
  update orders set qr_order_source = true where id = v_id;
  perform pg_temp.act(4); perform reject_qr_order(s, v_id, 'ของหมด');
  select count(*) into n from pos_cancel_events where order_id = v_id;
  select * into strict e from pos_cancel_events where order_id = v_id;
  perform pg_temp.ok(n = 1 and e.amount = 130 and e.reason = 'ของหมด' and e.source = 'staff' and e.actor_user_id = '99990000-0000-0000-0000-000000000604' and e.bill_status = 'cancelled', 'ปฏิเสธออเดอร์ QR ' || e.amount);
  -- ลูกค้ายกเลิกเอง
  perform pg_temp.act(0); v_id := pg_temp.bill('Q2', now(), 50, 0, '[[1,1,50,null]]', 'open');
  update orders set qr_order_source = true where id = v_id;
  update orders set status = 'cancelled' where id = v_id;
  perform pg_temp.ok((select source = 'customer' and actor_user_id is null and amount = 50 from pos_cancel_events where order_id = v_id), 'ลูกค้ายกเลิกเอง');
  -- เดลิเวอรีคืนเงินบิลที่จ่ายแล้ว
  v_id := pg_temp.bill('JDC-1', now(), 45, 0, '[[1,1,50,null]]');
  update orders set status = 'refunded' where id = v_id;
  perform pg_temp.ok((select source = 'delivery' and bill_status = 'refunded' and amount = 45 from pos_cancel_events where order_id = v_id), 'เดลิเวอรีคืนเงิน');
  -- แอป POS รุ่นที่ร้านใช้อยู่ส่งข้อความเดิมทุกครั้ง: ยังยกเลิกได้ และจดว่าไม่ได้เลือกเหตุผล
  perform pg_temp.act(4);
  v_id := pg_temp.bill('APP-1', now(), 50, 0, '[[1,1,50,null]]', 'open');
  update order_items set voided = true, voided_reason = 'ยกเลิกจากแอป POS' where order_id = v_id;
  update orders set status = 'voided' where id = v_id;
  perform pg_temp.ok((select reason = 'ไม่ได้เลือกเหตุผล (แอป POS รุ่นเก่า)' and actor_user_id = '99990000-0000-0000-0000-000000000604' from pos_cancel_events where order_id = v_id), 'แอปรุ่นเก่า: จดว่าไม่ได้เลือกเหตุผล');
  v_id := pg_temp.bill('APP-2', now(), 50, 0, '[[1,1,50,null]]', 'open');
  update orders set status = 'voided', void_reason = 'ครัวปฏิเสธออเดอร์' where id = v_id;
  perform pg_temp.ok((select reason is null from pos_cancel_events where order_id = v_id), 'ข้อความที่ server ใส่ให้เองไม่ใช่เหตุผล');
  -- รวมบิลโต๊ะ: ต้นทางไม่ใช่บิลยกเลิก และคนให้ส่วนลดตามมาที่บิลรวม
  perform pg_temp.act(4);
  insert into orders(organization_id, store_id, order_number, status, total, subtotal, discount, cashier_id) values (o, s, 'M1', 'open', 40, 50, 10, '99990000-0000-0000-0000-000000000604') returning id into v_id;
  perform pg_temp.act(3);
  insert into orders(organization_id, store_id, order_number, status, table_bill_key, cashier_id) values (o, s, 'M2', 'open', 'tbl-side-test', '99990000-0000-0000-0000-000000000603') returning id into v_id2;
  update orders set status = 'cancelled', merged_into_order_id = v_id2 where id = v_id;
  update orders set discount = 10, subtotal = 50, total = 40 where id = v_id2;
  perform pg_temp.ok(not exists (select 1 from pos_cancel_events where order_id = v_id), 'รวมบิลไม่ใช่การยกเลิก');
  perform pg_temp.ok((select discount_by_user_id = '99990000-0000-0000-0000-000000000604' from orders where id = v_id2), 'บิลรวมจำคนที่ให้ส่วนลดเดิม');
  -- คนให้ส่วนลด: ปลอมเป็นคนอื่นไม่ได้ เอาส่วนลดออก = ว่าง server ระบุคนจากบิลพักได้
  insert into orders(organization_id, store_id, order_number, status, total, subtotal, discount, discount_by_user_id) values (o, s, 'D1', 'open', 40, 50, 10, '99990000-0000-0000-0000-000000000601') returning id into v_id;
  perform pg_temp.ok((select discount_by_user_id = '99990000-0000-0000-0000-000000000603' from orders where id = v_id), 'ระบุคนอื่นเป็นคนให้ส่วนลดไม่ได้');
  update orders set discount_by_user_id = '99990000-0000-0000-0000-000000000601' where id = v_id;
  perform pg_temp.ok((select discount_by_user_id = '99990000-0000-0000-0000-000000000603' from orders where id = v_id), 'แก้ทีหลังก็ไม่ได้');
  perform pg_temp.act(0); update orders set discount_by_user_id = '99990000-0000-0000-0000-000000000604' where id = v_id;
  perform pg_temp.ok((select discount_by_user_id = '99990000-0000-0000-0000-000000000604' from orders where id = v_id), 'server ระบุคนจากบิลพักได้');
  perform pg_temp.act(3); update orders set discount = 0 where id = v_id;
  perform pg_temp.ok((select discount_by_user_id is null from orders where id = v_id), 'ไม่มีส่วนลด = ไม่มีคนให้');

  -- ---------------- บิลพัก
  perform pg_temp.act(0); delete from pos_cancel_events;
  for n in 1..6 loop
    insert into pos_saved_tickets(id, organization_id, store_id, ticket_number, label, created_by_user_id, updated_by_user_id, created_at, cart_snapshot)
    values (('99990000-0000-0000-0000-0000000006f' || n)::uuid, o, s, 'T' || n, 'ลูกค้าชื่อสมมติ', '99990000-0000-0000-0000-000000000605', '99990000-0000-0000-0000-000000000605', now() - interval '5 minutes',
      jsonb_build_object('storeId', s, 'total', 75.5, 'items', case when n = 2 then '[]'::jsonb else '[{"productName":"กาแฟ","quantity":2,"totalPrice":75.5}]'::jsonb end));
  end loop;
  perform pg_temp.act(4);
  perform delete_pos_saved_ticket(s, '99990000-0000-0000-0000-0000000006f1', 'ลูกค้าไม่มารับ');
  select * into strict e from pos_cancel_events;
  perform pg_temp.ok(e.kind = 'ticket' and e.reason = 'ลูกค้าไม่มารับ' and e.amount = 75.5 and e.bill_number = 'T1' and e.actor_user_id = '99990000-0000-0000-0000-000000000604'
    and e.opened_by_user_id = '99990000-0000-0000-0000-000000000605' and e.items -> 0 ->> 'name' = 'กาแฟ' and e.items::text not like '%ลูกค้าชื่อ%', 'ลบบิลพัก: ใคร เหตุผล เวลา ยอด รายการ');
  perform delete_pos_saved_ticket(s, '99990000-0000-0000-0000-0000000006f2', null);
  perform pg_temp.ok((select count(*) = 1 from pos_cancel_events), 'ตั๋วว่างไม่จด');
  -- เก็บเงินจากตั๋ว: ไม่จด · อ้างบิลที่ไม่มีจริงหรือถูกยกเลิก: จด
  insert into orders(organization_id, store_id, order_number, status, total) values (o, s, 'F1', 'paid', 75.5) returning id into v_id;
  perform finish_pos_saved_ticket(s, '99990000-0000-0000-0000-0000000006f3', v_id);
  perform pg_temp.ok((select count(*) = 1 from pos_cancel_events) and not exists (select 1 from pos_saved_tickets where id = '99990000-0000-0000-0000-0000000006f3'), 'ตั๋วที่เก็บเงินแล้วไม่ใช่การลบ');
  perform finish_pos_saved_ticket(s, '99990000-0000-0000-0000-0000000006f4', gen_random_uuid());
  perform pg_temp.ok((select reason is null and source = 'staff' from pos_cancel_events where bill_number = 'T4'), 'อ้างบิลปลอม = จดเป็นการลบไม่มีเหตุผล');
  -- ร้านเปิดบังคับเหตุผล
  perform pg_temp.act(0); update stores set require_ticket_delete_reason = true where id = s;
  perform pg_temp.act(4);
  perform pg_temp.fails(format('select delete_pos_saved_ticket(%L, %L, %L)', s, '99990000-0000-0000-0000-0000000006f5', '  '), '22023', 'บังคับแล้วลบโดยไม่มีเหตุผลไม่ได้');
  perform pg_temp.fails(format('select finish_pos_saved_ticket(%L, %L, %L)', s, '99990000-0000-0000-0000-0000000006f5', gen_random_uuid()), '22023', 'บังคับแล้วอ้างบิลปลอมเพื่อข้ามเหตุผลไม่ได้');
  perform pg_temp.act(5); perform pg_temp.fails(format('select delete_pos_saved_ticket(%L, %L, %L)', s, '99990000-0000-0000-0000-0000000006f5', 'กดผิด'), '42501', 'พนักงานทั่วไปลบไม่ได้');
  perform pg_temp.act(6); perform pg_temp.fails(format('select delete_pos_saved_ticket(%L, %L, %L)', s, '99990000-0000-0000-0000-0000000006f5', 'กดผิด'), '42501', 'ร้านอื่นลบไม่ได้');
  perform pg_temp.fails(format('select finish_pos_saved_ticket(%L, %L, %L)', s, '99990000-0000-0000-0000-0000000006f5', v_id), '42501', 'ร้านอื่นปิดตั๋วไม่ได้');
end $$;

-- ---------------- ด่านแพ็กเกจของรายงานแยกฝั่ง: Premium ขึ้นไป
do $$
declare
  s uuid := '99990000-0000-0000-0000-0000000006b0'; o uuid := '99990000-0000-0000-0000-0000000006a0'; c record; v_ok boolean;
begin
  for c in select * from (values
    ('free', 'active', 30, false, null, false), ('starter', 'active', 30, false, null, false), ('standard', 'active', 30, false, null, false),
    ('premium', 'active', 30, false, null, true), ('premium', 'past_due', 30, false, null, true), ('premium', 'canceled', 30, false, null, false), ('premium', 'active', -1, false, null, false),
    ('enterprise', 'active', -1, false, null, true), ('enterprise', 'active', -1, true, null, false), ('enterprise', 'active', 30, true, null, true),
    ('enterprise', 'active', -1, false, 'PROMO', false), ('business', 'active', 30, false, null, false)) v(plan, status, days, limited, promo, want) loop
    perform pg_temp.act(0);
    update subscriptions set plan = c.plan, status = c.status, current_period_end = now() + make_interval(days => c.days), enterprise_limited = c.limited,
      promo_trial_code = c.promo, business_features = '["advancedReports","sideSalesReport"]' where organization_id = o;
    perform pg_temp.act(1);
    begin perform get_side_sales(s, current_date, current_date); v_ok := true;
    exception when insufficient_privilege then v_ok := false; end;
    perform pg_temp.ok(v_ok = c.want, format('แพ็กเกจ %s %s %s วัน limited=%s promo=%s ต้องได้ %s', c.plan, c.status, c.days, c.limited, c.promo, c.want));
  end loop;
  perform pg_temp.act(0); delete from subscriptions where organization_id = o;
  perform pg_temp.act(1); perform pg_temp.fails(format('select get_side_sales(%L, current_date, current_date)', s), '42501', 'ไม่มีข้อมูลแพ็กเกจ = เหมือน Free');
end $$;

-- ---------------- RLS จริงในบทบาทผู้ใช้
set local role authenticated;
do $$
declare s uuid := '99990000-0000-0000-0000-0000000006b0'; n int;
begin
  -- ลบตรงที่ตาราง (เลี่ยงแอป) ก็ยังถูกจด
  perform pg_temp.act(4);
  delete from pos_saved_tickets where id = '99990000-0000-0000-0000-0000000006f6';
  perform pg_temp.ok((select count(*) = 0 from pos_cancel_events), 'แคชเชียร์อ่านบันทึกไม่ได้');
  perform pg_temp.ok((select count(*) = 0 from order_item_costs), 'แคชเชียร์อ่านต้นทุนไม่ได้');
  perform pg_temp.act(3);
  perform pg_temp.ok((select count(*) = 1 from pos_cancel_events where bill_number = 'T6' and actor_user_id = '99990000-0000-0000-0000-000000000604'), 'ลบตรงที่ตารางก็ถูกจด ผู้จัดการอ่านได้');
  perform pg_temp.fails('insert into pos_cancel_events(organization_id, store_id, kind, source, bill_number) values (gen_random_uuid(), gen_random_uuid(), ''bill'', ''staff'', ''x'')', '42501', 'เขียนบันทึกเองไม่ได้');
  perform pg_temp.fails('update pos_cancel_events set reason = ''x''', '42501', 'แก้บันทึกไม่ได้');
  perform pg_temp.act(1);
  perform pg_temp.fails('delete from pos_cancel_events', '42501', 'เจ้าของก็ลบบันทึกไม่ได้');
  perform pg_temp.act(6);
  perform pg_temp.ok((select count(*) = 0 from pos_cancel_events), 'ร้านอื่นอ่านไม่ได้');
end $$;
reset role;
-- ลบทั้งสาขาต้องไม่ติดบันทึก
delete from pos_saved_tickets where store_id = '99990000-0000-0000-0000-0000000006b9';
select pass('side sales and cancel log');
select * from finish();
rollback;
