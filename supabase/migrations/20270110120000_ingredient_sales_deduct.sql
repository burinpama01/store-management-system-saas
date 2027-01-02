-- ============================================================
-- เตือนวัตถุดิบใกล้หมด รอบ 2: ขายแล้วตัดยอดตามสูตร · เตือนแก้วสุดท้าย · ของที่ใช้เอง · ของเสียเป็นบาท · ต้นทุนเฉลี่ย
--
--   * ต้องขึ้นหลัง 20270109120000_ingredient_low_stock และขึ้นก่อนโค้ดเว็บ
--   * ปิดไว้ทุกร้าน: stores.recipe_stock_mode มีค่าใหม่ 'deduct' ที่เจ้าของ/แอดมินต้องเปิดเอง และต้องเปิดคลังก่อน
--     ร้านที่เป็น off หรือ record ทำงานเหมือนเดิมทุกอย่าง
--   * การขายไม่แตะยอดคลังเอง: ตอนขายจดลง ingredient_usage เหมือนเดิม แล้วงานทุก 1 นาทีค่อยตัดยอดรวมเป็นก้อน
--     การตัดหรือการเตือนล้ม การขายยังผ่าน และลองใหม่เองในนาทีถัดไป
--   * ก่อนนับสต็อก รับของเข้า หรือปรับยอด ระบบตัดของที่ขายค้างอยู่ให้ก่อนเสมอ ยอดที่เทียบกันจึงเป็นเวลาเดียวกัน
--   * ต้นทุนถูกจดไว้กับทุกแถวตอนที่ใช้ ราคาเปลี่ยนทีหลัง รายงานเก่าไม่เปลี่ยน
--   * ถอยกลับ: ตั้ง recipe_stock_mode กลับเป็น record หรือ off ยอดหยุดเปลี่ยนทันที ประวัติอยู่ครบ
-- ============================================================

-- 1) สวิตช์ -----------------------------------------------------------
alter table public.stores
  add column if not exists recipe_deduct_started_at timestamptz,
  add column if not exists recipe_deduct_ended_at timestamptz;
alter table public.stores drop constraint if exists stores_recipe_stock_mode_check;
alter table public.stores
  add constraint stores_recipe_stock_mode_check check (recipe_stock_mode in ('off', 'record', 'deduct'));
comment on column public.stores.recipe_stock_mode is
  'off = ไม่ทำอะไร · record = จดการใช้วัตถุดิบตามสูตรโดยไม่ตัดยอด · deduct = จดและตัดยอดคลัง';

create or replace function public.recipe_usage_set_mode(p_store_id uuid, p_mode text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_inventory boolean;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  select organization_id, inventory_enabled into v_org, v_inventory from stores where id = p_store_id;
  if v_org is null then
    raise exception 'store not found';
  end if;
  if not auth_user_role_in_store(v_org, p_store_id, 'admin') then
    raise exception 'only owner/admin can toggle recipe usage';
  end if;
  if p_mode is null or p_mode not in ('off', 'record', 'deduct') then
    raise exception 'invalid recipe stock mode';
  end if;
  if p_mode <> 'off' and not organization_has_stock_management(v_org) then
    raise exception 'recipe usage requires stockManagement access';
  end if;
  if p_mode = 'deduct' and not v_inventory then
    raise exception 'recipe deduct requires inventory enabled';
  end if;
  -- ค่าเดิมทางขวาทุกช่อง: จดต่อเนื่องจาก record ไป deduct ไม่เริ่มนับวันใหม่
  update stores
     set recipe_stock_mode = p_mode,
         recipe_usage_started_at = case when p_mode <> 'off' and recipe_stock_mode = 'off' then now() else recipe_usage_started_at end,
         recipe_usage_ended_at = case when p_mode <> 'off' then null else now() end,
         recipe_deduct_started_at = case when p_mode = 'deduct' then now() else recipe_deduct_started_at end,
         recipe_deduct_ended_at = case when p_mode = 'deduct' then null when recipe_stock_mode = 'deduct' then now() else recipe_deduct_ended_at end
   where id = p_store_id and recipe_stock_mode <> p_mode;
  return p_mode;
end;
$$;
revoke all on function public.recipe_usage_set_mode(uuid, text) from public, anon;
grant execute on function public.recipe_usage_set_mode(uuid, text) to authenticated;

-- 2) สมุดจดการใช้: ต้นทุนตอนใช้ + สถานะการตัดยอด ------------------------
alter table public.ingredient_usage
  add column if not exists unit_cost numeric(14,6) check (unit_cost is null or unit_cost >= 0),
  add column if not exists unit_qty numeric(16,4),
  add column if not exists deduct boolean not null default false,
  add column if not exists applied_at timestamptz;
comment on column public.ingredient_usage.unit_cost is 'ต้นทุนต่อหน่วยใช้ ณ ตอนใช้ · null = จดก่อนมีช่องนี้';
comment on column public.ingredient_usage.unit_qty is 'ใช้ต่อ 1 แก้ว/จาน (คิดแก้วสุดท้าย)';
comment on column public.ingredient_usage.deduct is 'จดตอนร้านเปิดตัดยอด และวัตถุดิบมียอดคลังแล้ว';
create index if not exists ingredient_usage_to_apply_idx on public.ingredient_usage (store_id) where deduct and applied_at is null;

alter table public.ingredient_movements drop constraint if exists ingredient_movements_movement_type_check;
alter table public.ingredient_movements add constraint ingredient_movements_movement_type_check
  check (movement_type in (
    'opening', 'manual_adjust', 'receive', 'receive_void', 'negative_reset',
    'sale_usage', 'sale_restore', 'waste', 'count_adjust', 'own_use', 'own_use_void'
  ));

