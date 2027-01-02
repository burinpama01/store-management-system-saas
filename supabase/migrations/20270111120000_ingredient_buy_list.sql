-- ============================================================
-- เตือนวัตถุดิบใกล้หมด รอบ 3: ของที่ต้องออกไปซื้อ อยู่ในเช็กลิสต์เปิดร้านของบาร์หรือครัว
--
--   * ต้องขึ้นหลัง 20270110120000_ingredient_sales_deduct และขึ้นก่อนโค้ดเว็บ
--   * ปิดไว้ทุกร้าน (ingredient_alert_settings.buy_list_enabled) เจ้าของ/แอดมินเปิดเองรายสาขา
--   * วัตถุดิบหนึ่งอย่างมีรายการค้างได้รายการเดียว ยังไม่ซื้อ = ยกไปวันถัดไปพร้อมจำนวนใหม่ ไม่ขวางการส่งเช็กลิสต์หรือลงเวลาออก
--   * ซื้อแล้ว = สร้างบิลซื้อด้วย purchase_bill_post ตัวเดิมในธุรกรรมเดียวกัน (สิทธิ์ รูป เงินสด การอนุมัติ ใช้กติกาเดิมทั้งหมด)
--     ยอดคลังเพิ่มตอนบิลได้รับอนุมัติเท่านั้น · บิลไม่ผ่าน = รายการกลับมา
--   * ถอยกลับ: ปิด buy_list_enabled · ไม่มีข้อมูลเดิมถูกแก้
-- ============================================================

-- 1) ตั้งค่า ---------------------------------------------------------
alter table public.ingredients
  add column if not exists buy_side text check (buy_side is null or buy_side in ('bar', 'kitchen'));
comment on column public.ingredients.buy_side is 'ของที่ต้องออกไปซื้อขึ้นเช็กลิสต์ฝั่งไหน · null = ตามฝั่งที่ใช้ ถ้าใช้ทั้งสองฝั่งใช้ค่ากลางของสาขา';

alter table public.ingredient_alert_settings
  add column if not exists buy_list_enabled boolean not null default false,
  add column if not exists buy_shared_side text not null default 'bar' check (buy_shared_side in ('bar', 'kitchen')),
  add column if not exists buy_bar_template_id uuid references public.ops_checklist_templates(id) on delete set null,
  add column if not exists buy_kitchen_template_id uuid references public.ops_checklist_templates(id) on delete set null,
  add column if not exists buy_refreshed_at timestamptz not null default '-infinity';
comment on column public.ingredient_alert_settings.buy_shared_side is 'ของที่ใช้ทั้งบาร์และครัว เช่น นม ให้ฝั่งไหนออกไปซื้อ';

-- 2) รายการซื้อ -------------------------------------------------------
create table if not exists public.ingredient_buy_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  ingredient_id   uuid not null references public.ingredients(id) on delete cascade,
  -- main = ทางหลักคือซื้อใกล้ร้าน · backup = ของที่สั่งไว้มาไม่ทัน ซื้อมาใช้ระหว่างรอ
  kind            text not null check (kind in ('main', 'backup')),
  side            text not null check (side in ('bar', 'kitchen')),
  qty             numeric(14,4) not null check (qty > 0),
  note            text,
  -- วันแรกที่ขึ้นรายการ (ตามเวลาสาขา) ใช้บอกว่าค้างมากี่วัน
  first_on        date not null,
  -- open = ยังไม่ซื้อ · bought = ซื้อแล้ว รออนุมัติบิล · done = บิลผ่าน ยอดเข้าแล้ว · gone = ไม่ต้องซื้อแล้ว
  status          text not null default 'open' check (status in ('open', 'bought', 'done', 'gone')),
  bill_id         uuid references public.purchase_bills(id) on delete set null,
  bought_qty      numeric(14,4),
  bought_by       uuid,
  bought_at       timestamptz,
  request_id      uuid,
  -- บิลของรอบก่อนไม่ผ่าน
  returned_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists ingredient_buy_items_open_uq on public.ingredient_buy_items (ingredient_id) where status = 'open';
create index if not exists ingredient_buy_items_store_idx on public.ingredient_buy_items (store_id, status, updated_at desc);
create index if not exists ingredient_buy_items_bill_idx on public.ingredient_buy_items (bill_id) where bill_id is not null;
create index if not exists ingredient_buy_items_request_idx on public.ingredient_buy_items (store_id, request_id) where request_id is not null;
alter table public.ingredient_buy_items enable row level security;
revoke all on table public.ingredient_buy_items from anon, authenticated;
grant all on table public.ingredient_buy_items to service_role;

