-- ============================================================
-- แผนซื้อเข้า/คลัง v6 ระยะ 1 — แนบบิลจากรายจ่าย → ราคาวัตถุดิบ → ต้นทุนเมนู
--   * stores.expense_bills_enabled (ปิดทุกร้าน): ใช้บิลอัปเดตราคาได้โดยไม่เปิดนับสต็อก
--     สต็อกยังขึ้นกับ inventory_enabled เดิม — ร้านเลือกเองว่าจะนับ/ตัดวัตถุดิบไหม การขายไม่เปลี่ยน
--   * บรรทัดบิลเก็บจำนวน/หน่วยบนบิล + ขนาดบรรจุ (ระบบจำต่อผู้ขายจากบิลเก่า)
--   * ส่วนลดและ VAT ท้ายบิลเฉลี่ยลงต้นทุนตามสัดส่วนยอดบรรทัด (VAT ที่ขอคืนได้ไม่นับเป็นต้นทุน)
--   * ผู้จัดการแก้การจับคู่ของบิลที่รออนุมัติได้
-- ต้องรันก่อนขึ้นโค้ด
-- ============================================================

alter table public.stores add column if not exists expense_bills_enabled boolean not null default false;
comment on column public.stores.expense_bills_enabled is
  'รายจ่ายหมวดวัตถุดิบต้องลงผ่านบิล (แนบรูปเมื่อเกิน 100 บาท) และอัปเดตราคาวัตถุดิบ — ไม่บังคับเปิดคลัง';

-- บิลก่อนหน้านี้ที่อนุมัติแล้วรับเข้าคลังทุกใบ — เติมครั้งเดียวตอนสร้างคอลัมน์ (รันซ้ำต้องไม่ทับบิลที่อัปเดตราคาอย่างเดียว)
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'purchase_bills' and column_name = 'stock_applied') then
    alter table public.purchase_bills add column stock_applied boolean not null default false;
    update public.purchase_bills set stock_applied = true where status in ('posted', 'voided');
  end if;
end $$;

alter table public.purchase_bill_lines
  add column if not exists bill_qty numeric(14,4) check (bill_qty is null or bill_qty > 0),
  add column if not exists bill_unit text check (bill_unit is null or char_length(bill_unit) <= 30),
  add column if not exists pack_size numeric(14,4) not null default 1 check (pack_size > 0),
  add column if not exists cost_total numeric(14,4);
comment on column public.purchase_bill_lines.pack_size is '1 หน่วยบนบิล = กี่หน่วยซื้อของวัตถุดิบ';
comment on column public.purchase_bill_lines.cost_total is 'ต้นทุนบรรทัดหลังเฉลี่ยส่วนลด/VAT (ตั้งค่าตอนอนุมัติ)';