-- ยอดลดเองตามการใช้ (ไม่ใช่คนตั้งยอดหรือรับของ)
create or replace function public.ingredient_is_use_movement(p_type text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_type in ('sale_usage', 'sale_restore', 'waste', 'own_use', 'own_use_void');
$$;
revoke all on function public.ingredient_is_use_movement(text) from public, anon, authenticated;

-- ต้นทุนต่อหน่วยใช้ตอนนี้: ร้านที่ตัดยอดจริงใช้ต้นทุนเฉลี่ยของของที่เหลือ (ซื้อแก้วสองทางราคาไม่เท่ากัน ต้นทุนไม่กระโดด)
-- ร้านอื่นใช้ราคาซื้อล่าสุดเหมือนเดิม เพราะยอดไม่ลดตามการขาย ค่าเฉลี่ยจึงยังไม่ถูก
create or replace function public.ingredient_cost_now(p_ingredient_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select round(case
           when s.recipe_stock_mode = 'deduct' and s.inventory_enabled and st.on_hand > 0 and st.avg_unit_cost > 0 then st.avg_unit_cost
           else i.purchase_price / i.usage_per_purchase end, 6)
    from ingredients i
    join stores s on s.id = i.store_id
    left join ingredient_stock st on st.ingredient_id = i.id
   where i.id = p_ingredient_id;
$$;
revoke all on function public.ingredient_cost_now(uuid) from public, anon, authenticated;

create or replace function public.costing_plate_cost(p_product_id uuid, p_variant_id uuid, p_option_ids uuid[])
returns table (unit_cost numeric, packaging_cost numeric)
language sql
stable
set search_path = public
as $$
  with lines as (
    select rl.quantity * (case
             when s.recipe_stock_mode = 'deduct' then ingredient_cost_now(i.id)
             else i.purchase_price / i.usage_per_purchase end / (i.yield_pct / 100)) as line_cost
      from costing_recipe_lines(p_product_id, p_variant_id, p_option_ids) rl
      join ingredients i on i.id = rl.ingredient_id
      join stores s on s.id = i.store_id
  )
  select
    (select round(sum(line_cost), 4) from lines) as unit_cost,
    (select pcs.packaging_cost from product_cost_settings pcs where pcs.product_id = p_product_id) as packaging_cost;
$$;
revoke all on function public.costing_plate_cost(uuid, uuid, uuid[]) from public, anon, authenticated;

-- กลับรายการ: เหมือนเดิม เพิ่มการแบกต้นทุนเฉลี่ยของแถวเดิม และแยกของที่ตัดยอดแล้วกับที่จดอย่างเดียว
-- (ขายตอนจดอย่างเดียว แล้วยกเลิกหลังเปิดตัดยอด ต้องไม่ทำให้ยอดเพิ่มขึ้นมาเฉย ๆ)
create or replace function public.ingredient_usage_reverse(p_item_id uuid, p_fraction numeric, p_basis text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  with open_qty as (
    select u.organization_id, u.store_id, u.ingredient_id, u.product_id, u.order_id, u.side, u.deduct,
           bool_or(u.is_estimated) as is_estimated, max(u.unit_qty) as unit_qty,
           round(sum(u.qty * u.unit_cost) / nullif(sum(u.qty) filter (where u.unit_cost is not null), 0), 6) as unit_cost,
           round(sum(u.qty) * least(greatest(p_fraction, 0), 1), 4) as qty
      from public.ingredient_usage u
     where u.order_item_id = p_item_id and u.kind in ('use', 'restore')
     group by u.organization_id, u.store_id, u.ingredient_id, u.product_id, u.order_id, u.side, u.deduct
  )
  insert into public.ingredient_usage (organization_id, store_id, ingredient_id, product_id, order_id, order_item_id, side,
                                       kind, qty, basis, is_estimated, unit_cost, unit_qty, deduct)
  select o.organization_id, o.store_id, o.ingredient_id, o.product_id, o.order_id, p_item_id, o.side,
         k.kind, o.qty * k.sign, p_basis, o.is_estimated, greatest(o.unit_cost, 0), o.unit_qty, o.deduct
    from open_qty o
    join (values ('restore', -1), ('waste', 1)) k(kind, sign) on k.kind = 'restore' or p_basis is not null
   where o.qty > 0;
$$;
revoke all on function public.ingredient_usage_reverse(uuid, numeric, text) from public, anon, authenticated;

create or replace function public.ingredient_usage_record(
  p_item public.order_items, p_units numeric, p_org uuid, p_store uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_options uuid[];
  v_estimated boolean;
  v_side text;
  v_deduct boolean;
begin
  -- เบียร์/ขนม/ฝากขายใช้สต็อกสินค้าของตัวเอง · วันขายแพ็กล่วงหน้ายังไม่ได้ใช้ของ (จดตอนลูกค้ามาใช้สิทธิ์)
  if not exists (select 1 from products p where p.id = p_item.product_id and p.sourcing_mode = 'made')
     or exists (select 1 from prepaid_pass_plans pl where pl.sale_product_id = p_item.product_id) then
    return;
  end if;
  select o.option_ids, o.is_estimated into v_options, v_estimated
    from ingredient_usage_options(p_item.product_id, p_item.modifiers) o;
  select ks.stock_side into v_side from kitchen_stations ks where ks.id = p_item.kitchen_station_id;
  select s.recipe_stock_mode = 'deduct' and s.inventory_enabled into v_deduct from stores s where s.id = p_store;

  insert into ingredient_usage (organization_id, store_id, ingredient_id, product_id, order_id, order_item_id, side, kind, qty,
                                is_estimated, unit_cost, unit_qty, deduct)
  select p_org, p_store, x.ingredient_id, p_item.product_id, p_item.order_id, p_item.id, v_side, 'use',
         round(x.per_unit * p_units, 4), v_estimated, ingredient_cost_now(x.ingredient_id), round(x.per_unit, 4), v_deduct
    from (
      select rl.ingredient_id, rl.quantity / (i.yield_pct / 100) as per_unit
        from costing_recipe_lines(p_item.product_id, p_item.variant_id, v_options) rl
        join ingredients i on i.id = rl.ingredient_id
    ) x
   where round(x.per_unit * p_units, 4) > 0;
end;
$$;
revoke all on function public.ingredient_usage_record(public.order_items, numeric, uuid, uuid) from public, anon, authenticated;

create or replace function public.ingredient_usage_order_item_after()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_store uuid;
  v_basis text;
begin
  begin
    if tg_op = 'INSERT' then
      if new.product_id is null or coalesce(new.voided, false) then
        return null;
      end if;
      select o.organization_id, o.store_id into v_org, v_store
        from orders o join stores s on s.id = o.store_id
       where o.id = new.order_id and s.recipe_stock_mode in ('record', 'deduct');
      if v_store is null then
        return null;
      end if;
      perform ingredient_usage_record(new, new.quantity * coalesce(new.unit_quantity, 1), v_org, v_store);
      return null;
    end if;

    -- ต่อจากนี้แตะเฉพาะรายการที่เคยจดไว้ (รวมกรณีปิดสวิตช์ไปแล้ว — คืนให้ครบ)
    select u.organization_id, u.store_id into v_org, v_store
      from ingredient_usage u where u.order_item_id = old.id limit 1;
    if v_store is null then
      return null;
    end if;

    if tg_op = 'DELETE' then
      perform ingredient_usage_reverse(old.id, 1, null);
    elsif coalesce(new.voided, false) and not coalesce(old.voided, false) then
      select case
               when new.fulfillment_status <> 'new' or coalesce(o.prep_status, 'new') <> 'new' then 'kitchen'
               when o.paid_at is not null then 'paid'
             end
        into v_basis from orders o where o.id = new.order_id;
      perform ingredient_usage_reverse(new.id, 1, v_basis);
    elsif not coalesce(new.voided, false) and new.quantity < old.quantity then
      perform ingredient_usage_reverse(new.id, (old.quantity - new.quantity)::numeric / old.quantity, null);
    elsif not coalesce(new.voided, false) and new.quantity > old.quantity then
      perform ingredient_usage_record(new, (new.quantity - old.quantity) * coalesce(new.unit_quantity, 1), v_org, v_store);
    end if;
  exception when others then
    raise warning 'ingredient usage failed (%): %', tg_op, sqlerrm;
    perform ingredient_usage_log_failure('order_item_' || lower(tg_op), v_store, sqlstate,
      jsonb_build_object('orderItemId', case when tg_op = 'DELETE' then old.id else new.id end, 'error', sqlerrm));
  end;
  return null;
end;
$$;
revoke all on function public.ingredient_usage_order_item_after() from public, anon, authenticated;

-- 3) ของที่ใช้เอง ------------------------------------------------------
-- ใช้แก้วส่วนตัว ไม่ตัดของกลุ่มแก้ว ฝา หลอด · null = ดูจากชื่อ (แก้วมังกรเป็นกรัมหรือลูก จึงไม่เข้าเงื่อนไข)
alter table public.ingredients add column if not exists own_cup_skip boolean;
comment on column public.ingredients.own_cup_skip is 'ไม่ตัดเมื่อใช้แก้วส่วนตัว · null = ดูจากชื่อและหน่วย';

create or replace function public.ingredient_is_cupware(p_name text, p_usage_unit text, p_override boolean)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_override, btrim(p_name) ~ '^(แก้ว|ฝา|หลอด)' and btrim(p_usage_unit) in ('ใบ', 'ชิ้น', 'อัน', 'แก้ว', 'ฝา', 'หลอด', 'เส้น'));
$$;
revoke all on function public.ingredient_is_cupware(text, text, boolean) from public, anon, authenticated;

create table if not exists public.ingredient_own_use (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  store_id         uuid not null references public.stores(id) on delete cascade,
  request_id       uuid not null,
  line_no          int not null,
  kind             text not null check (kind in ('menu', 'ingredient')),
  product_id       uuid,
  variant_id       uuid,
  option_ids       uuid[] not null default '{}',
  -- ชื่อ ณ ตอนบันทึก: เปลี่ยนชื่อเมนูหรือพนักงานลาออกแล้ว ประวัติยังอ่านได้
  item_name        text not null,
  option_names     text[] not null default '{}',
  unit             text not null,
  quantity         numeric(14,4) not null check (quantity > 0),
  own_cup          boolean not null default false,
  has_recipe       boolean not null default true,
  consumer_user_id uuid not null,
  consumer_name    text not null,
  consumer_kind    text not null check (consumer_kind in ('owner', 'staff')),
  note             text check (note is null or char_length(note) <= 200),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  voided_by        uuid,
  voided_at        timestamptz,
  unique (store_id, request_id, line_no)
);
create index if not exists ingredient_own_use_store_idx on public.ingredient_own_use (store_id, created_at desc);

create table if not exists public.ingredient_own_use_lines (
  own_use_id    uuid not null references public.ingredient_own_use(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete no action,
  qty           numeric(16,4) not null check (qty > 0),
  unit_cost     numeric(14,6) not null check (unit_cost >= 0),
  deducted      boolean not null default false,
  primary key (own_use_id, ingredient_id)
);
create index if not exists ingredient_own_use_lines_ingredient_idx on public.ingredient_own_use_lines (ingredient_id);

alter table public.ingredient_own_use enable row level security;
alter table public.ingredient_own_use_lines enable row level security;
-- มีทั้งชื่อคนและต้นทุน: อ่านและเขียนผ่าน RPC เท่านั้น
revoke all on table public.ingredient_own_use, public.ingredient_own_use_lines from anon, authenticated;
grant all on table public.ingredient_own_use, public.ingredient_own_use_lines to service_role;

-- 4) ตัดยอดจากสมุดจดการใช้ ----------------------------------------------
alter table public.ingredient_alert_settings add column if not exists sale_due_at timestamptz;
comment on column public.ingredient_alert_settings.sale_due_at is 'ตัดยอดแล้วมีของถึงเกณฑ์เตือน: ตรวจรอบนี้เลย ไม่ต้องรอยอดนิ่ง';
alter table public.ingredient_alert_state add column if not exists out_need numeric(16,4);
comment on column public.ingredient_alert_state.out_need is 'แก้วสุดท้าย: ต้องมีถึงเท่านี้จึงทำเพิ่มได้อีกหนึ่ง';

-- ของที่ใช้ไปใน 1 ชั่วโมงล่าสุด ต้องมีเท่าไรจึงทำแบบเดิมได้อีก 1 แก้ว/จาน (เอาเมนูที่ใช้มากสุด)
create or replace function public.ingredient_cup_need(p_store_id uuid, p_now timestamptz default now())
returns table (ingredient_id uuid, need numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select x.ingredient_id, max(x.need)
    from (
      select u.ingredient_id, u.unit_qty as need from ingredient_usage u
       where u.store_id = p_store_id and u.kind = 'use' and u.deduct and u.created_at >= p_now - interval '1 hour' and u.created_at <= p_now
      union all
      select l.ingredient_id, round(l.qty / o.quantity, 4) from ingredient_own_use o join ingredient_own_use_lines l on l.own_use_id = o.id
       where o.store_id = p_store_id and o.kind = 'menu' and o.voided_at is null and l.deducted
         and o.created_at >= p_now - interval '1 hour' and o.created_at <= p_now
    ) x
   where x.need > 0
   group by x.ingredient_id;
$$;
revoke all on function public.ingredient_cup_need(uuid, timestamptz) from public, anon, authenticated;

-- มีของที่เพิ่งลดถึงเกณฑ์และยังไม่ได้เตือนไหม — มีจึงปลุกงานส่ง ร้านที่ขายทั้งวันแต่ของยังพอจึงไม่ต้องตรวจเต็มทุกนาที
create or replace function public.ingredient_sale_due(p_store_id uuid, p_ingredient_ids uuid[])
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update ingredient_alert_settings a set sale_due_at = now()
   where a.store_id = p_store_id and a.enabled and a.sale_due_at is null
     and exists (
       select 1 from ingredient_count_rows(p_store_id) r
         left join ingredient_cup_need(p_store_id) n on n.ingredient_id = r.ingredient_id
         left join ingredient_alert_state st on st.ingredient_id = r.ingredient_id
        where r.ingredient_id = any(p_ingredient_ids)
          and ((r.low = 'low' and st.low_at is null) or ((r.low = 'out' or r.level < n.need) and st.out_at is null)));
$$;
revoke all on function public.ingredient_sale_due(uuid, uuid[]) from public, anon, authenticated;

-- ตัดของที่ขายค้างอยู่ของร้านเดียว รวมเป็นหนึ่งรายการต่อวัตถุดิบต่อชนิด · เรียกซ้อนกันได้ ไม่ตัดซ้ำ
-- ล็อกร้านก่อนล็อกแถวยอดเสมอ งานทุกนาทีกับการรับของจึงไม่ขัดกัน
create or replace function public.ingredient_usage_apply(p_store_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids bigint[];
  v_touched uuid[] := '{}';
  v_row record;
  v_stock ingredient_stock%rowtype;
begin
  if not exists (select 1 from ingredient_usage where store_id = p_store_id and deduct and applied_at is null) then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ingredient-stock:' || p_store_id, 0));

  -- ยังไม่เคยตั้งยอด ไม่ตัดและไม่นำมาคิด · นับแล้วรออนุมัติ: เก็บของที่ขายหลังเวลานับไว้ตัดเมื่อได้ยอดแรก
  update ingredient_usage u set deduct = false
   where u.store_id = p_store_id and u.deduct and u.applied_at is null
     and not exists (select 1 from ingredient_stock st where st.ingredient_id = u.ingredient_id)
     and not exists (select 1 from ingredient_counts c where c.ingredient_id = u.ingredient_id and c.status = 'pending' and c.last_counted_at <= u.created_at);

  select array_agg(u.id) into v_ids from ingredient_usage u
   where u.store_id = p_store_id and u.deduct and u.applied_at is null
     and exists (select 1 from ingredient_stock st where st.ingredient_id = u.ingredient_id);
  if v_ids is null then return 0; end if;

  for v_row in
    select u.ingredient_id, k.movement_type, k.ord, -sum(u.qty) as delta
      from ingredient_usage u
      join (values ('use', 'sale_usage', 1), ('restore', 'sale_restore', 2), ('waste', 'waste', 3)) k(kind, movement_type, ord) on k.kind = u.kind
     where u.id = any(v_ids)
     group by u.ingredient_id, k.movement_type, k.ord
    having sum(u.qty) <> 0
     order by u.ingredient_id, k.ord
  loop
    select * into v_stock from ingredient_stock where ingredient_id = v_row.ingredient_id for update;
    insert into ingredient_movements (organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, unit_cost, reference_type)
    values (v_stock.organization_id, p_store_id, v_row.ingredient_id, v_row.movement_type, v_row.delta, v_stock.on_hand,
            v_stock.on_hand + v_row.delta, v_stock.avg_unit_cost, 'ingredient_usage');
    update ingredient_stock set on_hand = on_hand + v_row.delta, updated_at = now() where ingredient_id = v_row.ingredient_id;
    v_touched := v_touched || v_row.ingredient_id;
  end loop;
  update ingredient_usage set applied_at = now() where id = any(v_ids);
  perform ingredient_sale_due(p_store_id, v_touched);
  return cardinality(v_ids);
end;
$$;
revoke all on function public.ingredient_usage_apply(uuid) from public, anon, authenticated;

-- ทุกร้านที่มีของค้าง · ร้านหนึ่งพังไม่ลากร้านอื่น ลองใหม่นาทีถัดไป
create or replace function public.ingredient_usage_apply_all()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_store uuid;
  v_done integer := 0;
begin
  for v_store in select distinct store_id from ingredient_usage where deduct and applied_at is null loop
    begin
      v_done := v_done + ingredient_usage_apply(v_store);
    exception when others then
      perform ingredient_usage_log_failure('apply', v_store, sqlstate, jsonb_build_object('error', sqlerrm));
    end;
  end loop;
  return v_done;
end;
$$;
revoke all on function public.ingredient_usage_apply_all() from public, anon, authenticated;

-- ทุกทางที่ตั้งยอดหรือรับของเข้าเริ่มด้วยการ insert แถวยอด (on conflict do nothing) และการนับเริ่มด้วยการ insert รอบนับ
-- ตัดของที่ขายค้างอยู่ตรงนี้ จึงไม่ต้องแก้ RPC เดิมทีละตัว
create or replace function public.ingredient_usage_apply_first()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform ingredient_usage_apply(new.store_id);
  return new;
end;
$$;
revoke all on function public.ingredient_usage_apply_first() from public, anon, authenticated;
drop trigger if exists ingredient_stock_apply_usage_first on public.ingredient_stock;
create trigger ingredient_stock_apply_usage_first before insert on public.ingredient_stock
  for each row execute function public.ingredient_usage_apply_first();
drop trigger if exists ingredient_counts_apply_usage_first on public.ingredient_counts;
create trigger ingredient_counts_apply_usage_first before insert on public.ingredient_counts
  for each row execute function public.ingredient_usage_apply_first();

-- 5) สาเหตุที่ขาดตอนนับ --------------------------------------------------
alter table public.ingredient_count_entries
  add column if not exists reason text check (reason is null or reason in ('own_use', 'waste', 'bill', 'unknown'));
comment on column public.ingredient_count_entries.reason is
  'ขาดเพราะอะไร: own_use ใช้เองแต่ลืมบันทึก · waste ของเสีย/ทำหก · bill บิลซื้อยังไม่ลง · unknown ไม่ทราบ';

-- เรียกต่อจาก ingredient_count_save ด้วย request_id เดียวกัน (เฉพาะคนที่นับเอง และยังไม่มีใครตัดสิน)
create or replace function public.ingredient_count_set_reason(p_store_id uuid, p_ingredient_id uuid, p_request_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform ingredient_count_guard(p_store_id, 'staff', true);
  if p_reason is not null and p_reason not in ('own_use', 'waste', 'bill', 'unknown') then raise exception 'count_invalid'; end if;
  update ingredient_count_entries e set reason = p_reason
    from ingredient_counts c
   where c.id = e.count_id and c.store_id = p_store_id and c.ingredient_id = p_ingredient_id and c.status in ('open', 'pending')
     and e.request_id = p_request_id and e.counted_by = auth.uid();
  return found;
end;
$$;
revoke all on function public.ingredient_count_set_reason(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.ingredient_count_set_reason(uuid, uuid, uuid, text) to authenticated, service_role;

-- 6) ฟังก์ชันเดิมที่ต้องรู้ว่ายอดลดจากการขายแล้ว (คัดจาก 20270108120000 และ 20270109120000 แก้เฉพาะจุดที่มีคำอธิบาย) ----
create or replace function public.ingredient_count_rows(p_store_id uuid, p_ingredient_id uuid default null)
returns table (
  ingredient_id uuid, name text, category text, purchase_unit text, usage_unit text, usage_per_purchase numeric,
  frequency text, auto_daily boolean, min_qty numeric, on_hand numeric, sides text[], round text, moved text, days_left numeric,
  count_id uuid, status text, due_sides text[], level numeric, low text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with base as (
    select i.*, s.timezone, st.on_hand as stock_on_hand, pend.last_counted_at as pending_at,
           coalesce(pend.counted_qty, st.on_hand) as level,
           case
             -- แก้วสุดท้ายขายไปแล้ว เหลือไม่พอทำอีกแก้ว = หมด แม้ยอดไม่เป็น 0
             when coalesce(pend.counted_qty, st.on_hand) <= 0
               or coalesce(pend.counted_qty, st.on_hand) < (select a.out_need from ingredient_alert_state a where a.ingredient_id = i.id) then 'out'
             when coalesce(pend.counted_qty, st.on_hand) <= i.reorder_point then 'low'
           end as low
      from ingredients i
      join stores s on s.id = i.store_id
      left join ingredient_stock st on st.ingredient_id = i.id
      left join lateral (
        select x.last_counted_at,
               x.counted_qty + coalesce((select sum(m.qty_delta) from ingredient_movements m where m.ingredient_id = i.id and m.created_at > x.last_counted_at), 0) as counted_qty
          from ingredient_counts x
         where x.ingredient_id = i.id and x.status = 'pending'
           and not exists (select 1 from ingredient_movements m where m.ingredient_id = i.id and m.created_at > x.last_counted_at
                              and m.movement_type in ('opening', 'manual_adjust', 'count_adjust'))
         order by x.last_counted_at desc limit 1
      ) pend on true
     where i.store_id = p_store_id and i.is_active and (p_ingredient_id is null or i.id = p_ingredient_id)
  ),
  side as (
    select rl.ingredient_id, array_agg(distinct ks.stock_side order by ks.stock_side) as sides
      from recipe_lines rl
      join products p on p.id = rl.product_id and p.is_active
      join kitchen_stations ks on ks.id = p.kitchen_station_id and ks.is_active and ks.stock_side is not null
     where rl.store_id = p_store_id and (p_ingredient_id is null or rl.ingredient_id = p_ingredient_id)
     group by rl.ingredient_id
  ),
  -- เวลาที่ยอดล่าสุดถูกตั้ง: ผลนับใช้เวลาที่นับ ไม่ใช่เวลาที่อนุมัติ · มีแต่รับของเข้า = ครั้งแรกที่รับ
  paced as (
    select b.*,
           -- ร้านที่ขายแล้วตัดยอด: ยอดรวมการใช้ถึงรายการล่าสุดแล้ว จึงนับวันต่อจากรายการนั้น ไม่หักซ้ำ
           case when u.daily_use > 0 then b.level / u.daily_use - extract(epoch from now() - coalesce(
             greatest(b.pending_at, case when b.pending_at is not null then (select max(m.created_at) from ingredient_movements m
                where m.ingredient_id = b.id and ingredient_is_use_movement(m.movement_type)) end),
             greatest(
               (select max(c.last_counted_at) from ingredient_counts c where c.ingredient_id = b.id and c.status in ('matched', 'approved')),
               (select max(m.created_at) from ingredient_movements m where m.ingredient_id = b.id
                  and m.movement_type not in ('receive', 'receive_void') and m.reference_type is distinct from 'ingredient_count')),
             (select min(m.created_at) from ingredient_movements m where m.ingredient_id = b.id),
             now()))::numeric / 86400 end as days_left
      from base b
      left join ingredient_count_use(p_store_id, p_ingredient_id) u on u.ingredient_id = b.id
  ),
  pulled as (
    select d.*, last.frequency as last_frequency, last.period_start as last_start, last.status as last_status, last.last_counted_at as last_at,
           case when d.count_auto_daily and d.count_frequency in ('weekly', 'monthly')
                then coalesce(d.low, case when d.days_left < 3 then 'fast' end) end as pull
      from paced d
      left join lateral (
        select x.frequency, x.period_start, x.status, x.last_counted_at from ingredient_counts x
         where x.ingredient_id = d.id order by x.last_counted_at desc nulls last limit 1
      ) last on true
  ),
  rounds as (
    select p.*,
           case
             when p.count_frequency is null then null
             -- นับไปแล้วฝั่งหนึ่งวันนี้: ให้จบในรอบเดิม แม้หมวดหรือยอดเปลี่ยนระหว่างนั้น
             when p.last_status = 'open' and ingredient_count_period('daily', p.timezone, p.last_at) = ingredient_count_period('daily', p.timezone) then p.last_frequency
             when p.pull is not null then 'daily'
             when p.last_status = 'open' and p.count_frequency <> 'daily'
              and p.last_start = ingredient_count_period(p.last_frequency, p.timezone) then p.last_frequency
             else p.count_frequency
           end as round
      from pulled p
  ),
  joined as (
    select r.*, coalesce(sd.sides, array['all']) as sides, c.id as count_id, c.status as count_status
      from rounds r
      left join side sd on sd.ingredient_id = r.id
      -- ผลนับของรอบนี้ หรือผลที่นับครบแล้วในช่วงเวลาเดียวกันแม้นับไว้ในหมวดอื่น
      left join lateral (
        select x.id, x.status from ingredient_counts x
         where x.ingredient_id = r.id
           and ((x.frequency = r.round and x.period_start = ingredient_count_period(r.round, r.timezone))
             or (x.status not in ('open', 'rejected')
                 and ingredient_count_period(r.round, r.timezone, x.last_counted_at) = ingredient_count_period(r.round, r.timezone)))
         order by x.last_counted_at desc nulls last limit 1
      ) c on r.round is not null
  )
  select j.id, j.name, j.category, j.purchase_unit, j.usage_unit, j.usage_per_purchase,
         j.count_frequency, j.count_auto_daily, j.reorder_point, j.stock_on_hand, j.sides, j.round,
         case when j.round is distinct from j.count_frequency then case when j.round = 'daily' then coalesce(j.pull, 'started') else 'started' end end,
         case when j.days_left is not null then round(greatest(j.days_left, 0), 1) end, j.count_id, j.count_status,
         case
           when j.round is null then array[]::text[]
           when j.count_id is null or j.count_status = 'rejected' then j.sides
           when j.count_status <> 'open' then array[]::text[]
           else array(select x from unnest(j.sides) x
                       where not exists (select 1 from ingredient_count_entries e where e.count_id = j.count_id and e.side = x))
         end,
         j.level, j.low
    from joined j;
$$;

create or replace function public.ingredient_count_sheet(p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', false);
  v_enabled boolean;
  v_manager boolean := auth_user_role_in_store(v_org, p_store_id, 'manager');
  v_owner boolean := auth_user_role_in_store(v_org, p_store_id, 'owner');
begin
  select inventory_enabled into v_enabled from stores where id = p_store_id;
  return jsonb_build_object(
    'enabled', v_enabled,
    'canManage', v_manager,
    'items', case when not v_enabled and not v_manager then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'ingredientId', r.ingredient_id, 'name', r.name, 'category', r.category,
        'purchaseUnit', r.purchase_unit, 'usageUnit', r.usage_unit, 'usagePerPurchase', r.usage_per_purchase,
        'frequency', r.frequency, 'autoDaily', r.auto_daily, 'round', r.round, 'moved', r.moved, 'daysLeft', r.days_left, 'minQty', r.min_qty, 'onHand', r.on_hand, 'sides', to_jsonb(r.sides),
        'status', r.status, 'dueSides', to_jsonb(r.due_sides), 'level', r.level, 'low', r.low,
        'entries', coalesce((
          select jsonb_agg(jsonb_build_object('side', e.side, 'qty', e.qty, 'note', e.note, 'reason', e.reason, 'countedBy', e.counted_by, 'countedAt', e.counted_at) order by e.side)
            from ingredient_count_entries e where e.count_id = r.count_id), '[]'::jsonb)
      ) order by r.category nulls last, r.name)
      from ingredient_count_rows(p_store_id) r), '[]'::jsonb) end,
    'pending', case when not v_enabled or not v_manager then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'countId', c.id, 'ingredientId', c.ingredient_id, 'name', i.name,
        'purchaseUnit', i.purchase_unit, 'usageUnit', i.usage_unit, 'usagePerPurchase', i.usage_per_purchase,
        'frequency', c.frequency, 'periodStart', c.period_start, 'countedQty', c.counted_qty, 'systemQty', c.system_qty,
        'isOwn', not v_owner and exists (select 1 from ingredient_count_entries e where e.count_id = c.id and e.counted_by = auth.uid()),
        'entries', (select jsonb_agg(jsonb_build_object('side', e.side, 'qty', e.qty, 'note', e.note, 'reason', e.reason, 'countedBy', e.counted_by, 'countedAt', e.counted_at) order by e.side)
                      from ingredient_count_entries e where e.count_id = c.id)
      ) order by c.last_counted_at, i.name)
      from ingredient_counts c join ingredients i on i.id = c.ingredient_id
     where c.store_id = p_store_id and c.status = 'pending'), '[]'::jsonb) end
  );