-- 3) ฝั่งและเช็กลิสต์ที่รายการไปขึ้น -----------------------------------
create or replace function public.ingredient_buy_side(p_ingredient_id uuid, p_override text, p_shared text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(p_override, (select case when s.sides = array['bar'] then 'bar' when s.sides = array['kitchen'] then 'kitchen' end
                                 from (select ingredient_count_sides(p_ingredient_id)::text[] as sides) s), p_shared);
$$;

-- ร้านเลือกเอง · ไม่เลือก = ชุดเปิดร้านชุดแรกที่พื้นที่หรือชื่อบอกว่าเป็นฝั่งนั้น · ไม่มีเลย = null (แอปแสดงเป็นกล่องแยกบนสุด)
create or replace function public.ingredient_buy_template(p_store_id uuid, p_side text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select t.id from ingredient_alert_settings a join ops_checklist_templates t
        on t.id = case p_side when 'bar' then a.buy_bar_template_id else a.buy_kitchen_template_id end and t.store_id = a.store_id and t.is_active
      where a.store_id = p_store_id),
    (select t.id from ops_checklist_templates t
      where t.store_id = p_store_id and t.is_active and t.phase = 'open'
        and (t.area || ' ' || t.name) ~* case p_side when 'bar' then 'บาร์|เครื่องดื่ม|bar' else 'ครัว|อาหาร|kitchen' end
      order by (t.area ~* case p_side when 'bar' then 'บาร์|เครื่องดื่ม|bar' else 'ครัว|อาหาร|kitchen' end) desc, t.sort_order, t.created_at, t.id limit 1));
$$;

-- 4) คิดรายการใหม่ ----------------------------------------------------
create or replace function public.ingredient_buy_refresh(p_store_id uuid, p_now timestamptz default now())
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set ingredient_alert_settings%rowtype;
  v_today date;
begin
  perform pg_advisory_xact_lock(hashtextextended('ingredient-buy:' || p_store_id, 0));
  select a.* into v_set from ingredient_alert_settings a join stores s on s.id = a.store_id
   where a.store_id = p_store_id and a.buy_list_enabled and s.inventory_enabled;
  if not found then return; end if;
  select (p_now at time zone coalesce(nullif(timezone, ''), 'Asia/Bangkok'))::date into v_today from stores where id = p_store_id;

  with rows as materialized (
    select r.ingredient_id,
           case when r.action = 'buy' and r.source = 'nearby' then 'main' when r.short_order_id is not null and r.backup_nearby then 'backup' end as kind,
           case when r.action = 'buy' and r.source = 'nearby' then r.buy_qty else r.short_qty end as qty,
           case when r.action = 'buy' and r.source = 'nearby' then null else r.backup_note end as note,
           -- ยอดเก่าจนต้องนับใหม่: ยังไม่รู้ว่าพอแล้วหรือยัง รายการที่ค้างอยู่จึงยังอยู่
           r.action = 'count' and (r.source = 'nearby' or r.backup_nearby) as keep
      from ingredient_restock_rows(p_store_id) r
  ),
  -- ของหลักมาแล้ว นับแล้วพอ หรือเปลี่ยนไปสั่งร้านส่ง
  gone as (
    update ingredient_buy_items b set status = 'gone', updated_at = now()
     where b.store_id = p_store_id and b.status = 'open'
       and not exists (select 1 from rows n where n.ingredient_id = b.ingredient_id and (n.keep or (n.kind is not null and n.qty > 0)))
  )
  insert into ingredient_buy_items (organization_id, store_id, ingredient_id, kind, side, qty, note, first_on)
  select v_set.organization_id, p_store_id, n.ingredient_id, n.kind, ingredient_buy_side(n.ingredient_id, i.buy_side, v_set.buy_shared_side), n.qty, n.note, v_today
    from rows n join ingredients i on i.id = n.ingredient_id
   where n.kind is not null and n.qty > 0
  on conflict (ingredient_id) where status = 'open' do update
    set kind = excluded.kind, side = excluded.side, qty = excluded.qty, note = excluded.note, updated_at = now()
   where (ingredient_buy_items.kind, ingredient_buy_items.side, ingredient_buy_items.qty, ingredient_buy_items.note)
         is distinct from (excluded.kind, excluded.side, excluded.qty, excluded.note);
  update ingredient_alert_settings set buy_refreshed_at = p_now where store_id = p_store_id;
