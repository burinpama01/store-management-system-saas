-- ทดสอบสมุดบัญชีกลางของหุ้นส่วน (migration 20270107120000) — สร้างข้อมูลเองแล้ว rollback
-- รัน: supabase test db --local  (ฐานข้อมูลทดสอบเท่านั้น) · ข้อไหนผิดจะ raise 'FAIL: ...' ทันที
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

-- 1 เจ้าของ · 2 แอดมิน · 3 ผู้จัดการ · 4 แคชเชียร์ที่เป็นหุ้นส่วน · 5 พนักงาน · 6 เจ้าของร้านอื่น
insert into auth.users(id, email) select ('99990000-0000-0000-0000-00000000030' || n)::uuid, 'partner-' || n || '@example.test' from generate_series(1, 6) n;
insert into organizations(id, name, slug, owner_id) values
  ('99990000-0000-0000-0000-0000000003a0', 'T', 'partner-test-org', '99990000-0000-0000-0000-000000000301'),
  ('99990000-0000-0000-0000-0000000003a9', 'X', 'partner-test-org-x', '99990000-0000-0000-0000-000000000306');
insert into stores(id, organization_id, name, slug) values
  ('99990000-0000-0000-0000-0000000003b0', '99990000-0000-0000-0000-0000000003a0', 'T', 'partner-test-store'),
  ('99990000-0000-0000-0000-0000000003b9', '99990000-0000-0000-0000-0000000003a9', 'X', 'partner-test-store-x');
insert into memberships(user_id, organization_id, store_id, role, joined_at)
select u::uuid, o::uuid, s::uuid, r, now() from (values
  ('99990000-0000-0000-0000-000000000301', '99990000-0000-0000-0000-0000000003a0', null, 'owner'),
  ('99990000-0000-0000-0000-000000000302', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'admin'),
  ('99990000-0000-0000-0000-000000000303', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'manager'),
  ('99990000-0000-0000-0000-000000000304', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'cashier'),
  ('99990000-0000-0000-0000-000000000305', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'staff'),
  ('99990000-0000-0000-0000-000000000306', '99990000-0000-0000-0000-0000000003a9', null, 'owner')) v(u, o, s, r);
insert into accounting_categories(id, organization_id, store_id, name, type) values
  ('99990000-0000-0000-0000-0000000003c1', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'ของใช้ในร้าน', 'expense'),
  ('99990000-0000-0000-0000-0000000003c2', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'รับอื่น', 'income');