-- เปิด/ปิดโหมด (เจ้าของ/แอดมิน)
create or replace function public.expense_bills_set_enabled(p_store_id uuid, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  select organization_id into v_org from public.stores where id = p_store_id;
  if v_org is null then
    raise exception 'store not found';
  end if;
  if not public.auth_user_role_in_store(v_org, p_store_id, 'admin') then
    raise exception 'only owner/admin can toggle expense bills';
  end if;
  if p_enabled and not public.organization_has_stock_management(v_org) then
    raise exception 'inventory requires manager role and stockManagement access';
  end if;
  update public.stores set expense_bills_enabled = coalesce(p_enabled, false) where id = p_store_id;
  return coalesce(p_enabled, false);
end;
$$;
revoke all on function public.expense_bills_set_enabled(uuid, boolean) from public, anon;
grant execute on function public.expense_bills_set_enabled(uuid, boolean) to authenticated;

create or replace function public.purchase_assert_operator(p_org uuid, p_store uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not public.auth_user_role_in_store(p_org, p_store, 'manager')
     or not public.organization_has_stock_management(p_org) then
    raise exception 'inventory requires manager role and stockManagement access';
  end if;
  if not exists (select 1 from public.stores where id = p_store and (inventory_enabled or expense_bills_enabled)) then
    raise exception 'inventory is not enabled for this store';
  end if;
end;
$$;
revoke all on function public.purchase_assert_operator(uuid, uuid) from public, anon, authenticated;

create or replace function public.purchase_assert_submitter(p_org uuid, p_store uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not public.auth_user_role_in_store(p_org, p_store, 'staff')
     or not public.organization_has_stock_management(p_org) then
    raise exception 'purchase submit requires store membership and stockManagement access';
  end if;
  if not exists (select 1 from public.stores where id = p_store and (inventory_enabled or expense_bills_enabled)) then
    raise exception 'inventory is not enabled for this store';
  end if;
end;
$$;
revoke all on function public.purchase_assert_submitter(uuid, uuid) from public, anon, authenticated;

-- อัปเดตราคาซื้อล่าสุด (ทุกโหมด) + รับเข้าคลัง (เฉพาะสาขาที่เปิดคลัง)
create or replace function public.purchase_apply_stock(p_bill_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_b record;
  v_l record;
  v_p record;
  v_after jsonb := '{}'::jsonb;
  v_resets int := 0;
  v_recv jsonb;
  v_price numeric;
  v_factor numeric := 1;
  v_stock_on boolean;
  v_vat_registered boolean;
begin
  select * into v_b from public.purchase_bills where id = p_bill_id;
  select inventory_enabled into v_stock_on from public.stores where id = v_b.store_id;
  select vat_registered into v_vat_registered from public.store_tax_profiles where store_id = v_b.store_id;
  if v_b.subtotal > 0 then
    v_factor := 1 + (case when coalesce(v_vat_registered, false) and v_b.evidence_kind = 'tax_invoice' then 0 else v_b.vat_amount end
                     - v_b.discount) / v_b.subtotal;
  end if;
  update public.purchase_bill_lines set cost_total = round(greatest(line_total * v_factor, 0), 4) where bill_id = p_bill_id;

  if v_stock_on then
    for v_l in
      select * from public.purchase_bill_lines
       where bill_id = p_bill_id and ingredient_id is not null order by line_no
    loop
      v_recv := public.inventory_receive_line(v_l.ingredient_id, v_l.usage_qty,
        case when v_l.usage_qty > 0 then v_l.cost_total / v_l.usage_qty else 0 end, p_bill_id, p_actor);
      v_after := v_after || jsonb_build_object(v_l.ingredient_id::text, (v_recv->>'after')::numeric);
      if (v_recv->>'reset')::boolean then
        v_resets := v_resets + 1;
      end if;
    end loop;
  end if;
  update public.purchase_bills set stock_applied = coalesce(v_stock_on, false) where id = p_bill_id;

  -- ราคาซื้อล่าสุดต่อหน่วยซื้อ: วัตถุดิบเดียวกันหลายบรรทัด = เฉลี่ยตามจำนวน · ของแถม 0 บาทล้วนไม่ทับราคาเดิม
  -- (ตั้งใจ: last-write-wins ตามเวลาที่อนุมัติ ไม่เรียงตามวันที่ในบิล)
  for v_p in
    select ingredient_id, sum(cost_total) as cost, sum(qty) as qty from public.purchase_bill_lines
     where bill_id = p_bill_id and ingredient_id is not null group by ingredient_id order by ingredient_id
  loop
    v_price := round(v_p.cost / v_p.qty, 2);
    if v_price > 0 and v_price is distinct from (select purchase_price from public.ingredients where id = v_p.ingredient_id) then
      update public.ingredients set purchase_price = v_price, updated_at = now() where id = v_p.ingredient_id;
      insert into public.ingredient_price_history (ingredient_id, purchase_price, recorded_by)
      values (v_p.ingredient_id, v_price, p_actor);
    end if;
  end loop;
  return jsonb_build_object('onHandAfter', v_after, 'negativeResets', v_resets);
end;
$$;
revoke all on function public.purchase_apply_stock(uuid, uuid) from public, anon, authenticated;

create or replace function public.purchase_record_payment(p_bill_id uuid, p_method text, p_actor uuid)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_b record;
  v_other numeric;
  v_ing_amount numeric;
  v_g record;
  v_tx uuid;
  v_label text;
  v_ing_category text;
begin
  select * into v_b from public.purchase_bills where id = p_bill_id;
  v_label := coalesce(v_b.supplier_name, (select name from public.suppliers where id = v_b.supplier_id), 'ไม่ระบุผู้ขาย')
             || coalesce(' #' || v_b.bill_no, '');
  select coalesce(sum(line_total), 0) into v_other from public.purchase_bill_lines
   where bill_id = p_bill_id and expense_category_id is not null;
  v_ing_amount := round(v_b.total - v_other, 2);
  if v_ing_amount < 0 then
    raise exception 'bill total is less than other expenses';
  end if;
  for v_g in
    select c.name, sum(l.line_total) as amount
      from public.purchase_bill_lines l join public.accounting_categories c on c.id = l.expense_category_id
     where l.bill_id = p_bill_id group by c.name
  loop
    if v_g.amount > 0 then
      v_tx := public.resale_record_expense(v_b.organization_id, v_b.store_id, v_g.name, v_g.amount, p_method,
                                           'บิลซื้อ: ' || v_label, p_actor);
      insert into public.purchase_bill_payments (bill_id, kind, transaction_id, amount, method, created_by)
      values (p_bill_id, 'payment', v_tx, v_g.amount, p_method, p_actor);
    end if;
  end loop;
  if v_ing_amount > 0 then
    -- ร้านที่มีหมวด "วัตถุดิบ" อยู่แล้วใช้หมวดเดิม — รายงานรายจ่ายไม่แยกเป็นสองหมวด
    v_ing_category := case when exists (select 1 from public.accounting_categories
      where store_id = v_b.store_id and type = 'expense' and name = 'วัตถุดิบ') then 'วัตถุดิบ' else 'ซื้อวัตถุดิบ' end;
    v_tx := public.resale_record_expense(v_b.organization_id, v_b.store_id, v_ing_category, v_ing_amount, p_method,
                                         'บิลซื้อ: ' || v_label, p_actor);
    insert into public.purchase_bill_payments (bill_id, kind, transaction_id, amount, method, created_by)
    values (p_bill_id, 'payment', v_tx, v_ing_amount, p_method, p_actor);
  end if;
  update public.purchase_bills set payment_status = 'paid', payment_method = p_method, paid_at = now() where id = p_bill_id;
  return v_b.total;
end;
$$;
revoke all on function public.purchase_record_payment(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.purchase_bill_post(p_store_id uuid, p_bill jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_id uuid;
  v_supplier uuid := nullif(p_bill->>'supplierId', '')::uuid;
  v_status text := p_bill->>'paymentStatus';
  v_method text := nullif(p_bill->>'paymentMethod', '');
  v_kind text := coalesce(nullif(p_bill->>'evidenceKind', ''), 'receipt');
  v_discount numeric := coalesce((p_bill->>'discount')::numeric, 0);
  v_vat numeric := coalesce((p_bill->>'vatAmount')::numeric, 0);
  v_total numeric := (p_bill->>'total')::numeric;
  v_subtotal numeric := 0;
  v_el jsonb;
  v_n int := 0;
  v_ing record;
  v_qty numeric;
  v_price numeric;
  v_line numeric;
  v_is_manager boolean;
  v_is_owner boolean;
  v_pending boolean;
  v_expense_mode boolean;
  v_bill_qty numeric;
  v_pack numeric;
  v_images uuid[];
  v_linked int := 0;
  v_applied jsonb := jsonb_build_object('onHandAfter', '{}'::jsonb, 'negativeResets', 0);
begin
  select organization_id into v_org from public.stores where id = p_store_id;
  if v_org is null then
    raise exception 'store not found';
  end if;
  perform public.purchase_assert_submitter(v_org, p_store_id);
  select expense_bills_enabled into v_expense_mode from public.stores where id = p_store_id;
  v_is_manager := public.auth_user_role_in_store(v_org, p_store_id, 'manager');
  v_is_owner := public.auth_user_role_in_store(v_org, p_store_id, 'owner');

  if v_kind not in ('tax_invoice', 'receipt', 'handwritten') then
    raise exception 'invalid evidence kind';
  end if;
  v_pending := not v_is_owner and (v_kind = 'handwritten' or not v_is_manager);

  if p_bill is null or jsonb_typeof(p_bill->'lines') <> 'array'
     or jsonb_array_length(p_bill->'lines') = 0 or jsonb_array_length(p_bill->'lines') > 200 then
    raise exception 'invalid bill lines';
  end if;
  if v_status not in ('paid', 'unpaid') then
    raise exception 'invalid payment status';
  end if;
  if v_status = 'paid' and coalesce(v_method, '') not in ('cash', 'transfer') then
    raise exception 'invalid payout method';
  end if;
  if v_supplier is not null and not exists (
    select 1 from public.suppliers where id = v_supplier and store_id = p_store_id and is_active
  ) then
    raise exception 'supplier not found';
  end if;
  if v_discount < 0 or v_vat < 0 or v_total is null or v_total < 0 then
    raise exception 'invalid bill amounts';
  end if;
  -- ยอดบิลต้องตรงกับบรรทัด: Σ ยอดบรรทัด − ส่วนลด + VAT = ยอดสุทธิ
  select coalesce(sum(round((el->>'lineTotal')::numeric, 2)), 0) into v_subtotal
    from jsonb_array_elements(p_bill->'lines') el;
  if round(v_subtotal - v_discount + v_vat, 2) <> round(v_total, 2) then
    raise exception 'bill total does not match lines';
  end if;
  if jsonb_typeof(coalesce(p_bill->'imageIds', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_bill->'imageIds', '[]'::jsonb)) > 10 then
    raise exception 'invalid bill images';
  end if;
  select coalesce(array_agg(distinct (x)::uuid), '{}') into v_images
    from jsonb_array_elements_text(coalesce(p_bill->'imageIds', '[]'::jsonb)) x;

  insert into public.purchase_bills (organization_id, store_id, supplier_id, supplier_name, bill_no, bill_date,
    evidence_kind, subtotal, discount, vat_amount, total, payment_status, payment_method, due_date, source, note,
    status, posted_by, approved_by, approved_at)
  values (v_org, p_store_id, v_supplier,
    case when v_supplier is null then nullif(btrim(p_bill->>'supplierName'), '') end,
    nullif(btrim(p_bill->>'billNo'), ''), (p_bill->>'billDate')::date,
    v_kind, round(v_subtotal, 2), v_discount, v_vat, round(v_total, 2),
    'unpaid', null, case when v_status = 'unpaid' then nullif(p_bill->>'dueDate', '')::date end,
    case when p_bill->>'source' = 'ai' then 'ai' else 'manual' end,
    nullif(btrim(p_bill->>'note'), ''),
    case when v_pending then 'pending' else 'posted' end, auth.uid(),
    case when v_pending then null else auth.uid() end, case when v_pending then null else now() end)
  returning id into v_id;

  for v_el in select * from jsonb_array_elements(p_bill->'lines') loop
    v_n := v_n + 1;
    v_qty := (v_el->>'qty')::numeric;
    v_price := (v_el->>'unitPrice')::numeric;
    v_line := (v_el->>'lineTotal')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 9999999 or v_price is null or v_price < 0 or v_price > 99999999
       or v_line is null or v_line < 0 or v_line > 99999999 then
      raise exception 'invalid line amounts';
    end if;
    -- หน่วยบนบิล: จำนวนหน่วยซื้อ = จำนวนบนบิล × ขนาดบรรจุ (เช่น 1 ลัง = 12 ลิตร)
    v_pack := coalesce((v_el->>'packSize')::numeric, 1);
    v_bill_qty := coalesce((v_el->>'billQty')::numeric, v_qty);
    if v_pack <= 0 or v_pack > 999999 or v_bill_qty <= 0 or abs(v_bill_qty * v_pack - v_qty) > 0.001 then
      raise exception 'invalid pack size';
    end if;
    if nullif(v_el->>'ingredientId', '') is not null then
      select id, usage_per_purchase into v_ing from public.ingredients
       where id = (v_el->>'ingredientId')::uuid and store_id = p_store_id;
      if v_ing.id is null then
        raise exception 'ingredient not found';
      end if;
      insert into public.purchase_bill_lines (bill_id, line_no, ingredient_id, raw_name, qty, unit_label, unit_price, line_total, usage_qty,
        bill_qty, bill_unit, pack_size)
      values (v_id, v_n, v_ing.id, left(btrim(coalesce(v_el->>'rawName', '')), 200), v_qty, nullif(v_el->>'unitLabel', ''),
              v_price, round(v_line, 2), round(v_qty * v_ing.usage_per_purchase, 4),
              v_bill_qty, left(nullif(btrim(v_el->>'billUnit'), ''), 30), v_pack);
    else
      if not exists (select 1 from public.accounting_categories
                      where id = nullif(v_el->>'expenseCategoryId', '')::uuid and store_id = p_store_id and type = 'expense') then
        raise exception 'expense category not found';
      end if;
      insert into public.purchase_bill_lines (bill_id, line_no, expense_category_id, raw_name, qty, unit_label, unit_price, line_total,
        bill_qty, bill_unit, pack_size)
      values (v_id, v_n, (v_el->>'expenseCategoryId')::uuid, left(btrim(coalesce(v_el->>'rawName', '')), 200), v_qty,
              nullif(v_el->>'unitLabel', ''), v_price, round(v_line, 2),
              v_bill_qty, left(nullif(btrim(v_el->>'billUnit'), ''), 30), v_pack);
    end if;
  end loop;

  -- ผูกรูป: ต้องเป็นรูปของสาขานี้ ยังไม่ผูกบิล และผู้ส่งเป็นคนอัปโหลด (หรือเป็นผู้จัดการ)
  if cardinality(v_images) > 0 then
    update public.purchase_bill_images set bill_id = v_id
     where id = any(v_images) and store_id = p_store_id and bill_id is null
       and (uploaded_by = auth.uid() or v_is_manager);
    get diagnostics v_linked = row_count;
    if v_linked <> cardinality(v_images) then
      raise exception 'bill images not found';
    end if;
  end if;
  -- โหมดแนบบิลจากรายจ่าย: เกิน 100 บาทต้องมีรูปทุกชนิด · ไม่เกิน 100 บาทไม่บังคับ
  if v_expense_mode then
    if round(v_total, 2) > 100 and v_linked = 0 then
      raise exception 'bill over 100 requires a photo';
    end if;
  elsif v_kind = 'handwritten' and v_linked = 0 then
    raise exception 'handwritten bill requires a photo';
  end if;

  if not v_pending then
    v_applied := public.purchase_apply_stock(v_id, auth.uid());
  end if;
  -- จ่ายแล้ว: ลงรายจ่าย/ตัดลิ้นชักทันที แม้รออนุมัติ (เงินออกไปแล้วจริง)
  if v_status = 'paid' then
    perform public.purchase_record_payment(v_id, v_method, auth.uid());
  end if;

  return jsonb_build_object('billId', v_id, 'status', case when v_pending then 'pending' else 'posted' end,
    'onHandAfter', v_applied->'onHandAfter', 'negativeResets', (v_applied->>'negativeResets')::int);
end;
$$;
revoke all on function public.purchase_bill_post(uuid, jsonb) from public, anon;
grant execute on function public.purchase_bill_post(uuid, jsonb) to authenticated;

create or replace function public.purchase_bill_void(p_bill_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_b record;
  v_l record;
  v_stock public.ingredient_stock%rowtype;
  v_p record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_refund numeric := 0;
begin
  select * into v_b from public.purchase_bills where id = p_bill_id for update;
  if v_b.id is null then
    raise exception 'bill not found';
  end if;
  perform public.purchase_assert_operator(v_b.organization_id, v_b.store_id);
  if v_b.status = 'voided' then
    raise exception 'bill is voided';
  end if;
  if v_b.status <> 'posted' then
    raise exception 'bill is not posted';
  end if;
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'void requires a reason';
  end if;

  -- คืนเฉพาะจำนวนที่ซื้อ (ติดลบได้) · ไม่ย้อน negative_reset
  -- ต้นทุนเฉลี่ยคงเดิม (ตั้งใจ: ย้อนสัดส่วนต้นทุนที่ถูกต้องไม่ได้หลังมีการใช้/รับเพิ่มไปแล้ว)
  -- บิลที่อัปเดตราคาอย่างเดียว (ตอนนั้นไม่ได้เปิดคลัง) ไม่มีของให้คืน
  for v_l in select * from public.purchase_bill_lines
    where bill_id = p_bill_id and ingredient_id is not null and v_b.stock_applied order by line_no loop
    select * into v_stock from public.ingredient_stock where ingredient_id = v_l.ingredient_id for update;
    insert into public.ingredient_movements (organization_id, store_id, ingredient_id, movement_type,
      qty_delta, before_qty, after_qty, unit_cost, reason, reference_type, reference_id, actor_id)
    values (v_b.organization_id, v_b.store_id, v_l.ingredient_id, 'receive_void',
      -v_l.usage_qty, v_stock.on_hand, v_stock.on_hand - v_l.usage_qty, v_stock.avg_unit_cost,
      'ยกเลิกบิลซื้อ: ' || v_reason, 'purchase_bill', p_bill_id, auth.uid());
    update public.ingredient_stock set on_hand = on_hand - v_l.usage_qty, updated_at = now()
     where ingredient_id = v_l.ingredient_id;
  end loop;

  -- จ่ายไปแล้ว → บันทึกรายรับคืน (เงินสดเข้าลิ้นชักกลับ) แทนการลบรายจ่าย (ledger ต่อเนื่อง)
  for v_p in select * from public.purchase_bill_payments where bill_id = p_bill_id and kind = 'payment' loop
    perform public.purchase_record_income(p_bill_id, 'void_refund', 'คืนเงินบิลซื้อ', v_p.amount, v_p.method,
      'ยกเลิกบิลซื้อ: ' || v_reason, auth.uid());
    v_refund := v_refund + v_p.amount;
  end loop;

  update public.purchase_bills set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = v_reason
   where id = p_bill_id;
  return jsonb_build_object('billId', p_bill_id, 'refunded', v_refund);
end;
$$;
revoke all on function public.purchase_bill_void(uuid, text) from public, anon;
grant execute on function public.purchase_bill_void(uuid, text) to authenticated;

-- ผู้จัดการแก้วัตถุดิบ/ขนาดบรรจุของบรรทัดในบิลที่รออนุมัติ (ยอดเงินไม่เปลี่ยน) — ระบบจำค่าที่แก้แล้วไว้ใช้ครั้งต่อไป
create or replace function public.purchase_bill_line_fix(p_line_id uuid, p_ingredient_id uuid, p_pack_size numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_l record;
  v_b record;
  v_ing record;
  v_qty numeric;
begin
  select * into v_l from public.purchase_bill_lines where id = p_line_id;
  if v_l.id is null then
    raise exception 'bill not found';
  end if;
  select * into v_b from public.purchase_bills where id = v_l.bill_id for update;
  perform public.purchase_assert_operator(v_b.organization_id, v_b.store_id);
  if v_b.status <> 'pending' then
    raise exception 'bill is not pending';
  end if;
  -- บรรทัดค่าใช้จ่ายอื่นลงบัญชีตามหมวดไปแล้ว จึงเปลี่ยนเป็นวัตถุดิบไม่ได้
  if v_l.ingredient_id is null then
    raise exception 'expense line cannot be changed';
  end if;
  if p_pack_size is null or p_pack_size <= 0 or p_pack_size > 999999 then
    raise exception 'invalid pack size';
  end if;
  select id, purchase_unit, usage_per_purchase into v_ing from public.ingredients
   where id = p_ingredient_id and store_id = v_b.store_id and is_active;
  if v_ing.id is null then
    raise exception 'ingredient not found';
  end if;
  v_qty := round(coalesce(v_l.bill_qty, v_l.qty) * p_pack_size, 4);
  if v_qty <= 0 then
    raise exception 'invalid pack size';
  end if;
  update public.purchase_bill_lines
     set ingredient_id = v_ing.id, bill_qty = coalesce(bill_qty, qty), pack_size = p_pack_size, qty = v_qty,
         unit_label = left(v_ing.purchase_unit, 30), unit_price = round(line_total / v_qty, 4),
         usage_qty = round(v_qty * v_ing.usage_per_purchase, 4)
   where id = p_line_id;
end;
$$;
revoke all on function public.purchase_bill_line_fix(uuid, uuid, numeric) from public, anon;
grant execute on function public.purchase_bill_line_fix(uuid, uuid, numeric) to authenticated;
