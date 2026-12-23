-- รอบ 4 (เช็คบิล/หน้าลูกค้า)
-- 1) consolidate_table_bill: เหมือน 20260918040000 ทุกอย่าง ยกเว้นส่วนลด — เดิมใช้ส่วนลดของตั๋วเท่านั้น
--    ถอยจากหน้าจ่ายเงินแล้วเช็คบิลซ้ำ ส่วนลดของบิลรวมเดิมจึงหายและยอดสูงขึ้น
-- 2) คำขอของโต๊ะ (ขอเช็คบิล/เรียกพนักงาน) ปิดเองเมื่อจ่ายครบหรือปิดโต๊ะ — ลูกค้ารอบใหม่ไม่เห็นคำขอเก่า
-- additive: โค้ดรุ่นก่อนใช้ต่อได้ ขึ้นก่อนหรือหลัง deploy ก็ได้

create or replace function public.consolidate_table_bill(
  p_store_id uuid,
  p_table_id uuid,
  p_table_bill_key text,
  p_order_number text,
  p_pos_order_id uuid default null,
  p_ticket_id uuid default null,
  p_ticket_updated_at timestamptz default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_table_number text;
  v_existing uuid;
  v_target uuid;
  v_sources uuid[];
  v_qr_sources uuid[];
  v_pos public.orders%rowtype;
  v_ticket public.pos_saved_tickets%rowtype;
  v_prep text;
  v_discount numeric := 0;
  v_subtotal numeric;
  v_rank integer;
begin
  if v_actor is null then
    raise exception 'ต้องเข้าสู่ระบบก่อน';
  end if;
  if p_table_bill_key is null or length(p_table_bill_key) < 8 or length(p_table_bill_key) > 120 then
    raise exception 'คำขอรวมบิลไม่ถูกต้อง';
  end if;

  select organization_id into v_org
  from public.stores
  where id = p_store_id and is_active = true;
  if not found then
    raise exception 'ไม่พบร้าน';
  end if;
  if not public.auth_user_has_permission(v_org, p_store_id, 'pos.use') then
    raise exception 'ไม่มีสิทธิ์เช็คบิล';
  end if;

  -- replay ของคำขอเดิม
  select id into v_existing
  from public.orders
  where store_id = p_store_id and table_bill_key = p_table_bill_key;
  if found then
    return v_existing;
  end if;

  select number into v_table_number
  from public.tables
  where id = p_table_id and store_id = p_store_id
  for update;
  if not found then
    raise exception 'โต๊ะไม่ถูกต้อง';
  end if;

  -- ตั๋วของโต๊ะถูก "ใช้" ใน transaction เดียวกับการรวมบิล: ล็อก + ตรวจเวอร์ชัน (กันสองเครื่อง
  -- เช็คบิลตั๋วเดียวกันซ้ำ) แล้วล้างรายการท้าย function — ล้มตรงไหนย้อนทั้งหมด
  if p_pos_order_id is not null and p_ticket_id is null then
    raise exception 'รายการจากตั๋วต้องระบุตั๋ว';
  end if;
  if p_ticket_id is not null then
    select * into v_ticket
    from public.pos_saved_tickets
    where id = p_ticket_id and store_id = p_store_id
    for update;
    if not found or v_ticket.table_id is distinct from p_table_id then
      raise exception 'ตั๋วของโต๊ะไม่ถูกต้อง';
    end if;
    if p_ticket_updated_at is null or v_ticket.updated_at is distinct from p_ticket_updated_at then
      raise exception 'ตั๋วถูกแก้ไขระหว่างเช็คบิล — กดชำระอีกครั้ง';
    end if;
  end if;

  -- ออเดอร์ QR ที่เปิดอยู่ของโต๊ะ (ล็อกไว้กันลูกค้าสั่ง/ยกเลิกแทรก)
  select coalesce(array_agg(o.id order by o.created_at), '{}')
  into v_qr_sources
  from (
    select id, created_at
    from public.orders
    where store_id = p_store_id
      and table_id = p_table_id
      and status = 'open'
      and qr_order_source = true
      and merged_into_order_id is null
    for update
  ) o;
  -- หมายเหตุ: บิลรวมที่ยังไม่จ่าย (เช่น พนักงานยกเลิกหน้าจ่ายเงิน) เป็นออเดอร์ QR-source เปิดอยู่
  -- จึงถูกรวมซ้ำได้ — provenance ตามต่อหลายชั้นผ่าน order_stock_reference_ids (recursive)

  if exists (
    select 1 from public.orders
    where id = any(v_qr_sources) and stock_state = 'reserved'
  ) then
    raise exception 'ยังมีออเดอร์ที่ครัวยังไม่รับ — รับหรือปฏิเสธก่อนเช็คบิล';
  end if;

  -- ออเดอร์ QR ยุคก่อน Stock Pool cutover ใช้ provenance แบบ marker ผูกกับออเดอร์เดิม ย้ายไม่ได้
  if exists (
    select 1 from public.order_item_stock_pool_cutover_provenance cp
    where cp.order_id = any(v_qr_sources)
  ) then
    raise exception 'มีออเดอร์เก่าก่อนระบบ Stock Pool — เช็คบิลแยกทีละออเดอร์';
  end if;

  v_sources := v_qr_sources;

  -- บิลรวมเดิมที่พนักงานถอยออกมาถูกรวมซ้ำ: ส่วนลดที่ให้ไว้แล้วต้องตามมาด้วย
  select coalesce(sum(greatest(coalesce(discount, 0), 0)), 0)
  into v_discount
  from public.orders
  where id = any(v_qr_sources);

  if p_pos_order_id is not null then
    select * into v_pos
    from public.orders
    where id = p_pos_order_id
      and store_id = p_store_id
      and table_id = p_table_id
      and status in ('open', 'pending_payment')
      and coalesce(qr_order_source, false) = false
      and merged_into_order_id is null
    for update;
    if not found then
      raise exception 'ออเดอร์จากตั๋วไม่ถูกต้อง';
    end if;

    -- รายการหน้าร้านตัดสต๊อกตอนรวมบิล (บิลรวมเป็น QR-source → ชำระแล้วไม่ตัดซ้ำ)
    perform public.snapshot_order_item_stock_pools(p_pos_order_id, p_store_id, v_org);
    perform public.commit_order_stock_now(p_pos_order_id, p_store_id, v_org, v_actor);
    v_discount := v_discount + coalesce(v_pos.discount, 0);
    v_sources := v_sources || p_pos_order_id;
  end if;

  if coalesce(array_length(v_sources, 1), 0) = 0 then
    raise exception 'โต๊ะนี้ไม่มีรายการให้เช็คบิล';
  end if;

  -- สถานะครัวของบิลรวม = ออเดอร์ QR ที่ช้าที่สุด (ไม่มี QR = done)
  select min(case prep_status
      when 'new' then 1 when 'preparing' then 2 when 'ready' then 3
      when 'served' then 4 else 5 end)
  into v_rank
  from public.orders
  where id = any(v_qr_sources);
  v_prep := case coalesce(v_rank, 5)
    when 1 then 'new' when 2 then 'preparing' when 3 then 'ready'
    when 4 then 'served' else 'done' end;

  insert into public.orders (
    organization_id, store_id, order_number, status, table_id, table_number,
    cashier_id, subtotal, discount, total, qr_order_source, stock_state,
    prep_status, table_bill_key
  ) values (
    v_org, p_store_id, p_order_number, 'open', p_table_id, v_table_number,
    v_actor, 0, 0, 0, true, 'committed',
    v_prep, p_table_bill_key
  )
  returning id into v_target;

  update public.order_items
  set order_id = v_target
  where order_id = any(v_sources);

  -- ไม่แก้ ledger: sale movement ยังอ้างออเดอร์ต้นทาง — provenance ของบิลรวมตามผ่าน
  -- merged_into_order_id (order_stock_reference_ids)

  update public.orders
  set status = 'cancelled',
      merged_into_order_id = v_target,
      updated_at = now()
  where id = any(v_sources);

  select coalesce(sum(total_price), 0)
  into v_subtotal
  from public.order_items
  where order_id = v_target and coalesce(voided, false) = false;

  v_discount := least(greatest(v_discount, 0), v_subtotal);

  update public.orders
  set subtotal = round(v_subtotal, 2),
      discount = round(v_discount, 2),
      total = round(v_subtotal - v_discount, 2),
      updated_at = now()
  where id = v_target;

  if p_ticket_id is not null then
    update public.pos_saved_tickets
    set cart_snapshot = jsonb_build_object(
          'storeId', p_store_id, 'items', '[]'::jsonb, 'subtotal', 0, 'discount', 0, 'total', 0
        ),
        updated_by_user_id = v_actor
    where id = p_ticket_id;
  end if;

  return v_target;
end;
$$;

revoke all on function public.consolidate_table_bill(uuid, uuid, text, text, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.consolidate_table_bill(uuid, uuid, text, text, uuid, uuid, timestamptz) to authenticated;

-- จ่ายครบทั้งโต๊ะ → ปิดคำขอเช็คบิล
create or replace function public.resolve_bill_request_on_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.orders
    where store_id = new.store_id
      and table_id = new.table_id
      and id <> new.id
      and qr_order_source = true
      and status in ('open', 'pending_payment')
  ) then
    return null;
  end if;
  update public.service_requests
  set status = 'resolved', resolved_at = now(), resolved_by_user_id = auth.uid()
  where store_id = new.store_id
    and table_id = new.table_id
    and type = 'request_bill'
    and status = 'pending';
  return null;
exception when others then
  -- คำขอค้างแก้ทีหลังได้ แต่การรับเงินต้องไม่ล้มเพราะเรื่องนี้
  raise warning 'resolve_bill_request_on_paid: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.resolve_bill_request_on_paid() from public, anon, authenticated;

drop trigger if exists orders_resolve_bill_request on public.orders;
create trigger orders_resolve_bill_request
  after update of status on public.orders
  for each row
  when (new.status = 'paid' and old.status is distinct from 'paid' and new.table_id is not null)
  execute function public.resolve_bill_request_on_paid();

-- ปิดโต๊ะ (จบรอบ) → ปิดคำขอที่ค้างทั้งหมดของโต๊ะ
create or replace function public.resolve_service_requests_on_table_close()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.service_requests
  set status = 'resolved', resolved_at = now(), resolved_by_user_id = auth.uid()
  where store_id = new.store_id
    and table_id = new.id
    and status = 'pending';
  return null;
exception when others then
  raise warning 'resolve_service_requests_on_table_close: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.resolve_service_requests_on_table_close() from public, anon, authenticated;

drop trigger if exists tables_resolve_service_requests on public.tables;
create trigger tables_resolve_service_requests
  after update of session_started_at on public.tables
  for each row
  when (old.session_started_at is not null and new.session_started_at is null)
  execute function public.resolve_service_requests_on_table_close();