end;
$$;

-- วันละครั้งต่อสาขา: ไม่มีใครเปิดดูก็ยังรู้ว่าค้างมากี่วัน
create or replace function public.ingredient_buy_refresh_all(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_store uuid;
  v_done int := 0;
begin
  for v_store in
    select a.store_id from ingredient_alert_settings a join stores s on s.id = a.store_id
     where a.buy_list_enabled and s.inventory_enabled
       and (a.buy_refreshed_at at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date
           < (p_now at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date
     order by a.store_id limit 20
  loop
    begin
      perform ingredient_buy_refresh(v_store, p_now);
      v_done := v_done + 1;
    exception when others then
      raise warning 'ingredient_buy_refresh %: %', v_store, sqlerrm;
      -- สาขาที่มีปัญหาไม่ถูกลองซ้ำทุกนาทีและไม่ขวางสาขาอื่น
      update ingredient_alert_settings set buy_refreshed_at = p_now where store_id = v_store;
    end;
  end loop;
  return v_done;
end;
$$;

-- 5) บิลเปลี่ยนสถานะ → รายการตาม --------------------------------------
create or replace function public.ingredient_buy_bill_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'posted' then
    update ingredient_buy_items set status = 'done', updated_at = now() where bill_id = new.id and status = 'bought';
  elsif old.status = 'pending' then
    -- ไม่ผ่านหรือยกเลิกก่อนอนุมัติ: กลับมาให้ซื้อใหม่ เว้นแต่มีรายการใหม่ของสิ่งเดียวกันขึ้นแล้ว
    update ingredient_buy_items b set status = 'open', bill_id = null, bought_qty = null, bought_by = null, bought_at = null, returned_at = now(), updated_at = now()
     where b.bill_id = new.id and b.status = 'bought'
       and not exists (select 1 from ingredient_buy_items x where x.ingredient_id = b.ingredient_id and x.status = 'open');
    update ingredient_buy_items set status = 'gone', updated_at = now() where bill_id = new.id and status = 'bought';
  elsif new.status = 'voided' then
    -- ยกเลิกหลังอนุมัติ: ยอดคลังถูกหักกลับแล้ว ถ้ายังไม่พอรายการใหม่จะขึ้นเอง
    update ingredient_buy_items set status = 'gone', updated_at = now() where bill_id = new.id and status = 'done';
  end if;
  return null;
exception when others then
  -- รายการซื้อเป็นตัวช่วย ต้องไม่ทำให้อนุมัติหรือยกเลิกบิลไม่ได้
  raise warning 'ingredient_buy_bill_changed %: %', new.id, sqlerrm;
  return null;
end;
$$;
drop trigger if exists purchase_bills_buy_list on public.purchase_bills;
create trigger purchase_bills_buy_list
  after update of status on public.purchase_bills
  for each row when (new.status is distinct from old.status)
  execute function public.ingredient_buy_bill_changed();

-- 6) RPC ------------------------------------------------------------
-- พนักงานขึ้นไป · ไม่มีราคาหรือต้นทุนในคำตอบ
create or replace function public.ingredient_buy_sheet(p_store_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', false);
  v_set ingredient_alert_settings%rowtype;
  v_today date;
  v_tz text;
  v_bar uuid;
  v_kitchen uuid;
begin
  select a.* into v_set from ingredient_alert_settings a join stores s on s.id = a.store_id
   where a.store_id = p_store_id and a.buy_list_enabled and s.inventory_enabled and v_org is not null;
  if not found then return jsonb_build_object('enabled', false, 'items', '[]'::jsonb, 'bought', '[]'::jsonb); end if;
  if v_set.buy_refreshed_at < clock_timestamp() - interval '20 seconds' then perform ingredient_buy_refresh(p_store_id, clock_timestamp()); end if;
  select coalesce(nullif(timezone, ''), 'Asia/Bangkok') into v_tz from stores where id = p_store_id;
  v_today := (now() at time zone v_tz)::date;
  v_bar := ingredient_buy_template(p_store_id, 'bar');
  v_kitchen := ingredient_buy_template(p_store_id, 'kitchen');
  return jsonb_build_object(
    'enabled', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'itemId', b.id, 'ingredientId', b.ingredient_id, 'name', i.name,
        'purchaseUnit', i.purchase_unit, 'usageUnit', i.usage_unit, 'usagePerPurchase', i.usage_per_purchase,
        'kind', b.kind, 'side', b.side, 'templateId', case b.side when 'bar' then v_bar else v_kitchen end,
        'qty', b.qty, 'note', b.note, 'waitingDays', greatest(v_today - b.first_on, 0), 'returned', b.returned_at is not null)
        order by b.first_on, i.name)
      from ingredient_buy_items b join ingredients i on i.id = b.ingredient_id
     where b.store_id = p_store_id and b.status = 'open'), '[]'::jsonb),
    -- รออนุมัติทั้งหมด + ที่ผ่านแล้ววันนี้
    'bought', coalesce((
      select jsonb_agg(jsonb_build_object(
        'itemId', b.id, 'ingredientId', b.ingredient_id, 'name', i.name, 'purchaseUnit', i.purchase_unit, 'usageUnit', i.usage_unit, 'usagePerPurchase', i.usage_per_purchase,
        'side', b.side, 'templateId', case b.side when 'bar' then v_bar else v_kitchen end,
        'qty', b.bought_qty, 'approved', b.status = 'done', 'boughtBy', b.bought_by, 'boughtAt', b.bought_at) order by b.bought_at desc, i.name)
      from ingredient_buy_items b join ingredients i on i.id = b.ingredient_id
     where b.store_id = p_store_id and (b.status = 'bought' or (b.status = 'done' and (b.bought_at at time zone v_tz)::date = v_today))), '[]'::jsonb));
