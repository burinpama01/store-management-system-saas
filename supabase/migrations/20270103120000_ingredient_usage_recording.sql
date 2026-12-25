-- ============================================================
-- จดการใช้วัตถุดิบตามสูตร (แผน Plan/Recipe Stock Deduction Plan v4.html ระยะ 0–1)
--
--   * จดอย่างเดียว ไม่ตัดยอด: ไม่อ่าน/ไม่เขียน ingredient_stock และ ingredient_movements
--   * ปิดทุกสาขาเป็นค่าเริ่มต้น (stores.recipe_stock_mode = 'off') เจ้าของ/แอดมินเปิดทีละสาขา
--   * การจดล้มต้องไม่ทำให้การขายล้ม: ห่อ exception แล้วลง system_event_logs
--   * สต็อกมีสองฝั่งคงที่ bar / kitchen (เจ้าของยืนยัน 2026-12-25) ฝั่งมาจากสถานีครัวของรายการ ณ ตอนขาย
--   * ต้องขึ้นก่อนโค้ด: หน้าต้นทุนอ่าน recipe_lines.replaces_ingredient_id
--   * ถอยกลับ: ตั้ง recipe_stock_mode = 'off' — การขายกลับเป็นแบบเดิมทันที ประวัติที่จดไว้ยังอยู่
-- ============================================================

alter table public.stores
  add column if not exists recipe_stock_mode text not null default 'off',
  add column if not exists recipe_usage_started_at timestamptz,
  add column if not exists recipe_usage_ended_at timestamptz;
alter table public.stores drop constraint if exists stores_recipe_stock_mode_check;
-- ระยะ 2 (ตัดยอดจริง) จะเพิ่ม 'deduct' — ตอนนี้ฐานข้อมูลยังไม่ยอมให้ตั้ง
alter table public.stores
  add constraint stores_recipe_stock_mode_check check (recipe_stock_mode in ('off', 'record'));
comment on column public.stores.recipe_stock_mode is
  'off = ไม่ทำอะไร · record = จดการใช้วัตถุดิบตามสูตรลง ingredient_usage โดยไม่ตัดยอดคลัง';

alter table public.kitchen_stations add column if not exists stock_side text;
alter table public.kitchen_stations drop constraint if exists kitchen_stations_stock_side_check;
alter table public.kitchen_stations
  add constraint kitchen_stations_stock_side_check check (stock_side is null or stock_side in ('bar', 'kitchen'));
comment on column public.kitchen_stations.stock_side is
  'เมนูของสถานีนี้ใช้วัตถุดิบจากฝั่งไหน: bar / kitchen (null = ยังไม่ได้ตั้ง)';

-- ------------------------------------------------------------
-- "ใช้แทน": บรรทัดของตัวเลือกเสริมที่แทนวัตถุดิบเดิม เช่น วิปครีม → ฝาโดม 1 ใช้แทน ฝาเรียบ
-- ------------------------------------------------------------
alter table public.recipe_lines
  add column if not exists replaces_ingredient_id uuid references public.ingredients(id) on delete restrict;
alter table public.recipe_lines drop constraint if exists recipe_lines_replaces_option_only;
alter table public.recipe_lines
  add constraint recipe_lines_replaces_option_only
  check (replaces_ingredient_id is null or (modifier_option_id is not null and replaces_ingredient_id <> ingredient_id));
create index if not exists recipe_lines_replaces_idx
  on public.recipe_lines (replaces_ingredient_id) where replaces_ingredient_id is not null;