insert into cash_sessions(organization_id, store_id, status, opening_float, opened_by_user_id, opened_at)
values ('99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'open', 1000, '99990000-0000-0000-0000-000000000301', now() - interval '1 hour');
-- รายจ่ายเดิมก่อนมีสมุดหุ้นส่วน: โอน 1 รายการ เงินสด 1 รายการ + เงินลงทุนเริ่มต้นเดิม
insert into transactions(id, organization_id, store_id, type, category_id, category_name, amount, payment_method, note, date, created_by_user_id) values
  ('99990000-0000-0000-0000-0000000003d1', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'expense', '99990000-0000-0000-0000-0000000003c1', 'ของใช้ในร้าน', 300, 'transfer', 'ถุงร้อน', current_date - 3, '99990000-0000-0000-0000-000000000301'),
  ('99990000-0000-0000-0000-0000000003d2', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'expense', '99990000-0000-0000-0000-0000000003c1', 'ของใช้ในร้าน', 50, 'cash', null, current_date - 3, '99990000-0000-0000-0000-000000000301');
insert into store_cost_budgets(id, organization_id, store_id, kind, cost_type, name, amount)
values ('99990000-0000-0000-0000-0000000003e1', '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', 'startup', 'other', 'เครื่องชงกาแฟ', 80000);

create function pg_temp.act(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"99990000-0000-0000-0000-00000000030' || p_n || '","role":"authenticated"}', true) $$;
create function pg_temp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
/* คำสั่งต้องล้มด้วยรหัสนี้ */
create function pg_temp.fails(p_sql text, p_code text, p_msg text) returns void language plpgsql as $$
declare v_err text := '(ผ่าน)';
begin
  begin execute p_sql; exception when others then v_err := sqlerrm; end;
  if v_err not like '%' || p_code || '%' then raise exception 'FAIL: % — ได้ %', p_msg, v_err; end if;
end $$;
create function pg_temp.drawer() returns numeric language sql as $$
  select coalesce((select balance_after from cash_ledger_entries where store_id = '99990000-0000-0000-0000-0000000003b0' order by created_at desc limit 1), 0) $$;
create function pg_temp.pl(p_type text) returns numeric language sql as $$
  select coalesce(sum(amount), 0) from transactions where store_id = '99990000-0000-0000-0000-0000000003b0' and type = p_type $$;
/* ยอดหุ้นส่วน 1 = เอ, 2 = บี : ลงทุน/ถอน/ให้ยืม/คืน */
create function pg_temp.tot(p_n int) returns text language sql as $$
  select concat_ws('/', invested::int, withdrawn::int, lent::int, repaid::int) from partner_totals('99990000-0000-0000-0000-0000000003b0')
   where partner_id = ('99990000-0000-0000-0000-0000000003f' || p_n)::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
do $$
declare
  s uuid := '99990000-0000-0000-0000-0000000003b0';
  a uuid := '99990000-0000-0000-0000-0000000003f1';
  b uuid := '99990000-0000-0000-0000-0000000003f2';
  cat uuid := '99990000-0000-0000-0000-0000000003c1';
  m date := date_trunc('month', partner_today)::date from (select (now() at time zone 'Asia/Bangkok')::date as partner_today) t;
  d date := (now() at time zone 'Asia/Bangkok')::date;
  g uuid; i int; n int;
begin
  -- ===== รายชื่อ + เปอร์เซ็นต์ =====
  perform pg_temp.act(1);
  perform partner_save(s, a, 'เอ', null, null, true);
  perform partner_save(s, b, 'บี', '99990000-0000-0000-0000-000000000304', 'ลงแรง', true);
  perform pg_temp.fails(format('select partner_save(%L, gen_random_uuid(), %L, null, null, true)', s, ' เอ '), 'partner_name_taken', 'ชื่อซ้ำไม่ได้');
  perform pg_temp.fails(format('select partner_save(%L, gen_random_uuid(), %L, %L, null, true)', s, 'ซี', '99990000-0000-0000-0000-000000000306'), 'partner_user_not_member', 'ผูกบัญชีนอกร้านไม่ได้');
  perform pg_temp.fails(format('select partner_set_shares(%L, gen_random_uuid(), %L, %L, null)', s, m, jsonb_build_array(jsonb_build_object('partnerId', a, 'percent', 60), jsonb_build_object('partnerId', b, 'percent', 39.99))), 'partner_shares_not_100', 'รวมไม่ครบ 100 บันทึกไม่ได้');
  perform partner_set_shares(s, gen_random_uuid(), (m - interval '3 months')::date, jsonb_build_array(jsonb_build_object('partnerId', a, 'percent', 60), jsonb_build_object('partnerId', b, 'percent', 40)), null);
  perform partner_set_shares(s, gen_random_uuid(), (m + interval '1 month')::date, jsonb_build_array(jsonb_build_object('partnerId', a, 'percent', 50), jsonb_build_object('partnerId', b, 'percent', 50)), null);
  perform pg_temp.ok((select string_agg(si.percent::int::text, ',' order by si.partner_id) from partner_share_sets ss join partner_share_items si on si.set_id = ss.id
                       where ss.effective_from = (m - interval '3 months')::date) = '60,40', 'ตั้งใหม่แล้วเดือนเก่ายังเป็นเปอร์เซ็นต์เดิม');
  perform pg_temp.fails(format('select partner_set_shares(%L, gen_random_uuid(), %L, %L, null)', s, (m - interval '1 month')::date, jsonb_build_array(jsonb_build_object('partnerId', a, 'percent', 100))), 'partner_shares_past', 'ย้อนเปลี่ยนเดือนเก่าไม่ได้');
  perform partner_set_shares(s, gen_random_uuid(), (m + interval '1 month')::date, jsonb_build_array(jsonb_build_object('partnerId', a, 'percent', 33.33), jsonb_build_object('partnerId', b, 'percent', 66.67)), 'แก้');
  perform pg_temp.ok((select count(*) from partner_share_sets where store_id = s) = 3 and (select count(*) from partner_share_sets where store_id = s and replaced_at is null) = 2, 'ชุดที่ถูกแทนยังเก็บไว้');
  perform pg_temp.fails(format('select partner_save(%L, %L, %L, null, null, false)', s, a, 'เอ'), 'partner_has_share', 'ปิดคนที่ยังมีเปอร์เซ็นต์ไม่ได้');

  -- ===== เงินลงทุน/ถอน: ไม่เป็นรายรับรายจ่าย =====
  g := gen_random_uuid();
  perform partner_record_money(s, g, a, 'investment', 100000, d, false, 'โอนเข้าบัญชีร้าน');
  perform partner_record_money(s, g, a, 'investment', 100000, d, false, 'โอนเข้าบัญชีร้าน');
  perform pg_temp.ok(pg_temp.tot(1) = '100000/0/0/0', 'กดซ้ำด้วยรหัสเดิมไม่ลงสองครั้ง');
  perform pg_temp.fails(format('select partner_record_money(%L, %L, %L, %L, 5, %L, false, %L)', s, g, a, 'investment', d, 'x'), 'partner_request_conflict', 'รหัสเดิมแต่ยอดอื่นต้องไม่ผ่าน');
  perform partner_record_money(s, gen_random_uuid(), a, 'withdrawal', 2000, d, false, 'ถอน');
  perform pg_temp.ok(pg_temp.pl('income') = 0 and pg_temp.pl('expense') = 350, 'เงินลงทุนไม่เป็นรายรับ เงินถอนไม่เป็นรายจ่าย');
  perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 5, %L, false, %L)', s, a, 'investment', d + 1, 'x'), 'partner_invalid', 'วันในอนาคตไม่ได้');

  -- ===== เงินสดผ่านลิ้นชัก =====
  g := gen_random_uuid();
  perform partner_record_money(s, g, a, 'investment', 500, d, true, 'เงินทอน');
  perform pg_temp.ok(pg_temp.drawer() = 500, 'เงินสดเข้าลิ้นชัก');
  perform pg_temp.ok((select note from cash_ledger_entries where store_id = s order by created_at desc limit 1) not like '%เอ%', 'สมุดเงินสดไม่บอกชื่อหุ้นส่วน');
  perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 1501, %L, true, %L)', s, a, 'withdrawal', d, 'x'), 'partner_drawer_insufficient', 'ถอนเกินเงินในลิ้นชักไม่ได้');
  perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 5, %L, true, %L)', s, a, 'withdrawal', d - 1, 'x'), 'partner_drawer_today_only', 'ลิ้นชักย้อนหลังไม่ได้');
  perform partner_void(s, g, 'ลงผิด', false);
  perform pg_temp.ok(pg_temp.drawer() = 0 and pg_temp.tot(1) = '100000/2000/0/0', 'ยกเลิกแล้วลิ้นชักและยอดสะสมกลับ');

  -- ===== หุ้นส่วนจ่ายให้ร้าน หลายคน + ร้านออกเองบางส่วน =====
  perform pg_temp.fails(format('select partner_record_purchase(%L, gen_random_uuid(), %L, %L, %L, 1000, 0, %L, null, %L)', s, 'expense', cat, 'แก้ว', d,
    jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 600), jsonb_build_object('partnerId', b, 'amount', 399.99))), 'partner_split_mismatch', 'รวมไม่เท่าบิลบันทึกไม่ได้');
  perform pg_temp.ok(pg_temp.pl('expense') = 350, 'บันทึกไม่ผ่านต้องไม่มีรายจ่ายค้าง');
  g := gen_random_uuid();
  perform partner_record_purchase(s, g, 'expense', cat, 'แก้วกับของสด', 1000, 100, d - 5, null,
    jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 600), jsonb_build_object('partnerId', b, 'amount', 300, 'refund', true)));
  perform pg_temp.ok(pg_temp.pl('expense') = 1350 and (select count(*) from transactions where id = g) = 1, 'รายจ่ายของร้านขึ้นครั้งเดียวเต็มยอดบิล');
  perform pg_temp.ok(pg_temp.drawer() = 0 and (select payment_method from transactions where id = g) = 'transfer', 'หุ้นส่วนจ่าย ลิ้นชักไม่ลด');
  perform pg_temp.ok(pg_temp.tot(1) = '100600/2000/0/0' and pg_temp.tot(2) = '0/0/300/0', 'ฝั่งหุ้นส่วนขึ้นคนละครั้งตามที่จ่าย');

  -- ===== ร้านจ่ายคืน: ไม่เกิดรายจ่ายซ้ำ =====
  perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 301, %L, false, %L)', s, b, 'repayment', d, 'คืน'), 'partner_repay_too_much', 'จ่ายคืนเกินที่ค้างไม่ได้');
  perform partner_record_money(s, gen_random_uuid(), b, 'repayment', 300, d, true, 'คืนค่าของ');
  perform pg_temp.ok(pg_temp.pl('expense') = 1350 and pg_temp.drawer() = -300 and pg_temp.tot(2) = '0/0/300/300', 'จ่ายคืนตัดลิ้นชัก แต่ไม่เป็นรายจ่ายรอบสอง');
  perform pg_temp.fails(format('select partner_void(%L, %L, %L, true)', s, g, 'x'), 'partner_loan_repaid', 'คืนไปแล้วต้องยกเลิกรายการคืนก่อน');

  -- ===== รายการที่ผูกไว้ แก้ยอดหรือลบจากหน้าบัญชีไม่ได้ =====
  perform pg_temp.fails(format('update transactions set amount = 1 where id = %L', g), 'partner_linked_transaction', 'แก้ยอดรายการที่ผูกไว้ไม่ได้');
  perform pg_temp.fails(format('delete from transactions where id = %L', g), 'partner_linked_transaction', 'ลบรายการที่ผูกไว้ไม่ได้');
  perform pg_temp.act(2);
  perform pg_temp.fails(format('delete from transactions where id = %L', g), 'partner_linked_transaction', 'แอดมินก็ลบไม่ได้');
  update transactions set note = 'แก้คำ' where id = g; get diagnostics n = row_count;
  perform pg_temp.ok(n = 1, 'แก้หมายเหตุยังทำได้');
  perform pg_temp.act(1);

  -- ===== ระบุคนจ่ายให้รายการเดิม =====
  g := gen_random_uuid();
  perform pg_temp.fails(format('select partner_tag_existing(%L, gen_random_uuid(), %L, %L, 0, %L)', s, 'expense', '99990000-0000-0000-0000-0000000003d2', jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 50))), 'partner_target_cash', 'รายจ่ายเงินสดจากลิ้นชักผูกไม่ได้');
  perform pg_temp.fails(format('select partner_tag_existing(%L, gen_random_uuid(), %L, %L, 0, %L)', s, 'expense', '99990000-0000-0000-0000-0000000003d1', jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 299))), 'partner_split_mismatch', 'ผูกไม่เต็มยอดไม่ได้');
  perform partner_tag_existing(s, g, 'expense', '99990000-0000-0000-0000-0000000003d1', 0, jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 300)));
  perform partner_tag_existing(s, g, 'expense', '99990000-0000-0000-0000-0000000003d1', 0, jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 300)));
  perform pg_temp.fails(format('select partner_tag_existing(%L, gen_random_uuid(), %L, %L, 0, %L)', s, 'expense', '99990000-0000-0000-0000-0000000003d1', jsonb_build_array(jsonb_build_object('partnerId', b, 'amount', 300))), 'partner_target_tagged', 'ผูกซ้ำไม่ได้');
  perform pg_temp.ok(pg_temp.pl('expense') = 1350 and pg_temp.tot(1) = '100900/2000/0/0', 'ผูกของเดิมไม่เพิ่มรายจ่าย');
  perform pg_temp.fails(format('select partner_void(%L, %L, %L, true)', s, g, 'x'), 'partner_shop_side_not_ours', 'รายจ่ายเดิมไม่ถูกลบตามการยกเลิก');
  perform partner_void(s, g, 'คนจ่ายผิด', false);
  perform pg_temp.ok(pg_temp.tot(1) = '100600/2000/0/0' and pg_temp.pl('expense') = 1350, 'ยกเลิกแล้วยอดสะสมลด รายจ่ายร้านยังอยู่');
  perform partner_tag_existing(s, gen_random_uuid(), 'startup', '99990000-0000-0000-0000-0000000003e1', 20000, jsonb_build_array(jsonb_build_object('partnerId', b, 'amount', 60000)));
  perform pg_temp.ok(pg_temp.tot(2) = '60000/0/300/300' and pg_temp.pl('expense') = 1350, 'เงินลงทุนเริ่มต้นเดิมระบุคนจ่ายได้ ไม่เป็นรายจ่าย');

  -- ===== ของชิ้นใหญ่/ตกแต่ง =====
  g := gen_random_uuid();
  perform partner_record_purchase(s, g, 'startup', null, 'ตกแต่งหน้าร้าน', 25000, 0, d, 24, jsonb_build_array(jsonb_build_object('partnerId', a, 'amount', 25000)));
  perform pg_temp.ok((select kind || amount::int from store_cost_budgets where id = g) = 'startup25000' and pg_temp.pl('expense') = 1350, 'ลงเป็นเงินลงทุนเริ่มต้น ไม่เป็นรายจ่ายเดือนนี้');
  perform partner_void(s, g, 'ลงผิดทั้งรายการ', true);
  perform pg_temp.ok(not exists (select 1 from store_cost_budgets where id = g) and pg_temp.tot(1) = '100600/2000/0/0', 'ยกเลิกทั้งรายการลบฝั่งร้านด้วย');
  perform pg_temp.ok((select count(*) from partner_entries where group_id = g and voided_at is not null and void_reason is not null) = 1, 'รายการที่ยกเลิกยังอยู่ในประวัติ');
  perform pg_temp.fails(format('select partner_void(%L, %L, %L, false)', s, g, 'x'), 'partner_entry_not_found', 'ยกเลิกซ้ำไม่ได้');
  perform pg_temp.ok((select count(*) from partner_ledger_events where store_id = s and action = 'entry_voided') = 3, 'ประวัติการยกเลิกครบ');

  -- ===== สิทธิ์ =====
  foreach i in array array[2, 3, 5, 6] loop
    perform pg_temp.act(i);
    perform pg_temp.ok((select count(*) from store_partners) + (select count(*) from partner_entries) + (select count(*) from partner_share_sets)
      + (select count(*) from partner_share_items) + (select count(*) from partner_ledger_events) + (select count(*) from partner_totals(s)) = 0, 'บทบาท ' || i || ' ต้องไม่เห็นอะไรเลย');
  end loop;
  perform pg_temp.act(4);
  perform pg_temp.ok((select count(*) from store_partners) = 2 and pg_temp.tot(1) = '100600/2000/0/0', 'หุ้นส่วนที่ผูกบัญชีเห็นของทุกคน');
  foreach i in array array[2, 3, 4, 5, 6] loop
    perform pg_temp.act(i);
    perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 5, %L, false, %L)', s, a, 'investment', d, 'x'), 'partner_forbidden', 'บทบาท ' || i || ' บันทึกเงินไม่ได้');
    perform pg_temp.fails(format('select partner_save(%L, gen_random_uuid(), %L, null, null, true)', s, 'ง'), 'partner_forbidden', 'บทบาท ' || i || ' เพิ่มหุ้นส่วนไม่ได้');
    perform pg_temp.fails(format('select partner_void(%L, %L, %L, false)', s, g, 'x'), 'partner_forbidden', 'บทบาท ' || i || ' ยกเลิกไม่ได้');
  end loop;
  perform pg_temp.act(1);
  perform pg_temp.fails(format('insert into partner_entries(organization_id, store_id, partner_id, group_id, kind, source, amount, entry_date, description, created_by) values (%L, %L, %L, gen_random_uuid(), %L, %L, 1, %L, %L, auth.uid())',
    '99990000-0000-0000-0000-0000000003a0', s, a, 'investment', 'money', d, 'x'), 'permission denied', 'เจ้าของก็เขียนตารางตรงไม่ได้');
  perform pg_temp.fails(format('update partner_entries set amount = 1 where store_id = %L', s), 'permission denied', 'แก้ตารางตรงไม่ได้');
  perform pg_temp.fails(format('select partner_move_drawer(%L, %L, 1)', '99990000-0000-0000-0000-0000000003a0', s), 'permission denied', 'เรียกฟังก์ชันภายในไม่ได้');
  perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 5, %L, false, %L)', '99990000-0000-0000-0000-0000000003b9', a, 'investment', d, 'x'), 'partner_forbidden', 'เจ้าของร้านอื่นบันทึกข้ามร้านไม่ได้');