end;
$$;

create or replace function public.ingredient_restock_rows(p_store_id uuid)
returns table (
  ingredient_id uuid, name text, purchase_unit text, usage_unit text, usage_per_purchase numeric,
  source text, supplier_id uuid, supplier_name text, lead_days int, safety_days int,
  min_qty numeric, target_qty numeric, lot_qty numeric, backup_nearby boolean, backup_lot_qty numeric, backup_note text,
  level numeric, low text, counted_at timestamptz, daily_use numeric, suggested_min numeric, incoming_qty numeric,
  action text, buy_qty numeric, short_order_id uuid, short_expected_on date, short_days int, short_qty numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with ctx as (
    select (now() at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date as today,
           coalesce(nullif(s.timezone, ''), 'Asia/Bangkok') as tz,
           coalesce((select a.default_source from ingredient_alert_settings a where a.store_id = s.id), 'supplier') as default_source
      from stores s where s.id = p_store_id
  ),
  base as (
    select i.*, c.today, c.tz, r.level, r.low, r.round,
           coalesce(i.buy_source, c.default_source) as eff_source,
           sp.name as sup_name, sp.lead_days as sup_lead,
           coalesce(i.order_lot_qty, i.usage_per_purchase) as lot,
           coalesce(i.backup_lot_qty, i.usage_per_purchase) as backup_lot,
           coalesce(i.restock_target_qty, i.reorder_point * 2) as target,
           -- ยอดถูกตั้งครั้งล่าสุดเมื่อไร: ผลนับใช้เวลาที่นับ · รับของเข้าไม่นับว่าเป็นการนับ
           greatest(
             (select max(x.last_counted_at) from ingredient_counts x
               where x.ingredient_id = i.id and x.status in ('pending', 'matched', 'approved')),
             (select max(m.created_at) from ingredient_movements m
               where m.ingredient_id = i.id and m.movement_type in ('opening', 'manual_adjust', 'count_adjust')
                 and m.reference_type is distinct from 'ingredient_count')) as set_at,
           -- ตัดยอดจากการขายล่าสุดเมื่อไร: ยอดรวมการใช้ถึงตรงนั้นแล้ว
           (select max(m.created_at) from ingredient_movements m
             where m.ingredient_id = i.id and ingredient_is_use_movement(m.movement_type)) as used_at
      from ctx c
      cross join ingredient_count_rows(p_store_id) r
      join ingredients i on i.id = r.ingredient_id
      left join suppliers sp on sp.id = i.default_supplier_id and sp.is_active
  ),
  open_orders as (
    select o.id, o.ingredient_id, o.expected_on, o.created_at,
           greatest(o.qty - coalesce((select sum(x.qty) from ingredient_order_receipts x where x.order_id = o.id), 0), 0) as remaining
      from ingredient_orders o where o.store_id = p_store_id and o.status = 'waiting'
  ),
  facts as (
    select b.*, u.daily_use as use_day,
           case when b.eff_source = 'nearby' then 0 else coalesce(b.lead_days, b.sup_lead, 1) end as eff_lead,
           coalesce((select sum(o.remaining) from open_orders o where o.ingredient_id = b.id), 0) as waiting,
           -- ถึงร้านแล้วแต่ยอดยังไม่เพิ่ม: บิลซื้อรออนุมัติ + ของที่กดรับแล้วยังไม่มีบิล · นับสต็อกหลังจากนั้นแล้ว = อยู่ในยอดนับแล้ว
           coalesce((select sum(l.qty * b.usage_per_purchase) from purchase_bill_lines l join purchase_bills pb on pb.id = l.bill_id
                      where l.ingredient_id = b.id and pb.store_id = p_store_id and pb.status = 'pending'
                        and pb.posted_at > coalesce(b.set_at, '-infinity')), 0)
           + coalesce((select sum(x.qty) from ingredient_order_receipts x join ingredient_orders o on o.id = x.order_id
                        where o.ingredient_id = b.id and x.received_at > coalesce(b.set_at, '-infinity')
                          and not exists (select 1 from purchase_bill_lines l join purchase_bills pb on pb.id = l.bill_id
                                           where l.ingredient_id = b.id and pb.status in ('pending', 'posted')
                                             and pb.posted_at >= x.received_at - interval '12 hours')), 0) as arrived
      from base b
      left join ingredient_daily_use(p_store_id) u on u.ingredient_id = b.id
  ),
  -- ของพอถึงวันที่แต่ละรายการมาไหม: ยอดที่นับ - ใช้ไปตั้งแต่นับ + ของที่มาก่อนหน้านั้น
  short as (
    select distinct on (y.ingredient_id) y.*
      from (
        select o.id as order_id, f.id as ingredient_id, o.expected_on, f.use_day, f.safety_days, f.backup_lot,
               greatest(o.expected_on - f.today, 1) as days,
               greatest(f.level, 0) + f.arrived
                 - f.use_day * greatest(extract(epoch from now() - coalesce(greatest(f.set_at, f.used_at), now()))::numeric / 86400, 0)
                 + coalesce(sum(o.remaining) over (partition by f.id order by o.expected_on, o.created_at, o.id
                                                   rows between unbounded preceding and 1 preceding), 0) as have
          from facts f join open_orders o on o.ingredient_id = f.id
         where f.use_day > 0 and f.level is not null
      ) y
     where y.have < y.use_day * y.days
     order by y.ingredient_id, y.expected_on, y.order_id
  ),
  judged as (
    select f.*,
           f.waiting + f.arrived as incoming,
           case
             when f.reorder_point is not null and (f.level is null or f.set_at is null
               or (f.set_at at time zone f.tz)::date < f.today - case f.round when 'daily' then 1 when 'weekly' then 7 else 31 end) then 'count'
             when f.low is not null and greatest(f.level, 0) + f.waiting + f.arrived
                  <= greatest(coalesce(f.reorder_point, 0), case when f.low = 'out' then f.level else 0 end) then 'buy'
           end as act
      from facts f
  )
  select j.id, j.name, j.purchase_unit, j.usage_unit, j.usage_per_purchase,
         j.eff_source, case when j.eff_source = 'supplier' then j.default_supplier_id end, case when j.eff_source = 'supplier' then j.sup_name end,
         j.eff_lead, j.safety_days, j.reorder_point, j.target, j.lot, j.backup_nearby, j.backup_lot, j.backup_note,
         j.level, j.low, j.set_at, j.use_day, ceil(j.use_day * (j.eff_lead + j.safety_days)), j.incoming,
         j.act,
         case when j.act = 'buy' then ingredient_lot_ceil(coalesce(j.target, 0) - greatest(j.level, 0) - j.incoming, j.lot) end,
         sh.order_id, sh.expected_on,
         case when sh.order_id is not null then ceil(sh.days - greatest(sh.have, 0) / sh.use_day)::int end,
         case when sh.order_id is not null then ingredient_lot_ceil(sh.use_day * (sh.days + sh.safety_days) - sh.have, sh.backup_lot) end
    from judged j
    left join short sh on sh.ingredient_id = j.id;
$$;

create or replace function public.ingredient_alert_due(p_now timestamptz default now())
returns table (store_id uuid, job text, summary_date date)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with on_stores as (
    select a.*, l.at as local_at
      from ingredient_alert_settings a
      join stores s on s.id = a.store_id and s.is_active and s.inventory_enabled
      cross join lateral (select p_now at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok') as at) l
     where a.enabled and organization_has_stock_management(a.organization_id)
  )
  select o.store_id, 'summary', o.local_at::date
    from on_stores o
   where o.summary_time is not null
     and o.local_at >= o.local_at::date + o.summary_time and o.local_at < o.local_at::date + o.summary_time + interval '3 hours'
     and not exists (select 1 from ingredient_notices n where n.store_id = o.store_id and n.summary_date = o.local_at::date)
  union all
  select o.store_id, 'scan', null
    from on_stores o
    cross join lateral (
      select min(t.at) as first_at, max(t.at) as last_at from (
        select m.created_at as at from ingredient_movements m where m.store_id = o.store_id and m.created_at > o.last_scan_at
           and not ingredient_is_use_movement(m.movement_type) -- การขายไม่ต้องรอยอดนิ่ง ใช้ sale_due_at
        union all
        select c.last_counted_at from ingredient_counts c where c.store_id = o.store_id and c.last_counted_at > o.last_scan_at
        union all
        select r.updated_at from ingredient_orders r where r.store_id = o.store_id and r.updated_at > o.last_scan_at
        union all
        select i.updated_at from ingredients i where i.store_id = o.store_id and i.updated_at > o.last_scan_at
        union all
        select o.updated_at where o.updated_at > o.last_scan_at
      ) t
    ) c
   where o.sale_due_at is not null or c.last_at <= p_now - interval '1 minute' or c.first_at <= p_now - interval '5 minutes';
$$;

-- 7) ตรวจเตือน: เพิ่มแก้วสุดท้าย · ยกเลิกบิลแล้วขายใหม่ไม่เตือนซ้ำ ----------------
-- เมนูที่เพิ่งขายแล้วของไม่พอทำซ้ำ + แบบอื่นของเมนูเดียวกันที่ยังทำได้ (คิดจากยอดทุกอย่างที่แบบนั้นใช้ เอาค่าน้อยสุด)
-- ของที่ไม่เคยตั้งยอดไม่นำมาคิด
create or replace function public.ingredient_last_cup(p_store_id uuid, p_ingredient_id uuid, p_level numeric, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with sold as (
    select oi.product_id, oi.product_name, oi.variant_id, oi.variant_name, oi.modifiers
      from ingredient_usage u join order_items oi on oi.id = u.order_item_id
     where u.store_id = p_store_id and u.ingredient_id = p_ingredient_id and u.kind = 'use' and u.deduct and u.unit_qty > p_level
       and u.created_at >= p_now - interval '1 hour' and u.created_at <= p_now
     order by u.created_at desc, u.id desc limit 1
  ),
  combos as materialized (
    select oi.variant_id, max(oi.variant_name) as variant_name, oi.modifiers, count(*) as n
      from sold s
      join order_items oi on oi.product_id = s.product_id and oi.voided is not true
      join orders o on o.id = oi.order_id and o.store_id = p_store_id and o.created_at >= p_now - interval '30 days'
     group by oi.variant_id, oi.modifiers
     order by n desc limit 20
  ),
  levels as materialized (select r.ingredient_id, r.level from ingredient_count_rows(p_store_id) r where r.level is not null),
  cups as (
    select c.variant_name, c.modifiers, c.n, min(floor(greatest(l.level, 0) / (rl.quantity / (i.yield_pct / 100)))) as cups,
           bool_or(rl.ingredient_id = p_ingredient_id) as same
      from combos c
      cross join sold s
      cross join lateral ingredient_usage_options(s.product_id, c.modifiers) op
      cross join lateral costing_recipe_lines(s.product_id, c.variant_id, op.option_ids) rl
      join ingredients i on i.id = rl.ingredient_id
      left join levels l on l.ingredient_id = rl.ingredient_id
     where rl.quantity > 0
     group by c.variant_name, c.modifiers, c.n
  ),
  names(modifiers, list) as (
    select x.modifiers, coalesce(array_agg(m.value->'option'->>'name' order by m.ordinality) filter (where m.value->'option'->>'name' is not null), '{}')
      from (select modifiers from cups union select modifiers from sold) x
      left join lateral jsonb_array_elements(case when jsonb_typeof(x.modifiers) = 'array' then x.modifiers else '[]'::jsonb end) with ordinality m on true
     group by x.modifiers
  )
  select jsonb_build_object(
    'name', s.product_name, 'variant', s.variant_name,
    'options', to_jsonb((select n.list from names n where n.modifiers is not distinct from s.modifiers)),
    'others', coalesce((
      select jsonb_agg(jsonb_build_object('variant', x.variant_name, 'options', to_jsonb(x.list), 'cups', x.cups) order by x.n desc)
        from (select c.variant_name, n.list, c.cups, c.n from cups c join names n on n.modifiers is not distinct from c.modifiers
               where not c.same and c.cups >= 1 order by c.n desc limit 3) x), '[]'::jsonb))
    from sold s;
$$;

create or replace function public.ingredient_alert_scan(p_store_id uuid, p_now timestamptz default now())
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set ingredient_alert_settings%rowtype;
  v_new uuid[];
  v_short uuid[];
begin
  select * into v_set from ingredient_alert_settings where store_id = p_store_id and enabled for update skip locked;
  if not found then return false; end if;
  drop table if exists pg_temp.restock_scan; -- หลายร้านในธุรกรรมเดียวกัน
  create temp table restock_scan on commit drop as
    select r.*, n.need, coalesce(r.level < n.need, false) as empty
      from ingredient_restock_rows(p_store_id) r left join ingredient_cup_need(p_store_id, p_now) n on n.ingredient_id = r.ingredient_id;

  -- เริ่มรอบใหม่เมื่อยอดสูงกว่าขั้นต่ำเพราะมีคนตั้งยอด รับของ นับใหม่ หรือแก้ขั้นต่ำ
  -- ยอดที่สูงขึ้นเพราะยกเลิกบิลไม่เริ่มรอบใหม่ ขายซ้ำจึงไม่เตือนซ้ำ
  delete from ingredient_alert_state st using restock_scan r
   where st.ingredient_id = r.ingredient_id and r.low is null and r.level is not null and not r.empty
     and (exists (select 1 from ingredient_movements m where m.ingredient_id = r.ingredient_id and m.created_at > st.low_at and not ingredient_is_use_movement(m.movement_type))
       or exists (select 1 from ingredient_counts c where c.ingredient_id = r.ingredient_id and c.last_counted_at > st.low_at and c.status in ('pending', 'matched', 'approved'))
       or exists (select 1 from ingredients i where i.id = r.ingredient_id and i.updated_at > st.low_at));
  -- เคยหมดแล้วรับของเข้ามา แต่ยังต่ำกว่าขั้นต่ำ: เตือนหมดได้อีกครั้ง
  update ingredient_alert_state st set out_at = null, out_need = null from restock_scan r
   where st.ingredient_id = r.ingredient_id and r.low = 'low' and not r.empty and st.out_at is not null
     and exists (select 1 from ingredient_movements m where m.ingredient_id = r.ingredient_id and m.movement_type = 'receive' and m.created_at > st.out_at);

  -- ของที่สั่งแล้วและพอ ไม่เตือนใกล้หมด แต่ถ้าหมดยังเตือน
  select array_agg(r.ingredient_id) into v_new
    from restock_scan r left join ingredient_alert_state st on st.ingredient_id = r.ingredient_id
   where ((r.low = 'out' or r.empty) and st.out_at is null)
      or (r.low = 'low' and st.low_at is null and greatest(r.level, 0) + r.incoming_qty <= r.min_qty);
  select array_agg(r.short_order_id) into v_short
    from restock_scan r join ingredient_orders o on o.id = r.short_order_id and o.short_notified_at is null;

  insert into ingredient_alert_state (ingredient_id, store_id, low_at, out_at, out_need)
  select r.ingredient_id, p_store_id, p_now, case when r.low = 'out' or r.empty then p_now end, case when r.empty then r.need end
    from restock_scan r where r.ingredient_id = any(v_new)
  on conflict (ingredient_id) do update set low_at = coalesce(ingredient_alert_state.low_at, excluded.low_at),
    out_at = coalesce(excluded.out_at, ingredient_alert_state.out_at), out_need = coalesce(excluded.out_need, ingredient_alert_state.out_need);
  update ingredient_orders set short_notified_at = p_now where id = any(v_short);
  -- เผื่อธุรกรรมที่เริ่มก่อนแต่จบหลังการตรวจนี้
  update ingredient_alert_settings set last_scan_at = p_now - interval '30 seconds', sale_due_at = null where store_id = p_store_id;

  if v_new is null and v_short is null then return false; end if;
  insert into ingredient_notices (organization_id, store_id, kind, created_at, payload)
  select v_set.organization_id, p_store_id, 'alert', p_now, jsonb_build_object('items', jsonb_agg(x.item order by x.ord))
    from (
      select e.ord, e.item || jsonb_build_object(
               'isNew', i.id = any(coalesce(v_new, '{}')),
               'short', case when (e.item->'short'->>'orderId')::uuid = any(coalesce(v_short, '{}')) then e.item->'short' end)
             -- หมด: บอกว่าแก้วไหนเป็นแก้วสุดท้าย และกระทบเมนูไหนบ้าง (ขายบ่อยสุดก่อน)
             || case when i.id = any(coalesce(v_new, '{}')) and e.item->>'low' = 'out' then jsonb_build_object(
                  'lastCup', ingredient_last_cup(p_store_id, i.id, (e.item->>'level')::numeric, p_now),
                  'menus', coalesce((select jsonb_agg(m.name order by m.n desc, m.name) from (
                      select p.name, count(*) as n from ingredient_usage u join products p on p.id = u.product_id and p.is_active
                       where u.ingredient_id = i.id and u.kind = 'use' and u.created_at >= p_now - interval '30 days'
                       group by p.id, p.name) m), '[]'::jsonb)) else '{}'::jsonb end as item
        from jsonb_array_elements(ingredient_restock_items(p_store_id)) with ordinality e(item, ord)
        cross join lateral (select (e.item->>'ingredientId')::uuid as id) i
       where i.id = any(coalesce(v_new, '{}')) or (e.item->'short'->>'orderId')::uuid = any(coalesce(v_short, '{}'))
    ) x;
  return true;
end;
$$;

-- สรุปเช้า: เพิ่มยอดใช้เองเมื่อวาน (แถมไปกับสรุป ไม่ทำให้ต้องส่งเองเมื่อไม่มีอะไรต้องซื้อ)
create or replace function public.ingredient_summary_make(p_store_id uuid, p_date date, p_now timestamptz default now())
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_items jsonb;
  v_orders jsonb;
  v_own jsonb;
  v_needed boolean;
  v_id uuid;
begin
  select organization_id into v_org from ingredient_alert_settings where store_id = p_store_id and enabled for update skip locked;
  if not found then return false; end if;
  select coalesce(jsonb_agg(e.item order by e.ord), '[]'::jsonb) into v_items
    from jsonb_array_elements(ingredient_restock_items(p_store_id)) with ordinality e(item, ord)
   where e.item->>'action' is not null or e.item->'short' <> 'null'::jsonb;
  v_orders := ingredient_restock_orders(p_store_id);
  select jsonb_build_object('count', count(distinct o.id), 'cost', round(coalesce(sum(l.qty * l.unit_cost), 0), 2)) into v_own
    from ingredient_own_use o
    join stores s on s.id = o.store_id
    left join ingredient_own_use_lines l on l.own_use_id = o.id
   where o.store_id = p_store_id and o.voided_at is null
     and (o.created_at at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date = p_date - 1;
  v_needed := jsonb_array_length(v_items) > 0 or jsonb_path_exists(v_orders, '$[*] ? (@.overdueDays > 0)');
  insert into ingredient_notices (organization_id, store_id, kind, summary_date, created_at, payload, status, finished_at)
  values (v_org, p_store_id, 'summary', p_date, p_now,
          jsonb_build_object('items', v_items, 'orders', v_orders, 'ownUse', case when (v_own->>'count')::int > 0 then v_own end),
          case when v_needed then 'pending' else 'skipped' end, case when not v_needed then p_now end)
  on conflict (store_id, summary_date) do nothing
  returning id into v_id;
  if v_id is null or not v_needed then return false; end if;
  -- อยู่ในสรุปแล้ว ไม่เตือนแยกอีกระหว่างวัน (ของที่เพิ่งหมดหลังสรุปยังเตือน)
  insert into ingredient_alert_state (ingredient_id, store_id, low_at, out_at)
  select (e->>'ingredientId')::uuid, p_store_id, p_now, case when e->>'low' = 'out' then p_now end
    from jsonb_array_elements(v_items) e where e->>'low' is not null
  on conflict (ingredient_id) do update set low_at = coalesce(ingredient_alert_state.low_at, excluded.low_at), out_at = coalesce(ingredient_alert_state.out_at, excluded.out_at);
  update ingredient_orders set short_notified_at = p_now
   where short_notified_at is null and id in (select (e->'short'->>'orderId')::uuid from jsonb_array_elements(v_items) e);
  return true;
end;
$$;

revoke all on function public.ingredient_last_cup(uuid, uuid, numeric, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_count_rows(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ingredient_restock_rows(uuid) from public, anon, authenticated;
revoke all on function public.ingredient_alert_due(timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_alert_scan(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_summary_make(uuid, date, timestamptz) from public, anon, authenticated;

-- 8) RPC ของที่ใช้เอง (พนักงานขึ้นไป · ไม่คืนราคาหรือต้นทุน) -------------------
create or replace function public.ingredient_own_use_guard(p_store_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', true);
begin
  if not exists (select 1 from stores where id = p_store_id and recipe_stock_mode <> 'off') then raise exception 'own_use_off'; end if;
  return v_org;
end;
$$;
revoke all on function public.ingredient_own_use_guard(uuid) from public, anon, authenticated;

-- คนที่เลือกได้: คนที่ยังอยู่ในร้าน · ลาออกแล้วไม่ขึ้น แต่ประวัติเดิมยังมีชื่อ
create or replace function public.ingredient_own_use_members(p_store_id uuid)
returns table (user_id uuid, name text, kind text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with m as (
    select m.user_id, bool_or(m.role = 'owner') as is_owner
      from memberships m join stores s on s.id = p_store_id and s.organization_id = m.organization_id
     where (m.store_id is null or m.store_id = p_store_id) and m.joined_at is not null and m.role <> 'super_admin'
     group by m.user_id
  ), named as (
    select m.user_id, m.is_owner, nullif(btrim(e.display_name), '') as name
      from m left join lateral (
        select x.display_name from employee_profiles x join stores s on s.id = p_store_id
         where x.user_id = m.user_id and x.organization_id = s.organization_id and nullif(btrim(x.display_name), '') is not null
         order by (x.store_id = p_store_id) desc limit 1) e on true
  )
  select n.user_id,
         coalesce(n.name, case when n.is_owner then 'เจ้าของ' else 'พนักงาน (ยังไม่ตั้งชื่อ)' end
           || case when count(*) over w > 1 and n.name is null then ' ' || row_number() over (partition by n.name, n.is_owner order by n.user_id) else '' end),
         case when n.is_owner then 'owner' else 'staff' end
    from named n window w as (partition by n.name, n.is_owner);
$$;
revoke all on function public.ingredient_own_use_members(uuid) from public, anon, authenticated;

create or replace function public.ingredient_own_use_sheet(p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', false);
  v_manager boolean := auth_user_role_in_store(v_org, p_store_id, 'manager');
  v_today date;
begin
  if not exists (select 1 from stores where id = p_store_id and inventory_enabled and recipe_stock_mode <> 'off') then
    return jsonb_build_object('enabled', false, 'people', '[]'::jsonb, 'entries', '[]'::jsonb);
  end if;
  select (now() at time zone coalesce(nullif(timezone, ''), 'Asia/Bangkok'))::date into v_today from stores where id = p_store_id;
  return jsonb_build_object(
    'enabled', true,
    'people', coalesce((select jsonb_agg(jsonb_build_object('userId', p.user_id, 'name', p.name, 'kind', p.kind, 'me', p.user_id = auth.uid())
                                order by (p.user_id = auth.uid()) desc, p.kind, p.name) from ingredient_own_use_members(p_store_id) p), '[]'::jsonb),
    -- วันนี้ · พนักงานเห็นเฉพาะที่ตัวเองกดหรือที่เป็นชื่อตัวเอง ผู้จัดการขึ้นไปเห็นทั้งร้าน
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'name', o.item_name, 'options', to_jsonb(o.option_names), 'quantity', o.quantity,
               'unit', o.unit, 'ownCup', o.own_cup, 'consumerName', o.consumer_name, 'createdAt', o.created_at,
               'canCancel', v_manager or o.created_by = auth.uid()) order by o.created_at desc, o.line_no)
        from ingredient_own_use o join stores s on s.id = o.store_id
       where o.store_id = p_store_id and o.voided_at is null and o.created_at >= now() - interval '2 days'
         and (o.created_at at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date = v_today
         and (v_manager or o.created_by = auth.uid() or o.consumer_user_id = auth.uid())), '[]'::jsonb));
end;
$$;

-- p_items: [{"productId","variantId"?,"optionIds"?,"quantity"}] หรือ [{"ingredientId","quantity"}] (หน่วยใช้)
-- ไม่มีบิล: ไม่แตะยอดขาย GP หรือลิ้นชัก · ส่งซ้ำด้วย request เดิม = ไม่บันทึกเพิ่ม
create or replace function public.ingredient_own_use_create(
  p_store_id uuid, p_consumer_id uuid, p_items jsonb, p_own_cup boolean, p_note text, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_own_use_guard(p_store_id);
  v_person record;
  v_deduct boolean;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_item jsonb;
  v_no int := 0;
  v_qty numeric;
  v_product record;
  v_ing record;
  v_variant uuid;
  v_variant_name text;
  v_options uuid[];
  v_option_names text[];
  v_id uuid;
  v_line record;
  v_stock ingredient_stock%rowtype;
  v_touched uuid[] := '{}';
  v_no_recipe text[] := '{}';
begin
  if p_request_id is null or char_length(coalesce(v_note, '')) > 200
     or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'own_use_invalid';
  end if;
  if p_consumer_id is null then raise exception 'own_use_no_person'; end if;
  select * into v_person from ingredient_own_use_members(p_store_id) m where m.user_id = p_consumer_id;
  if not found then raise exception 'own_use_no_person'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ingredient-stock:' || p_store_id, 0));
  if exists (select 1 from ingredient_own_use where store_id = p_store_id and request_id = p_request_id) then
    return jsonb_build_object('repeated', true, 'noRecipe', '[]'::jsonb);
  end if;
  perform ingredient_usage_apply(p_store_id);
  select recipe_stock_mode = 'deduct' into v_deduct from stores where id = p_store_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_no := v_no + 1;
    v_qty := round((v_item->>'quantity')::numeric, 4);
    if v_qty is null or v_qty <= 0 or v_qty > 999999 then raise exception 'own_use_invalid_qty'; end if;

    if nullif(v_item->>'ingredientId', '') is not null then
      select id, name, usage_unit into v_ing from ingredients where id = (v_item->>'ingredientId')::uuid and store_id = p_store_id and is_active;
      if not found then raise exception 'own_use_item_not_found'; end if;
      insert into ingredient_own_use (organization_id, store_id, request_id, line_no, kind, item_name, unit, quantity,
                                      consumer_user_id, consumer_name, consumer_kind, note, created_by)
      values (v_org, p_store_id, p_request_id, v_no, 'ingredient', v_ing.name, v_ing.usage_unit, v_qty,
              p_consumer_id, v_person.name, v_person.kind, v_note, auth.uid()) returning id into v_id;
      insert into ingredient_own_use_lines (own_use_id, ingredient_id, qty, unit_cost) values (v_id, v_ing.id, v_qty, ingredient_cost_now(v_ing.id));
    else
      select p.id, p.name, p.sourcing_mode into v_product from products p
       where p.id = nullif(v_item->>'productId', '')::uuid and p.store_id = p_store_id and p.is_active;
      if not found then raise exception 'own_use_item_not_found'; end if;
      -- เบียร์ ขนม ของฝากขาย ตัดสต็อกสินค้าคนละระบบ
      if v_product.sourcing_mode <> 'made' then raise exception 'own_use_not_made'; end if;
      if v_qty <> trunc(v_qty) or v_qty > 100 then raise exception 'own_use_invalid_qty'; end if;
      v_variant := nullif(v_item->>'variantId', '')::uuid;
      v_variant_name := null;
      if v_variant is not null then
        select name into v_variant_name from product_variants where id = v_variant and product_id = v_product.id;
        if not found then raise exception 'own_use_item_not_found'; end if;
      end if;
      select coalesce(array_agg(o.id order by g.sort_order, o.sort_order, o.id), '{}'), coalesce(array_agg(o.name order by g.sort_order, o.sort_order, o.id), '{}')
        into v_options, v_option_names
        from modifier_options o join modifier_groups g on g.id = o.modifier_group_id
       where g.product_id = v_product.id
         and o.id in (select x::uuid from jsonb_array_elements_text(case when jsonb_typeof(v_item->'optionIds') = 'array' then v_item->'optionIds' else '[]'::jsonb end) x);
      insert into ingredient_own_use (organization_id, store_id, request_id, line_no, kind, product_id, variant_id, option_ids, item_name, option_names,
                                      unit, quantity, own_cup, consumer_user_id, consumer_name, consumer_kind, note, created_by)
      values (v_org, p_store_id, p_request_id, v_no, 'menu', v_product.id, v_variant, v_options, v_product.name,
              case when v_variant_name is null then v_option_names else array_prepend(v_variant_name, v_option_names) end,
              'ที่', v_qty, coalesce(p_own_cup, false), p_consumer_id, v_person.name, v_person.kind, v_note, auth.uid()) returning id into v_id;
      insert into ingredient_own_use_lines (own_use_id, ingredient_id, qty, unit_cost)
      select v_id, rl.ingredient_id, round(rl.quantity / (i.yield_pct / 100) * v_qty, 4), ingredient_cost_now(rl.ingredient_id)
        from costing_recipe_lines(v_product.id, v_variant, v_options) rl
        join ingredients i on i.id = rl.ingredient_id
       where round(rl.quantity / (i.yield_pct / 100) * v_qty, 4) > 0
         and not (coalesce(p_own_cup, false) and ingredient_is_cupware(i.name, i.usage_unit, i.own_cup_skip));
      if not exists (select 1 from recipe_lines where product_id = v_product.id) then
        update ingredient_own_use set has_recipe = false where id = v_id;
        v_no_recipe := v_no_recipe || v_product.name;
      end if;
    end if;
  end loop;

  -- จดอย่างเดียวในช่วงเทียบ 7 วัน ตัดยอดเมื่อร้านเปิดตัดยอดจากการขายแล้ว: ยอดคลังจึงใช้กติกาเดียวกันทั้งสองทาง
  if v_deduct then
    for v_line in
      select l.own_use_id, l.ingredient_id, l.qty from ingredient_own_use_lines l join ingredient_own_use o on o.id = l.own_use_id
       where o.store_id = p_store_id and o.request_id = p_request_id order by l.ingredient_id, l.own_use_id
    loop
      select * into v_stock from ingredient_stock where ingredient_id = v_line.ingredient_id for update;
      continue when not found;
      insert into ingredient_movements (organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, unit_cost,
                                        reason, reference_type, reference_id, actor_id)
      values (v_org, p_store_id, v_line.ingredient_id, 'own_use', -v_line.qty, v_stock.on_hand, v_stock.on_hand - v_line.qty, v_stock.avg_unit_cost,
              'ใช้เอง', 'ingredient_own_use', v_line.own_use_id, auth.uid());
      update ingredient_stock set on_hand = on_hand - v_line.qty, updated_at = now() where ingredient_id = v_line.ingredient_id;
      update ingredient_own_use_lines set deducted = true where own_use_id = v_line.own_use_id and ingredient_id = v_line.ingredient_id;
      v_touched := v_touched || v_line.ingredient_id;
    end loop;
    if cardinality(v_touched) > 0 then perform ingredient_sale_due(p_store_id, v_touched); end if;
  end if;
  return jsonb_build_object('repeated', false, 'noRecipe', to_jsonb(v_no_recipe));
end;
$$;

-- กดผิด: คนที่กดยกเลิกเองได้ในวันเดียวกัน ผู้จัดการขึ้นไปยกเลิกได้เสมอ · นับสต็อกไปแล้วหลังจากนั้น ยอดนับถูกอยู่แล้วจึงไม่บวกคืน
create or replace function public.ingredient_own_use_cancel(p_store_id uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', false);
  v_own ingredient_own_use%rowtype;
  v_line record;
  v_stock ingredient_stock%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('ingredient-stock:' || p_store_id, 0));
  select * into v_own from ingredient_own_use where id = p_id and store_id = p_store_id for update;
  if not found then raise exception 'own_use_not_found'; end if;
  if not auth_user_role_in_store(v_org, p_store_id, 'manager') then
    if v_own.created_by <> auth.uid() then raise exception 'own_use_not_found'; end if;
    if (select (v_own.created_at at time zone z.tz)::date <> (now() at time zone z.tz)::date
          from (select coalesce(nullif(timezone, ''), 'Asia/Bangkok') as tz from stores where id = p_store_id) z) then
      raise exception 'own_use_too_old';
    end if;
  end if;
  if v_own.voided_at is not null then return jsonb_build_object('repeated', true); end if;
  update ingredient_own_use set voided_at = now(), voided_by = auth.uid() where id = v_own.id;
  for v_line in select * from ingredient_own_use_lines where own_use_id = v_own.id and deducted order by ingredient_id loop
    select * into v_stock from ingredient_stock where ingredient_id = v_line.ingredient_id for update;
    continue when not found
      or exists (select 1 from ingredient_movements m where m.ingredient_id = v_line.ingredient_id and m.created_at > v_own.created_at
                    and m.movement_type in ('opening', 'manual_adjust', 'count_adjust', 'negative_reset'))
      or exists (select 1 from ingredient_counts c where c.ingredient_id = v_line.ingredient_id and c.last_counted_at > v_own.created_at
                    and c.status in ('pending', 'matched', 'approved'));
    insert into ingredient_movements (organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, unit_cost,
                                      reason, reference_type, reference_id, actor_id)
    values (v_org, p_store_id, v_line.ingredient_id, 'own_use_void', v_line.qty, v_stock.on_hand, v_stock.on_hand + v_line.qty, v_stock.avg_unit_cost,
            'ยกเลิกใช้เอง', 'ingredient_own_use', v_own.id, auth.uid());
    update ingredient_stock set on_hand = on_hand + v_line.qty, updated_at = now() where ingredient_id = v_line.ingredient_id;
  end loop;
  return jsonb_build_object('repeated', false);
end;
$$;

revoke all on function public.ingredient_own_use_sheet(uuid) from public, anon;
revoke all on function public.ingredient_own_use_create(uuid, uuid, jsonb, boolean, text, uuid) from public, anon;
revoke all on function public.ingredient_own_use_cancel(uuid, uuid) from public, anon;
grant execute on function public.ingredient_own_use_sheet(uuid) to authenticated, service_role;
grant execute on function public.ingredient_own_use_create(uuid, uuid, jsonb, boolean, text, uuid) to authenticated, service_role;
grant execute on function public.ingredient_own_use_cancel(uuid, uuid) to authenticated, service_role;

-- 9) รายงานของเสียเป็นบาท (ผู้จัดการขึ้นไป) และรายคน (เจ้าของ/แอดมิน) -------------
-- ขาดตอนนับคิดเฉพาะช่วงที่ร้านตัดยอดจากการขายแล้ว และมีการตั้งยอดหรือนับก่อนหน้าในช่วงนั้น
-- ไม่อย่างนั้นของที่ขายไปจะถูกนับเป็นของขาด · แยกตามสาเหตุที่คนนับเลือก บิลที่ยังไม่ลงไม่ใช่ของเสีย
create or replace function public.ingredient_shortages(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns table (movement_id uuid, ingredient_id uuid, reason text, qty numeric, unit_cost numeric, created_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.id, m.ingredient_id,
         coalesce((select e.reason from ingredient_count_entries e where e.count_id = m.reference_id and e.reason is not null
                    order by e.counted_at desc limit 1), 'unknown'),
         -m.qty_delta, m.unit_cost, m.created_at
    from ingredient_movements m
    join stores s on s.id = m.store_id
   where m.store_id = p_store_id and m.movement_type = 'count_adjust' and m.qty_delta < 0
     and m.created_at >= p_from and m.created_at < p_to
     and s.recipe_deduct_started_at is not null and m.created_at <= coalesce(s.recipe_deduct_ended_at, 'infinity')
     and greatest(
       (select max(x.created_at) from ingredient_movements x where x.ingredient_id = m.ingredient_id and x.created_at < m.created_at
           and x.movement_type in ('opening', 'manual_adjust', 'count_adjust', 'negative_reset')),
       (select max(c.last_counted_at) from ingredient_counts c where c.ingredient_id = m.ingredient_id and c.status = 'matched' and c.last_counted_at < m.created_at)
     ) >= s.recipe_deduct_started_at;
$$;
revoke all on function public.ingredient_shortages(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.ingredient_waste_report(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from stores s where s.id = p_store_id and auth_user_role_in_store(s.organization_id, s.id, 'manager')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    with own as materialized (
      select o.id, o.consumer_kind, l.ingredient_id, l.qty, l.qty * l.unit_cost as cost
        from ingredient_own_use o left join ingredient_own_use_lines l on l.own_use_id = o.id
       where o.store_id = p_store_id and o.voided_at is null and o.created_at >= p_from and o.created_at < p_to
    ),
    -- แถวที่จดก่อนมีช่องต้นทุนใช้ราคาซื้อล่าสุดแทน
    waste as (
      select u.basis, u.qty * coalesce(u.unit_cost, ingredient_cost_now(u.ingredient_id)) as cost
        from ingredient_usage u where u.store_id = p_store_id and u.kind = 'waste' and u.created_at >= p_from and u.created_at < p_to
    ),
    short as materialized (select * from ingredient_shortages(p_store_id, p_from, p_to))
    select jsonb_build_object(
      'ownOwner', jsonb_build_object('count', (select count(distinct id) from own where consumer_kind = 'owner'), 'cost', (select round(coalesce(sum(cost), 0), 2) from own where consumer_kind = 'owner')),
      'ownStaff', jsonb_build_object('count', (select count(distinct id) from own where consumer_kind = 'staff'), 'cost', (select round(coalesce(sum(cost), 0), 2) from own where consumer_kind = 'staff')),
      'ownForgotten', (select round(coalesce(sum(qty * unit_cost), 0), 2) from short where reason = 'own_use'),
      'cancelledMade', (select round(coalesce(sum(cost), 0), 2) from waste where basis = 'kitchen'),
      'cancelledPaid', (select round(coalesce(sum(cost), 0), 2) from waste where basis = 'paid'),
      'countWaste', (select round(coalesce(sum(qty * unit_cost), 0), 2) from short where reason = 'waste'),
      'shortUnknown', (select round(coalesce(sum(qty * unit_cost), 0), 2) from short where reason = 'unknown'),
      'billPending', (select round(coalesce(sum(qty * unit_cost), 0), 2) from short where reason = 'bill'),
      'deducting', (select recipe_deduct_started_at is not null from stores where id = p_store_id),
      'ownQty', coalesce((select jsonb_object_agg(x.ingredient_id, x.qty) from (select ingredient_id, sum(qty) as qty from own where ingredient_id is not null group by ingredient_id) x), '{}'::jsonb),
      'shortTop', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'unit', i.usage_unit, 'qty', x.qty, 'cost', round(x.cost, 2)) order by x.cost desc)
         from (select ingredient_id, sum(qty) as qty, sum(qty * unit_cost) as cost from short where reason = 'unknown' group by ingredient_id order by cost desc limit 5) x
         join ingredients i on i.id = x.ingredient_id), '[]'::jsonb)));
end;
$$;

create or replace function public.ingredient_own_use_report(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from stores s where s.id = p_store_id and auth_user_role_in_store(s.organization_id, s.id, 'admin')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    with own as materialized (
      select o.*, coalesce(c.cost, 0) as cost
        from ingredient_own_use o
        left join lateral (select sum(l.qty * l.unit_cost) as cost from ingredient_own_use_lines l where l.own_use_id = o.id) c on true
       where o.store_id = p_store_id and o.voided_at is null and o.created_at >= p_from and o.created_at < p_to
    ),
    items as (
      select consumer_user_id, kind, item_name, option_names, unit, sum(quantity) as qty, sum(cost) as cost,
             row_number() over (partition by consumer_user_id order by (kind = 'menu') desc, sum(quantity) desc, item_name) as rn
        from own group by consumer_user_id, kind, item_name, option_names, unit
    )
    select jsonb_build_object(
      'people', coalesce((select jsonb_agg(p.x order by p.cost desc, p.x->>'name') from (
        select sum(o.cost) as cost, jsonb_build_object(
          'userId', o.consumer_user_id, 'name', (array_agg(o.consumer_name order by o.created_at desc))[1], 'kind', (array_agg(o.consumer_kind order by o.created_at desc))[1],
          'menus', coalesce(sum(o.quantity) filter (where o.kind = 'menu'), 0), 'picks', count(*) filter (where o.kind = 'ingredient'),
          'cost', round(sum(o.cost), 2),
          'top', (select jsonb_build_object('name', i.item_name, 'options', to_jsonb(i.option_names), 'qty', i.qty, 'unit', i.unit, 'kind', i.kind)
                    from items i where i.consumer_user_id = o.consumer_user_id and i.rn = 1)) as x
          from own o group by o.consumer_user_id) p), '[]'::jsonb),
      'forgotten', (select round(coalesce(sum(qty * unit_cost), 0), 2) from ingredient_shortages(p_store_id, p_from, p_to) where reason = 'own_use'),
      'entries', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'userId', o.consumer_user_id, 'kind', o.kind, 'name', o.item_name,
          'options', to_jsonb(o.option_names), 'quantity', o.quantity, 'unit', o.unit, 'ownCup', o.own_cup, 'hasRecipe', o.has_recipe,
          'cost', round(o.cost, 2), 'note', o.note, 'createdAt', o.created_at, 'createdBy', coalesce(b.name, 'พนักงาน')) order by o.created_at desc)
        from (select * from own order by created_at desc limit 500) o
        left join ingredient_own_use_members(p_store_id) b on b.user_id = o.created_by), '[]'::jsonb)));
end;
$$;

revoke all on function public.ingredient_waste_report(uuid, timestamptz, timestamptz) from public, anon;
revoke all on function public.ingredient_own_use_report(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.ingredient_waste_report(uuid, timestamptz, timestamptz) to authenticated, service_role;
grant execute on function public.ingredient_own_use_report(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- 10) งานทุก 1 นาทีเดิม: ตัดยอดก่อน แล้วค่อยถามว่ามีอะไรต้องส่ง (ธุรกรรมเดียว เตือนได้ในนาทีเดียวกัน) --------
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