drop policy if exists "recipe_lines_manager" on public.recipe_lines;
create policy "recipe_lines_manager" on public.recipe_lines for all
  using (auth_user_role_in_store(organization_id, store_id, 'manager'))
  with check (
    auth_user_role_in_store(organization_id, store_id, 'manager')
    and exists (select 1 from public.products p where p.id = product_id and p.store_id = recipe_lines.store_id)
    and exists (select 1 from public.ingredients i where i.id = ingredient_id and i.store_id = recipe_lines.store_id)
    and (replaces_ingredient_id is null or exists (
      select 1 from public.ingredients i where i.id = replaces_ingredient_id and i.store_id = recipe_lines.store_id
    ))
    and (variant_id is null or exists (
      select 1 from public.product_variants v where v.id = variant_id and v.product_id = recipe_lines.product_id
    ))
    and (modifier_option_id is null or exists (
      select 1
        from public.modifier_options o
        join public.modifier_groups g on g.id = o.modifier_group_id
       where o.id = modifier_option_id and g.product_id = recipe_lines.product_id
    ))
  );

-- ------------------------------------------------------------
-- วัตถุดิบที่ใช้จริงต่อ 1 หน่วย — กติกาเดียวกับ src/modules/costing/math.ts recipeLinesFor
--   1) บรรทัดหลัก + variant ที่ขาย + ตัวเลือกที่เลือก
--   2) บรรทัด "ใช้แทน" มีผลเมื่อของที่ถูกแทนอยู่ในชุดที่ใช้จริง (ต่อกันได้: ฝาร้อน → ฝาเรียบ → ฝาโดม) ไม่มีให้ข้าม
--   3) ของที่ถูกแทนหายไป · หลายตัวเลือกแทนของเดิมด้วยของเดียวกัน นับครั้งเดียว (ปั่น + วิปครีม = ฝาโดม 1)
-- ต้นทุนและการจดใช้ตัวนี้ร่วมกัน
-- ------------------------------------------------------------
create or replace function public.costing_recipe_lines(p_product_id uuid, p_variant_id uuid, p_option_ids uuid[])
returns table (ingredient_id uuid, quantity numeric)
language sql
stable
set search_path = public
as $$
  with recursive sel as (
    select rl.id, rl.ingredient_id, rl.replaces_ingredient_id, rl.quantity
      from recipe_lines rl
     where rl.product_id = p_product_id
       and (rl.variant_id is null or rl.variant_id = p_variant_id)
       and (rl.modifier_option_id is null or rl.modifier_option_id = any(coalesce(p_option_ids, '{}'::uuid[])))
  ),
  act as (
    select s.id, s.ingredient_id, s.replaces_ingredient_id, s.quantity from sel s where s.replaces_ingredient_id is null
    union
    select s.id, s.ingredient_id, s.replaces_ingredient_id, s.quantity
      from sel s join act a on a.ingredient_id = s.replaces_ingredient_id
  ),
  kept as (
    select a.ingredient_id, a.quantity from act a where a.replaces_ingredient_id is null
    union all
    select a.ingredient_id, max(a.quantity) from act a
     where a.replaces_ingredient_id is not null
     group by a.replaces_ingredient_id, a.ingredient_id
  )
  select k.ingredient_id, sum(k.quantity)
    from kept k
   where not exists (select 1 from act a where a.replaces_ingredient_id = k.ingredient_id)
   group by k.ingredient_id;
$$;
revoke all on function public.costing_recipe_lines(uuid, uuid, uuid[]) from public, anon, authenticated;

create or replace function public.costing_plate_cost(p_product_id uuid, p_variant_id uuid, p_option_ids uuid[])
returns table (unit_cost numeric, packaging_cost numeric)
language sql
stable
set search_path = public
as $$
  with lines as (
    select rl.quantity * (i.purchase_price / i.usage_per_purchase / (i.yield_pct / 100)) as line_cost
      from costing_recipe_lines(p_product_id, p_variant_id, p_option_ids) rl
      join ingredients i on i.id = rl.ingredient_id
  )
  select
    (select round(sum(line_cost), 4) from lines) as unit_cost,
    (select pcs.packaging_cost from product_cost_settings pcs where pcs.product_id = p_product_id) as packaging_cost;
$$;
revoke all on function public.costing_plate_cost(uuid, uuid, uuid[]) from public, anon, authenticated;