end $$;

-- ปิดหุ้นส่วนที่ผูกบัญชีแล้วต้องมองไม่เห็นทันที + ลิ้นชักปิดอยู่บันทึกผ่านลิ้นชักไม่ได้
reset role;
update cash_sessions set status = 'closed', closed_at = now() where store_id = '99990000-0000-0000-0000-0000000003b0';
update store_partners set is_active = false where id = '99990000-0000-0000-0000-0000000003f2';
set local role authenticated;
do $$ begin
  perform pg_temp.act(4);
  perform pg_temp.ok((select count(*) from partner_entries) = 0, 'เลิกเป็นหุ้นส่วนแล้วไม่เห็นสมุด');
  perform pg_temp.act(1);
  perform pg_temp.fails(format('select partner_record_money(%L, gen_random_uuid(), %L, %L, 5, %L, true, %L)', '99990000-0000-0000-0000-0000000003b0', '99990000-0000-0000-0000-0000000003f1', 'investment', (now() at time zone 'Asia/Bangkok')::date, 'x'), 'partner_drawer_closed', 'ไม่เปิดรอบ ผ่านลิ้นชักไม่ได้');
end $$;
reset role;

-- บิลซื้อเดิม: ผูกคนจ่ายแล้วยกเลิกบิล เงินลงทุนของบิลนั้นยกเลิกตาม · บิลที่ไม่ผูกไม่กระทบ
insert into subscriptions(organization_id, plan, status) values ('99990000-0000-0000-0000-0000000003a0', 'enterprise', 'active')
  on conflict (organization_id) do update set plan = 'enterprise', status = 'active';