end;
$$;

-- ติ๊กว่าซื้อแล้ว: ล็อกรายการ + สร้างบิลในธุรกรรมเดียว สองคนกดพร้อมกันได้บิลเดียว
create or replace function public.ingredient_buy_submit(p_store_id uuid, p_bill jsonb, p_item_ids uuid[], p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_open int;
  v_old record;
  v_posted jsonb;
begin
  perform ingredient_count_guard(p_store_id, 'staff', true);
  if not exists (select 1 from ingredient_alert_settings where store_id = p_store_id and buy_list_enabled) then raise exception 'buy_list_off'; end if;
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(p_item_ids) x where x is not null;
  if p_request_id is null or cardinality(v_ids) not between 1 and 30 or jsonb_typeof(p_bill->'lines') is distinct from 'array' then raise exception 'buy_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ingredient-buy:' || p_store_id, 0));

  select b.bill_id, b.status into v_old from ingredient_buy_items b where b.store_id = p_store_id and b.request_id = p_request_id order by b.status limit 1;
  if found then
    return jsonb_build_object('repeated', true, 'billId', v_old.bill_id, 'status', case when v_old.status = 'done' then 'posted' else 'pending' end, 'negativeResets', 0);
  end if;
  select count(*) into v_open from (select 1 from ingredient_buy_items where id = any(v_ids) and store_id = p_store_id and status = 'open' for update) x;
  if v_open <> cardinality(v_ids) then raise exception 'buy_taken'; end if;
  -- บิลต้องมีครบทุกอย่างที่ติ๊ก และไม่มีของอื่นปน (ของอื่นลงที่หน้าบิลซื้อ)
  if exists (
    (select ingredient_id from ingredient_buy_items where id = any(v_ids)
     except select nullif(l->>'ingredientId', '')::uuid from jsonb_array_elements(p_bill->'lines') l)
    union all
    (select nullif(l->>'ingredientId', '')::uuid from jsonb_array_elements(p_bill->'lines') l
     except select ingredient_id from ingredient_buy_items where id = any(v_ids))
  ) then raise exception 'buy_invalid'; end if;

  v_posted := purchase_bill_post(p_store_id, p_bill);
  update ingredient_buy_items b
     set status = case when v_posted->>'status' = 'posted' then 'done' else 'bought' end,
         bill_id = (v_posted->>'billId')::uuid, bought_by = auth.uid(), bought_at = now(), request_id = p_request_id, returned_at = null, updated_at = now(),
         bought_qty = (select sum((l->>'qty')::numeric) * i.usage_per_purchase from jsonb_array_elements(p_bill->'lines') l where (l->>'ingredientId')::uuid = b.ingredient_id)
    from ingredients i
   where b.id = any(v_ids) and i.id = b.ingredient_id;
  -- ซื้อมาไม่พอ: รายการที่เหลือขึ้นใหม่ในการโหลดครั้งถัดไป
  update ingredient_alert_settings set buy_refreshed_at = '-infinity' where store_id = p_store_id;
  return v_posted || jsonb_build_object('repeated', false);