-- ------------------------------------------------------------
-- บันทึกสูตร: เพิ่ม replacesIngredientId ("" = บวกเพิ่มตามเดิม)
-- ------------------------------------------------------------
create or replace function public.costing_save_menu(
  p_product_id uuid,
  p_lines jsonb,
  p_packaging_cost numeric,
  p_target_food_cost_pct numeric
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_store uuid;
  v_org uuid;
begin
  select p.store_id, s.organization_id into v_store, v_org
    from products p
    join stores s on s.id = p.store_id
   where p.id = p_product_id;
  if v_store is null then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  if not auth_user_role_in_store(v_org, v_store, 'manager') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- p_lines null ต้องปฏิเสธ (null <> 'array' เป็น null → ไม่ raise แล้วจะลบสูตรทิ้งหมด)
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 120 then
    raise exception 'invalid lines' using errcode = '22023';
  end if;

  delete from recipe_lines where store_id = v_store and product_id = p_product_id;
  insert into recipe_lines (organization_id, store_id, product_id, variant_id, modifier_option_id, ingredient_id, quantity,
                            replaces_ingredient_id)
  select v_org, v_store, p_product_id,
         nullif(el->>'variantId', '')::uuid,
         nullif(coalesce(el->>'modifierOptionId', ''), '')::uuid,
         (el->>'ingredientId')::uuid,
         (el->>'quantity')::numeric,
         nullif(coalesce(el->>'replacesIngredientId', ''), '')::uuid
    from jsonb_array_elements(p_lines) el;

  insert into product_cost_settings (product_id, organization_id, store_id, packaging_cost, target_food_cost_pct, updated_at)
  values (p_product_id, v_org, v_store, coalesce(p_packaging_cost, 0), p_target_food_cost_pct, now())
  on conflict (product_id) do update
    set packaging_cost = excluded.packaging_cost,
        target_food_cost_pct = excluded.target_food_cost_pct,
        updated_at = now();
end;
$$;
revoke all on function public.costing_save_menu(uuid, jsonb, numeric, numeric) from public, anon;
grant execute on function public.costing_save_menu(uuid, jsonb, numeric, numeric) to authenticated;

-- p_merge = true (ใช้คู่กับ p_apply_same_name): เมนูอื่นได้เฉพาะบรรทัดที่เพิ่ง "เพิ่ม/แก้" ในตัวเลือกนี้
--   สูตรเดิมของเมนูอื่น (เช่น น้ำแข็งคนละปริมาณ) อยู่ครบ — ใช้ใส่แก้ว/ฝา/หลอดทีเดียวทุกเมนู
-- ค่าเริ่มต้น false = พฤติกรรมเดิม (แทนที่ทั้งชุด) โค้ดเก่าที่ส่ง 3 ค่ายังทำงานเหมือนเดิม
drop function if exists public.costing_save_option_lines(uuid, jsonb, boolean);
create or replace function public.costing_save_option_lines(
  p_option_id uuid,
  p_lines jsonb,
  p_apply_same_name boolean,
  p_merge boolean default false
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_store uuid;
  v_org uuid;
  v_group_name text;
  v_option_name text;
  v_count integer := 0;
  v_target record;
  v_changed jsonb;
begin
  select p.store_id, s.organization_id, g.name, o.name
    into v_store, v_org, v_group_name, v_option_name
    from modifier_options o
    join modifier_groups g on g.id = o.modifier_group_id
    join products p on p.id = g.product_id
    join stores s on s.id = p.store_id
   where o.id = p_option_id;
  if v_store is null then
    raise exception 'option not found' using errcode = 'P0002';
  end if;
  if not auth_user_role_in_store(v_org, v_store, 'manager') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- null ต้องปฏิเสธ (null <> 'array' เป็น null → จะลบบรรทัดทิ้งหมดโดยไม่ตั้งใจ)
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 30 then
    raise exception 'invalid lines' using errcode = '22023';
  end if;

  -- บรรทัดที่ต่างจากของเดิมในตัวเลือกต้นทาง (อ่านก่อนลบ)
  select coalesce(jsonb_agg(el), '[]'::jsonb) into v_changed
    from jsonb_array_elements(p_lines) el
   where not exists (
     select 1 from recipe_lines rl
      where rl.modifier_option_id = p_option_id
        and rl.ingredient_id = (el->>'ingredientId')::uuid
        and rl.quantity = (el->>'quantity')::numeric
        and rl.replaces_ingredient_id is not distinct from nullif(coalesce(el->>'replacesIngredientId', ''), '')::uuid
   );

  for v_target in
    select o2.id as option_id, g2.product_id
      from modifier_options o2
      join modifier_groups g2 on g2.id = o2.modifier_group_id
      join products p2 on p2.id = g2.product_id
     where p2.store_id = v_store
       and (
         o2.id = p_option_id
         or (
           coalesce(p_apply_same_name, false)
           and p2.is_active
           and o2.is_active
           and lower(btrim(g2.name)) = lower(btrim(v_group_name))
           and lower(btrim(o2.name)) = lower(btrim(v_option_name))
         )
       )
  loop
    if coalesce(p_merge, false) and v_target.option_id <> p_option_id then
      delete from recipe_lines
       where store_id = v_store and modifier_option_id = v_target.option_id
         and ingredient_id in (select (el->>'ingredientId')::uuid from jsonb_array_elements(v_changed) el);
    else
      delete from recipe_lines where store_id = v_store and modifier_option_id = v_target.option_id;
    end if;
    insert into recipe_lines (organization_id, store_id, product_id, variant_id, modifier_option_id, ingredient_id, quantity,
                              replaces_ingredient_id)
    select v_org, v_store, v_target.product_id, null, v_target.option_id,
           (el->>'ingredientId')::uuid,
           (el->>'quantity')::numeric,
           nullif(coalesce(el->>'replacesIngredientId', ''), '')::uuid
      from jsonb_array_elements(
        case when coalesce(p_merge, false) and v_target.option_id <> p_option_id then v_changed else p_lines end
      ) el;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;
revoke all on function public.costing_save_option_lines(uuid, jsonb, boolean, boolean) from public, anon;
grant execute on function public.costing_save_option_lines(uuid, jsonb, boolean, boolean) to authenticated;

-- ------------------------------------------------------------
-- สมุดจดการใช้ (หน่วยใช้ เช่น กรัม/ใบ) — เขียนโดย trigger เท่านั้น
--   use     +  ขาย
--   restore −  ยกเลิกก่อนทำ / ลดจำนวน / ลบรายการ (คืน) หรือย้ายไปเป็นของเสีย
--   waste   +  ยกเลิกหลังทำ (เขียนคู่กับ restore เท่ากัน → ผลรวมการใช้ไม่เปลี่ยน)
--   ผลรวม qty ทุกแถว = ของที่ใช้ไปจริง · use+restore = ใช้กับบิลที่ขายได้
-- order_id/order_item_id ไม่ผูก FK: ลบบิลซ้ำแล้วประวัติการคืนต้องยังอยู่ · ย้าย/รวมบิลไม่ต้องแก้สมุด
-- ------------------------------------------------------------
create table if not exists public.ingredient_usage (
  id              bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  -- ลบวัตถุดิบที่เคยใช้ไม่ได้ (ประวัติต้องอยู่ครบ) · no action ไม่ใช่ restrict: ลบทั้งร้านยัง cascade ได้
  ingredient_id   uuid not null references public.ingredients(id) on delete no action,
  product_id      uuid,
  order_id        uuid not null,
  order_item_id   uuid not null,
  side            text check (side is null or side in ('bar', 'kitchen')),
  kind            text not null check (kind in ('use', 'restore', 'waste')),
  qty             numeric(16,4) not null check (case when kind = 'restore' then qty < 0 else qty > 0 end),
  -- waste: kitchen = ครัวเริ่มทำแล้ว · paid = จ่ายแล้วแต่ไม่มีสถานะครัว (ต้องถามร้านว่าทำไปหรือยัง)
  basis           text check (basis is null or basis in ('kitchen', 'paid')),
  -- ตัวเลือกมาจากแอปเดลิเวอรีที่จับคู่ไม่ได้ ใช้ตัวเลือกเริ่มต้นแทน
  is_estimated    boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists ingredient_usage_store_time_idx on public.ingredient_usage (store_id, created_at desc);
create index if not exists ingredient_usage_item_idx on public.ingredient_usage (order_item_id);
create index if not exists ingredient_usage_ingredient_idx on public.ingredient_usage (ingredient_id);

alter table public.ingredient_usage enable row level security;
drop policy if exists "ingredient_usage_manager_select" on public.ingredient_usage;
create policy "ingredient_usage_manager_select" on public.ingredient_usage for select
  using (auth_user_role_in_store(organization_id, store_id, 'manager'));
revoke all on public.ingredient_usage from anon, authenticated;
grant select on public.ingredient_usage to authenticated;

-- ตัวเลือกของรายการ: id ที่ส่งมา → ชื่อตัวเลือก (เดลิเวอรีไม่มี id) → ตัวเลือกเริ่มต้นของกลุ่มบังคับ (= ค่าประมาณ)
-- เติมค่าเริ่มต้นเฉพาะรายการที่ไม่มี option id เลย — POS/QR/ออนไลน์ตรวจกลุ่มบังคับก่อนขายอยู่แล้ว
create or replace function public.ingredient_usage_options(p_product_id uuid, p_modifiers jsonb)
returns table (option_ids uuid[], is_estimated boolean)
language plpgsql
stable
set search_path = public
as $$
declare
  v_ids uuid[] := costing_modifier_option_ids(p_modifiers);
  v_fill uuid[];
begin
  if cardinality(v_ids) > 0 then
    return query select v_ids, false;
    return;
  end if;

  select coalesce(array_agg(x.id), '{}'::uuid[]) into v_ids
    from (
      -- ชื่อเดียวกันในหลายกลุ่ม = ไม่รู้ว่าอันไหน ไม่เดา
      select (array_agg(o.id))[1] as id
        from jsonb_array_elements(case when jsonb_typeof(p_modifiers) = 'array' then p_modifiers else '[]'::jsonb end) m
        join modifier_groups g on g.product_id = p_product_id
        join modifier_options o on o.modifier_group_id = g.id and o.is_active
         and lower(btrim(o.name)) = lower(btrim(m->'option'->>'name'))
       group by lower(btrim(o.name))
      having count(distinct o.id) = 1
    ) x;

  select coalesce(array_agg(d.id), '{}'::uuid[]) into v_fill
    from modifier_groups g
    cross join lateral (
      select o.id from modifier_options o
       where o.modifier_group_id = g.id and o.is_active
       order by o.is_default desc, o.price_adjustment, o.sort_order, o.id
       limit greatest(g.min_selections, 1)
    ) d
   where g.product_id = p_product_id
     and (g.is_required or g.min_selections > 0)
     and not exists (select 1 from modifier_options o where o.modifier_group_id = g.id and o.id = any(v_ids));

  return query select v_ids || v_fill, cardinality(v_fill) > 0;
end;
$$;
revoke all on function public.ingredient_usage_options(uuid, jsonb) from public, anon, authenticated;

-- p_code: ส่ง sqlstate จากผู้เรียก — ตัวแปรนี้มีเฉพาะในบล็อก exception อ่านตรงนี้จะล้มเงียบและไม่มี log
create or replace function public.ingredient_usage_log_failure(p_action text, p_store uuid, p_code text, p_context jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.system_event_logs (level, source, action, message, error_code, store_id, context, fingerprint)
  values ('error', 'costing.usage', p_action,
          'จดการใช้วัตถุดิบไม่สำเร็จ (การขายยังสำเร็จ)', p_code, p_store, p_context, 'costing.usage:' || p_action);
exception when others then
  null;
end;
$$;
revoke all on function public.ingredient_usage_log_failure(text, uuid, text, jsonb) from public, anon, authenticated;

-- กลับรายการที่จดไว้ของ order_item ตามสัดส่วน · p_basis null = คืน, มีค่า = ย้ายเป็นของเสีย
-- คิดจากยอดที่ยังเปิดอยู่ จึงเรียกซ้ำได้โดยไม่คืนซ้ำ · คืนกลับฝั่งเดิมเสมอ
create or replace function public.ingredient_usage_reverse(p_item_id uuid, p_fraction numeric, p_basis text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  with open_qty as (
    select u.organization_id, u.store_id, u.ingredient_id, u.product_id, u.order_id, u.side,
           bool_or(u.is_estimated) as is_estimated,
           round(sum(u.qty) * least(greatest(p_fraction, 0), 1), 4) as qty
      from public.ingredient_usage u
     where u.order_item_id = p_item_id and u.kind in ('use', 'restore')
     group by u.organization_id, u.store_id, u.ingredient_id, u.product_id, u.order_id, u.side
  )
  insert into public.ingredient_usage (organization_id, store_id, ingredient_id, product_id, order_id, order_item_id, side,
                                       kind, qty, basis, is_estimated)
  select o.organization_id, o.store_id, o.ingredient_id, o.product_id, o.order_id, p_item_id, o.side,
         k.kind, o.qty * k.sign, p_basis, o.is_estimated
    from open_qty o
    join (values ('restore', -1), ('waste', 1)) k(kind, sign) on k.kind = 'restore' or p_basis is not null
   where o.qty > 0;
$$;
revoke all on function public.ingredient_usage_reverse(uuid, numeric, text) from public, anon, authenticated;

-- จดการใช้ของรายการ p_units หน่วย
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
begin
  -- เบียร์/ขนม/ฝากขายใช้สต็อกสินค้าของตัวเอง · วันขายแพ็กล่วงหน้ายังไม่ได้ใช้ของ (จดตอนลูกค้ามาใช้สิทธิ์)
  if not exists (select 1 from products p where p.id = p_item.product_id and p.sourcing_mode = 'made')
     or exists (select 1 from prepaid_pass_plans pl where pl.sale_product_id = p_item.product_id) then
    return;
  end if;
  select o.option_ids, o.is_estimated into v_options, v_estimated
    from ingredient_usage_options(p_item.product_id, p_item.modifiers) o;
  select ks.stock_side into v_side from kitchen_stations ks where ks.id = p_item.kitchen_station_id;

  insert into ingredient_usage (organization_id, store_id, ingredient_id, product_id, order_id, order_item_id, side, kind, qty,
                                is_estimated)
  select p_org, p_store, x.ingredient_id, p_item.product_id, p_item.order_id, p_item.id, v_side, 'use', x.qty, v_estimated
    from (
      select rl.ingredient_id, round(rl.quantity / (i.yield_pct / 100) * p_units, 4) as qty
        from costing_recipe_lines(p_item.product_id, p_item.variant_id, v_options) rl
        join ingredients i on i.id = rl.ingredient_id
    ) x
   where x.qty > 0;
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
       where o.id = new.order_id and s.recipe_stock_mode = 'record';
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

drop trigger if exists zz_order_items_usage_insert on public.order_items;
create trigger zz_order_items_usage_insert after insert on public.order_items
  for each row execute function public.ingredient_usage_order_item_after();
-- ไม่ผูก order_id: รวม/ย้ายบิลโต๊ะไม่จดซ้ำและไม่คืน
drop trigger if exists zz_order_items_usage_update on public.order_items;
create trigger zz_order_items_usage_update after update of voided, quantity on public.order_items
  for each row when (old.voided is distinct from new.voided or old.quantity is distinct from new.quantity)
  execute function public.ingredient_usage_order_item_after();
drop trigger if exists zz_order_items_usage_delete on public.order_items;
create trigger zz_order_items_usage_delete after delete on public.order_items
  for each row execute function public.ingredient_usage_order_item_after();

create or replace function public.ingredient_usage_order_status_after()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item record;
begin
  begin
    for v_item in
      select oi.id, oi.fulfillment_status from order_items oi
       where oi.order_id = new.id
         and exists (select 1 from ingredient_usage u where u.order_item_id = oi.id)
    loop
      perform ingredient_usage_reverse(v_item.id, 1, case
        when v_item.fulfillment_status <> 'new' or coalesce(new.prep_status, 'new') <> 'new' then 'kitchen'
        when new.paid_at is not null or old.status = 'paid' then 'paid'
      end);
    end loop;
  exception when others then
    raise warning 'ingredient usage reverse failed for order %: %', new.id, sqlerrm;
    perform ingredient_usage_log_failure('order_status', new.store_id, sqlstate, jsonb_build_object('orderId', new.id, 'error', sqlerrm));
  end;
  return null;
end;
$$;
revoke all on function public.ingredient_usage_order_status_after() from public, anon, authenticated;

drop trigger if exists zz_orders_usage_status on public.orders;
create trigger zz_orders_usage_status after update of status on public.orders
  for each row when (
    new.status in ('voided', 'cancelled', 'refunded')
    and old.status not in ('voided', 'cancelled', 'refunded')
    and new.merged_into_order_id is null
  )
  execute function public.ingredient_usage_order_status_after();

-- ------------------------------------------------------------
-- สวิตช์ (เจ้าของ/แอดมิน) — เปิดใหม่ = เริ่มนับรอบ 7 วันใหม่
-- ------------------------------------------------------------
create or replace function public.recipe_usage_set_mode(p_store_id uuid, p_mode text)
returns text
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
  select organization_id into v_org from stores where id = p_store_id;
  if v_org is null then
    raise exception 'store not found';
  end if;
  if not auth_user_role_in_store(v_org, p_store_id, 'admin') then
    raise exception 'only owner/admin can toggle recipe usage';
  end if;
  if p_mode is null or p_mode not in ('off', 'record') then
    raise exception 'invalid recipe stock mode';
  end if;
  if p_mode = 'record' and not organization_has_stock_management(v_org) then
    raise exception 'recipe usage requires stockManagement access';
  end if;
  update stores
     set recipe_stock_mode = p_mode,
         recipe_usage_started_at = case when p_mode = 'record' then now() else recipe_usage_started_at end,
         recipe_usage_ended_at = case when p_mode = 'record' then null else now() end
   where id = p_store_id and recipe_stock_mode <> p_mode;
  return p_mode;
end;
$$;
revoke all on function public.recipe_usage_set_mode(uuid, text) from public, anon;
grant execute on function public.recipe_usage_set_mode(uuid, text) to authenticated;

-- ------------------------------------------------------------
-- รายงาน: ยอดใช้ต่อวัตถุดิบแยกฝั่ง + บิลที่จดครบ/ตกหล่น + ตัวอย่างบิลไว้เทียบด้วยมือ
-- ตรวจสิทธิ์ manager ครั้งเดียวต้นฟังก์ชัน: ถ้าให้ RLS ตรวจทุกแถว 20,000 รายการใช้ 27 วินาที (วัดจริง) เทียบกับไม่ถึง 1 วินาที
-- ทุกตารางกรองด้วย p_store_id · รวมยอดในฐานข้อมูล ไม่ติดเพดาน 1,000 แถว
-- ------------------------------------------------------------
create or replace function public.ingredient_usage_report(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from stores s where s.id = p_store_id and auth_user_role_in_store(s.organization_id, s.id, 'manager')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
  with u as (
    select * from ingredient_usage where store_id = p_store_id and created_at >= p_from and created_at < p_to
  ),
  per_ingredient as (
    select u.ingredient_id,
           coalesce(sum(qty) filter (where kind <> 'waste' and side = 'bar'), 0) as bar,
           coalesce(sum(qty) filter (where kind <> 'waste' and side = 'kitchen'), 0) as kitchen,
           coalesce(sum(qty) filter (where kind <> 'waste' and side is null), 0) as unknown,
           coalesce(sum(qty) filter (where kind = 'waste' and basis = 'kitchen'), 0) as waste_kitchen,
           coalesce(sum(qty) filter (where kind = 'waste' and basis = 'paid'), 0) as waste_paid
      from u group by u.ingredient_id
  ),
  sold as (
    select oi.id, oi.product_id, oi.product_name, oi.quantity * coalesce(oi.unit_quantity, 1) as qty,
           exists (select 1 from ingredient_usage x where x.order_item_id = oi.id) as recorded,
           exists (select 1 from ingredient_usage x where x.order_item_id = oi.id and x.is_estimated) as estimated
      from orders o
      join order_items oi on oi.order_id = o.id
      join products p on p.id = oi.product_id and p.sourcing_mode = 'made'
     where o.store_id = p_store_id and o.created_at >= p_from and o.created_at < p_to
       and o.status not in ('voided', 'cancelled', 'refunded')
       and oi.voided is not true
       and not exists (select 1 from prepaid_pass_plans pl where pl.sale_product_id = oi.product_id)
  ),
  missing as (
    select s.product_id, max(s.product_name) as name, sum(s.qty) as qty,
           exists (select 1 from recipe_lines rl where rl.product_id = s.product_id) as has_recipe
      from sold s where not s.recorded group by s.product_id
  ),
  sample_items as (
    select oi.id, o.id as order_id, o.order_number, o.created_at, oi.product_name, oi.quantity, oi.modifiers, oi.variant_name
      from (select distinct u.order_item_id from u) d
      join order_items oi on oi.id = d.order_item_id
      join orders o on o.id = oi.order_id
     order by o.created_at desc, oi.id
     limit 12
  )
  select jsonb_build_object(
    'ingredients', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ingredientId', i.id, 'name', i.name, 'category', i.category, 'usageUnit', i.usage_unit,
               'purchaseUnit', i.purchase_unit, 'usagePerPurchase', i.usage_per_purchase,
               'bar', p.bar, 'kitchen', p.kitchen, 'unknown', p.unknown,
               'wasteKitchen', p.waste_kitchen, 'wastePaid', p.waste_paid) order by i.category nulls last, i.name)
        from per_ingredient p join ingredients i on i.id = p.ingredient_id
       where p.bar <> 0 or p.kitchen <> 0 or p.unknown <> 0 or p.waste_kitchen <> 0 or p.waste_paid <> 0), '[]'::jsonb),
    'soldItems', (select count(*) from sold),
    'recordedItems', (select count(*) from sold where recorded),
    'estimatedItems', (select count(*) from sold where estimated),
    'missing', coalesce((select jsonb_agg(jsonb_build_object('productId', m.product_id, 'name', m.name, 'qty', m.qty,
                                                              'hasRecipe', m.has_recipe) order by m.qty desc) from missing m), '[]'::jsonb),
    'samples', coalesce((
      select jsonb_agg(jsonb_build_object(
               'orderItemId', s.id, 'orderNumber', s.order_number, 'createdAt', s.created_at, 'productName', s.product_name,
               'variantName', s.variant_name, 'quantity', s.quantity,
               'options', coalesce((select jsonb_agg(m->'option'->>'name')
                                      from jsonb_array_elements(case when jsonb_typeof(s.modifiers) = 'array' then s.modifiers else '[]'::jsonb end) m), '[]'::jsonb),
               'lines', coalesce((
                 select jsonb_agg(jsonb_build_object('name', i.name, 'unit', i.usage_unit, 'qty', q.qty, 'side', q.side) order by i.name)
                   from (select x.ingredient_id, x.side, sum(x.qty) as qty from ingredient_usage x
                          where x.order_item_id = s.id group by x.ingredient_id, x.side having sum(x.qty) <> 0) q
                   join ingredients i on i.id = q.ingredient_id), '[]'::jsonb)
             ) order by s.created_at desc, s.id) from sample_items s), '[]'::jsonb)
  )
  );
end;
$$;
revoke all on function public.ingredient_usage_report(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.ingredient_usage_report(uuid, timestamptz, timestamptz) to authenticated;