update stores set inventory_enabled = true where id = '99990000-0000-0000-0000-0000000003b0';
insert into purchase_bills(id, organization_id, store_id, bill_date, subtotal, total, status, payment_status, payment_method, paid_at, posted_by, approved_by, approved_at)
select ('99990000-0000-0000-0000-0000000003' || x)::uuid, '99990000-0000-0000-0000-0000000003a0', '99990000-0000-0000-0000-0000000003b0', current_date, 300, 300, 'posted', 'paid', 'transfer', now(), '99990000-0000-0000-0000-000000000301', '99990000-0000-0000-0000-000000000301', now()
  from unnest(array['91', '92']) x;
insert into purchase_bill_payments(bill_id, kind, amount, method, transaction_id, created_by)
values ('99990000-0000-0000-0000-000000000391', 'payment', 300, 'transfer', '99990000-0000-0000-0000-0000000003d1', '99990000-0000-0000-0000-000000000301');
set local role authenticated;
do $$ begin
  perform pg_temp.act(1);
  perform partner_tag_existing('99990000-0000-0000-0000-0000000003b0', '99990000-0000-0000-0000-000000000399', 'expense', '99990000-0000-0000-0000-0000000003d1', 0,
    '[{"partnerId":"99990000-0000-0000-0000-0000000003f1","amount":300}]');
  perform pg_temp.ok(pg_temp.tot(1) = '100900/2000/0/0', 'บิลซื้อเดิมระบุคนจ่ายได้');
  -- ฟังก์ชันยกเลิกบิลตัวจริงของระบบ
  perform purchase_bill_void('99990000-0000-0000-0000-000000000392', 'คืนของ');
  perform pg_temp.ok(pg_temp.tot(1) = '100900/2000/0/0', 'ยกเลิกบิลอื่นไม่กระทบ');
  perform purchase_bill_void('99990000-0000-0000-0000-000000000391', 'คืนของ');
  perform pg_temp.ok(pg_temp.tot(1) = '100600/2000/0/0', 'ยกเลิกบิล เงินลงทุนของบิลลดตาม');
  perform pg_temp.ok(exists (select 1 from partner_ledger_events where action = 'entry_voided' and detail->>'description' like 'บิล%300.00'), 'ประวัติบอกว่าบิลไหนถูกยกเลิก');
end $$;
reset role;

-- ระบบลบรายการบัญชีเอง (ไม่ผ่านหน้าร้าน): รายการหุ้นส่วนที่ผูกอยู่ถูกยกเลิก ไม่หายเงียบ
delete from transactions where store_id = '99990000-0000-0000-0000-0000000003b0' and note = 'แก้คำ';
do $$ begin
  perform pg_temp.act(1);
  perform pg_temp.ok((select count(*) from partner_entries where void_reason = 'รายการบัญชีถูกลบ' and voided_at is not null and transaction_id is null) = 2, 'รายการบัญชีหาย เงินหุ้นส่วนยกเลิกตามทั้งสองคน');
end $$;
select pass('สมุดบัญชีกลางของหุ้นส่วน');
select * from finish();
rollback;