end;
$$;

create or replace function public.ingredient_buy_settings(p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_set ingredient_alert_settings%rowtype;
begin
  perform ingredient_count_guard(p_store_id, 'manager', false);
  select * into v_set from ingredient_alert_settings where store_id = p_store_id;
  return jsonb_build_object(
    'enabled', coalesce(v_set.buy_list_enabled, false), 'sharedSide', coalesce(v_set.buy_shared_side, 'bar'),
    'barTemplateId', v_set.buy_bar_template_id, 'kitchenTemplateId', v_set.buy_kitchen_template_id,
    'autoBarTemplateId', ingredient_buy_template(p_store_id, 'bar'), 'autoKitchenTemplateId', ingredient_buy_template(p_store_id, 'kitchen'),
    'opsEnabled', (select operations_enabled from stores where id = p_store_id),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'area', t.area) order by t.sort_order, t.name)
                             from ops_checklist_templates t where t.store_id = p_store_id and t.is_active and t.phase = 'open'), '[]'::jsonb));
end;
$$;

create or replace function public.ingredient_buy_configure(p_store_id uuid, p_enabled boolean, p_shared_side text, p_bar_template uuid, p_kitchen_template uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'admin', coalesce(p_enabled, false));
begin
  if p_enabled is null or p_shared_side is null or p_shared_side not in ('bar', 'kitchen') then raise exception 'buy_invalid'; end if;
  if p_enabled and not (select operations_enabled from stores where id = p_store_id) then raise exception 'buy_ops_disabled'; end if;
  if exists (select 1 from unnest(array[p_bar_template, p_kitchen_template]) x
              where x is not null and not exists (select 1 from ops_checklist_templates t where t.id = x and t.store_id = p_store_id)) then
    raise exception 'buy_invalid';
  end if;
  insert into ingredient_alert_settings (store_id, organization_id, buy_list_enabled, buy_shared_side, buy_bar_template_id, buy_kitchen_template_id, updated_by)
  values (p_store_id, v_org, p_enabled, p_shared_side, p_bar_template, p_kitchen_template, auth.uid())
  on conflict (store_id) do update
    set buy_list_enabled = excluded.buy_list_enabled, buy_shared_side = excluded.buy_shared_side, buy_bar_template_id = excluded.buy_bar_template_id,
        buy_kitchen_template_id = excluded.buy_kitchen_template_id, updated_by = excluded.updated_by, buy_refreshed_at = '-infinity';
end;
$$;

revoke all on function public.ingredient_buy_side(uuid, text, text) from public, anon, authenticated;
revoke all on function public.ingredient_buy_template(uuid, text) from public, anon, authenticated;
revoke all on function public.ingredient_buy_refresh(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_buy_refresh_all(timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_buy_bill_changed() from public, anon, authenticated;
revoke all on function public.ingredient_buy_sheet(uuid) from public, anon;
revoke all on function public.ingredient_buy_submit(uuid, jsonb, uuid[], uuid) from public, anon;
revoke all on function public.ingredient_buy_settings(uuid) from public, anon;
revoke all on function public.ingredient_buy_configure(uuid, boolean, text, uuid, uuid) from public, anon;
grant execute on function public.ingredient_buy_sheet(uuid) to authenticated, service_role;
grant execute on function public.ingredient_buy_submit(uuid, jsonb, uuid[], uuid) to authenticated, service_role;
grant execute on function public.ingredient_buy_settings(uuid) to authenticated, service_role;
grant execute on function public.ingredient_buy_configure(uuid, boolean, text, uuid, uuid) to authenticated, service_role;

-- 7) งานรายนาทีเดิม เพิ่มการยกรายการค้างข้ามวัน ---------------------------
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ingredient-alerts') then
    perform cron.unschedule('ingredient-alerts');
  end if;
end $$;
select cron.schedule(
  'ingredient-alerts',
  '* * * * *',
  $job$
  select public.ingredient_usage_apply_all();
  select public.ingredient_buy_refresh_all();
  select net.http_post(
    url := 'https://www.store-os.online/api/operations/cron/ingredient-alerts',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-closing-summary-key',
      (select decrypted_secret from vault.decrypted_secrets where name = 'closing_summary_cron_key' limit 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where public.ingredient_notice_waiting();
  $job$
);
