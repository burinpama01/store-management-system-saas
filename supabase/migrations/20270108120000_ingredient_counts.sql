-- ============================================================
-- ตรวจนับคลังวัตถุดิบตามรอบ (รายวัน / รายอาทิตย์ / รายเดือน) — หน้า "สต็อกวัตถุดิบ" ในแอป POS
--
--   * พนักงานนับ -> ผู้จัดการขึ้นไปอนุมัติ -> ยอดคลังจึงเปลี่ยนผ่านสมุด ingredient_movements
--     กรอกยอดอย่างเดียวไม่เปลี่ยนคลัง · นับตรงกับระบบ = จบ ไม่ต้องอนุมัติ
--   * ห้ามอนุมัติผลนับของตัวเอง ยกเว้นเจ้าของ (เจ้าของตกลง 2026-12-25)
--   * วัตถุดิบที่ใช้ทั้งบาร์และครัวนับฝั่งละครั้ง ยอดรวมสองฝั่งคือยอดของร้าน (คลังยังเก็บยอดเดียวต่อวัตถุดิบ)
--   * รอบเดียวต่อวัตถุดิบต่อช่วงเวลา (unique) + request_id กันส่งซ้ำ
--   * พนักงานอ่าน/เขียนผ่าน RPC เท่านั้น ไม่เห็นราคาหรือต้นทุน
--   * ยอดขั้นต่ำใช้ ingredients.reorder_point เดิม (หน่วยใช้) ร่วมกับหน้าเว็บและระบบแจ้งเตือน
--   * เพิ่มอย่างเดียว ไม่แตะข้อมูลเดิม และไม่เปิดคลังให้ร้านไหน · ต้องขึ้นก่อนโค้ดเว็บ
--   * ถอยกลับ: ปิด stores.inventory_enabled หน้านับหยุดทันที ประวัติที่นับไว้ยังอยู่
-- ============================================================

alter table public.ingredients add column if not exists count_frequency text;
alter table public.ingredients drop constraint if exists ingredients_count_frequency_check;
alter table public.ingredients add constraint ingredients_count_frequency_check
  check (count_frequency is null or count_frequency in ('daily', 'weekly', 'monthly'));
comment on column public.ingredients.count_frequency is
  'รอบตรวจนับ: daily / weekly (เริ่มวันจันทร์) / monthly · null = ยังไม่จัดหมวด ไม่ขึ้นให้นับ';

create table if not exists public.ingredient_counts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  ingredient_id   uuid not null references public.ingredients(id) on delete cascade,
  frequency       text not null check (frequency in ('daily', 'weekly', 'monthly')),
  period_start    date not null,
  -- open = ยังนับไม่ครบฝั่ง · pending = รออนุมัติ · matched = ตรงกับระบบ · superseded = มียอดใหม่กว่าแล้ว
  status          text not null default 'open'
                  check (status in ('open', 'pending', 'matched', 'approved', 'rejected', 'superseded')),
  counted_qty     numeric(14,4),
  system_qty      numeric(14,4),
  last_counted_at timestamptz,
  decided_by      uuid,
  decided_at      timestamptz,
  decision_note   text check (decision_note is null or char_length(decision_note) <= 200),
  movement_id     uuid references public.ingredient_movements(id) on delete restrict,
  created_at      timestamptz not null default now(),
  unique (ingredient_id, frequency, period_start)
);
create index if not exists ingredient_counts_store_idx on public.ingredient_counts (store_id, status, period_start desc);

create table if not exists public.ingredient_count_entries (
  count_id   uuid not null references public.ingredient_counts(id) on delete cascade,
  side       text not null check (side in ('bar', 'kitchen', 'all')),
  qty        numeric(14,4) not null check (qty >= 0),
  note       text check (note is null or char_length(note) <= 200),
  request_id uuid not null,
  counted_by uuid not null,
  counted_at timestamptz not null default now(),
  primary key (count_id, side)
);

alter table public.ingredient_counts enable row level security;
alter table public.ingredient_count_entries enable row level security;
revoke all on table public.ingredient_counts, public.ingredient_count_entries from anon, authenticated;
grant select on table public.ingredient_counts, public.ingredient_count_entries to authenticated;
grant all on table public.ingredient_counts, public.ingredient_count_entries to service_role;

drop policy if exists "ingredient_counts_manager_select" on public.ingredient_counts;
create policy "ingredient_counts_manager_select" on public.ingredient_counts for select
  using (auth_user_role_in_store(organization_id, store_id, 'manager'));
drop policy if exists "ingredient_count_entries_manager_select" on public.ingredient_count_entries;
create policy "ingredient_count_entries_manager_select" on public.ingredient_count_entries for select
  using (exists (
    select 1 from public.ingredient_counts c
     where c.id = count_id and auth_user_role_in_store(c.organization_id, c.store_id, 'manager')
  ));

-- ------------------------------------------------------------
-- ภายใน: ด่านสิทธิ์ · ฝั่งที่ต้องนับ · วันเริ่มรอบ
-- ------------------------------------------------------------
create or replace function public.ingredient_count_guard(p_store_id uuid, p_min_role text, p_need_enabled boolean)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_enabled boolean;
begin
  if auth.uid() is null then raise exception 'count_not_authenticated'; end if;
  select organization_id, inventory_enabled into v_org, v_enabled from stores where id = p_store_id;
  if v_org is null or not auth_user_role_in_store(v_org, p_store_id, p_min_role) then raise exception 'count_forbidden'; end if;
  if not organization_has_stock_management(v_org) then raise exception 'count_plan_locked'; end if;
  if p_need_enabled and not v_enabled then raise exception 'count_inventory_disabled'; end if;
  return v_org;
end;
$$;

-- ฝั่งมาจากสถานีครัวของเมนูที่ใช้วัตถุดิบนี้ · ไม่มีสูตรหรือร้านไม่ได้แยกฝั่ง = นับรวมครั้งเดียว ('all')
create or replace function public.ingredient_count_sides(p_ingredient_id uuid)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct ks.stock_side order by ks.stock_side), array['all'])
    from recipe_lines rl
    join products p on p.id = rl.product_id and p.is_active
    join kitchen_stations ks on ks.id = p.kitchen_station_id and ks.is_active and ks.stock_side is not null
   where rl.ingredient_id = p_ingredient_id;
$$;

create or replace function public.ingredient_count_period(p_frequency text, p_timezone text, p_at timestamptz default now())
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select date_trunc(case p_frequency when 'daily' then 'day' when 'weekly' then 'week' when 'monthly' then 'month' end,
                    p_at at time zone coalesce(nullif(p_timezone, ''), 'Asia/Bangkok'))::date;
$$;

-- หนึ่งแถวต่อวัตถุดิบที่เปิดใช้: ใช้ร่วมกันทั้งหน้านับและจุดแดง เพื่อให้ตัวเลขตรงกันเสมอ
-- level = ยอดล่าสุดที่รู้: ผลนับที่รออนุมัติ ถ้าไม่มีใช้ยอดคลัง (null = ยังไม่เคยนับ)
create or replace function public.ingredient_count_rows(p_store_id uuid)
returns table (
  ingredient_id uuid, name text, category text, purchase_unit text, usage_unit text, usage_per_purchase numeric,
  frequency text, min_qty numeric, on_hand numeric, sides text[], count_id uuid, status text,
  due_sides text[], level numeric, low text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with base as (
    select i.*, s.timezone, st.on_hand as stock_on_hand
      from ingredients i
      join stores s on s.id = i.store_id
      left join ingredient_stock st on st.ingredient_id = i.id
     where i.store_id = p_store_id and i.is_active
  ),
  side as (
    select rl.ingredient_id, array_agg(distinct ks.stock_side order by ks.stock_side) as sides
      from recipe_lines rl
      join products p on p.id = rl.product_id and p.is_active
      join kitchen_stations ks on ks.id = p.kitchen_station_id and ks.is_active and ks.stock_side is not null
     where rl.store_id = p_store_id
     group by rl.ingredient_id
  ),
  joined as (
    select b.*, coalesce(sd.sides, array['all']) as sides, c.id as count_id, c.status as count_status, pend.counted_qty as pending_qty
      from base b
      left join side sd on sd.ingredient_id = b.id
      left join ingredient_counts c
        on c.ingredient_id = b.id and c.frequency = b.count_frequency
       and c.period_start = ingredient_count_period(b.count_frequency, b.timezone)
      left join lateral (
        select x.counted_qty from ingredient_counts x
         where x.ingredient_id = b.id and x.status = 'pending'
         order by x.last_counted_at desc limit 1
      ) pend on true
  )
  select j.id, j.name, j.category, j.purchase_unit, j.usage_unit, j.usage_per_purchase,
         j.count_frequency, j.reorder_point, j.stock_on_hand, j.sides, j.count_id, j.count_status,
         case
           when j.count_frequency is null then array[]::text[]
           when j.count_id is null or j.count_status = 'rejected' then j.sides
           when j.count_status <> 'open' then array[]::text[]
           else array(select x from unnest(j.sides) x
                       where not exists (select 1 from ingredient_count_entries e where e.count_id = j.count_id and e.side = x))
         end,
         coalesce(j.pending_qty, j.stock_on_hand),
         case
           when coalesce(j.pending_qty, j.stock_on_hand) is null then null
           when coalesce(j.pending_qty, j.stock_on_hand) <= 0 then 'out'
           when j.reorder_point is not null and coalesce(j.pending_qty, j.stock_on_hand) <= j.reorder_point then 'low'
         end
    from joined j;
$$;

revoke all on function public.ingredient_count_guard(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.ingredient_count_sides(uuid) from public, anon, authenticated;
revoke all on function public.ingredient_count_period(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_count_rows(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- RPC: หน้านับ (พนักงานขึ้นไป) — ไม่คืนราคาหรือต้นทุน
-- คลังยังปิด: ผู้จัดการขึ้นไปเห็นรายการเพื่อจัดหมวดล่วงหน้า พนักงานเห็นรายการว่าง
-- ------------------------------------------------------------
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
        'frequency', r.frequency, 'minQty', r.min_qty, 'onHand', r.on_hand, 'sides', to_jsonb(r.sides),
        'status', r.status, 'dueSides', to_jsonb(r.due_sides), 'level', r.level, 'low', r.low,
        'entries', coalesce((
          select jsonb_agg(jsonb_build_object('side', e.side, 'qty', e.qty, 'note', e.note, 'countedBy', e.counted_by, 'countedAt', e.counted_at) order by e.side)
            from ingredient_count_entries e where e.count_id = r.count_id), '[]'::jsonb)
      ) order by r.category nulls last, r.name)
      from ingredient_count_rows(p_store_id) r), '[]'::jsonb) end,
    'pending', case when not v_enabled or not v_manager then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'countId', c.id, 'ingredientId', c.ingredient_id, 'name', i.name,
        'purchaseUnit', i.purchase_unit, 'usageUnit', i.usage_unit, 'usagePerPurchase', i.usage_per_purchase,
        'frequency', c.frequency, 'periodStart', c.period_start, 'countedQty', c.counted_qty, 'systemQty', c.system_qty,
        'isOwn', not v_owner and exists (select 1 from ingredient_count_entries e where e.count_id = c.id and e.counted_by = auth.uid()),
        'entries', (select jsonb_agg(jsonb_build_object('side', e.side, 'qty', e.qty, 'note', e.note, 'countedBy', e.counted_by, 'countedAt', e.counted_at) order by e.side)
                      from ingredient_count_entries e where e.count_id = c.id)
      ) order by c.last_counted_at, i.name)
      from ingredient_counts c join ingredients i on i.id = c.ingredient_id
     where c.store_id = p_store_id and c.status = 'pending'), '[]'::jsonb) end
  );
end;
$$;

-- RPC: ตัวเลขจุดแดง — รายวันที่ยังไม่นับ · ของใกล้หมด/หมด · ผลนับรออนุมัติ (เฉพาะผู้จัดการขึ้นไป)
create or replace function public.ingredient_count_badge(p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', false);
  v_result jsonb;
begin
  if not exists (select 1 from stores where id = p_store_id and inventory_enabled) then
    return jsonb_build_object('due', 0, 'low', 0, 'lowNames', '[]'::jsonb, 'pending', 0);
  end if;
  select jsonb_build_object(
           'due', count(*) filter (where r.frequency = 'daily' and cardinality(r.due_sides) > 0),
           'low', count(*) filter (where r.low is not null),
           'lowNames', coalesce(to_jsonb((array_agg(r.name order by (r.low = 'out') desc, r.name) filter (where r.low is not null))[1:3]), '[]'::jsonb),
           'pending', case when auth_user_role_in_store(v_org, p_store_id, 'manager')
             then (select count(*) from ingredient_counts c where c.store_id = p_store_id and c.status = 'pending') else 0 end)
    into v_result
    from ingredient_count_rows(p_store_id) r;
  return v_result;
end;
$$;

-- ------------------------------------------------------------
-- RPC: บันทึกยอดนับ 1 วัตถุดิบ 1 ฝั่ง — ไม่แตะยอดคลัง
-- ------------------------------------------------------------
create or replace function public.ingredient_count_save(
  p_store_id uuid,
  p_ingredient_id uuid,
  p_side text,
  p_qty numeric,
  p_note text,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'staff', true);
  v_ing ingredients%rowtype;
  v_tz text;
  v_sides text[];
  v_count ingredient_counts%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_total numeric;
  v_on_hand numeric;
  v_status text;
begin
  if p_request_id is null then raise exception 'count_invalid'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 9999999999 then raise exception 'count_invalid_qty'; end if;
  if char_length(coalesce(v_note, '')) > 200 then raise exception 'count_invalid'; end if;
  select * into v_ing from ingredients where id = p_ingredient_id and store_id = p_store_id and is_active;
  if not found then raise exception 'count_ingredient_not_found'; end if;
  if v_ing.count_frequency is null then raise exception 'count_not_scheduled'; end if;
  v_sides := ingredient_count_sides(v_ing.id);
  if p_side is null or not (p_side = any(v_sides)) then raise exception 'count_invalid_side'; end if;

  select timezone into v_tz from stores where id = p_store_id;
  insert into ingredient_counts (organization_id, store_id, ingredient_id, frequency, period_start)
  values (v_org, p_store_id, v_ing.id, v_ing.count_frequency, ingredient_count_period(v_ing.count_frequency, v_tz))
  on conflict (ingredient_id, frequency, period_start) do nothing;
  select * into v_count from ingredient_counts
   where ingredient_id = v_ing.id and frequency = v_ing.count_frequency
     and period_start = ingredient_count_period(v_ing.count_frequency, v_tz)
   for update;

  -- เน็ตหลุดแล้วแอปส่งซ้ำ: คำขอเดิมไม่เขียนทับสิ่งที่เกิดหลังจากนั้น
  if exists (select 1 from ingredient_count_entries where count_id = v_count.id and request_id = p_request_id) then
    return jsonb_build_object('status', v_count.status, 'repeated', true);
  end if;

  -- รอบที่จบแล้ว (อนุมัติ/ตรง/ตีกลับ) นับใหม่ = เริ่มทุกฝั่งใหม่ ไม่เอายอดเก่าของอีกฝั่งมาบวก
  delete from ingredient_count_entries e
   where e.count_id = v_count.id
     and (not (e.side = any(v_sides)) or (v_count.status not in ('open', 'pending') and e.side <> p_side));

  insert into ingredient_count_entries (count_id, side, qty, note, request_id, counted_by, counted_at)
  values (v_count.id, p_side, round(p_qty, 4), v_note, p_request_id, auth.uid(), clock_timestamp())
  on conflict (count_id, side) do update
    set qty = excluded.qty, note = excluded.note, request_id = excluded.request_id,
        counted_by = excluded.counted_by, counted_at = excluded.counted_at;

  if (select count(*) from ingredient_count_entries where count_id = v_count.id) < cardinality(v_sides) then
    v_status := 'open'; v_total := null; v_on_hand := null;
  else
    select sum(qty) into v_total from ingredient_count_entries where count_id = v_count.id;
    select on_hand into v_on_hand from ingredient_stock where ingredient_id = v_ing.id;
    v_status := case
      when v_on_hand is not null and v_total = v_on_hand
       and exists (select 1 from ingredient_movements where ingredient_id = v_ing.id) then 'matched'
      else 'pending' end;
    -- ยอดเก่าที่ค้างอนุมัติของวัตถุดิบเดียวกันหมดความหมายแล้ว
    update ingredient_counts set status = 'superseded'
     where ingredient_id = v_ing.id and id <> v_count.id and status = 'pending';
  end if;

  update ingredient_counts
     set status = v_status, counted_qty = v_total, system_qty = v_on_hand, last_counted_at = clock_timestamp(),
         decided_by = null, decided_at = null, decision_note = null, movement_id = null
   where id = v_count.id;
  return jsonb_build_object('status', v_status, 'repeated', false);
end;
$$;

-- ------------------------------------------------------------
-- RPC: อนุมัติ / ตีกลับ (ผู้จัดการขึ้นไป) — จุดเดียวที่ผลนับเปลี่ยนยอดคลัง
-- บันทึกเป็นส่วนต่างเทียบกับยอดระบบ ณ เวลาที่นับ จึงไม่ทับของที่รับเข้าหรือขายไปหลังนับ
-- ------------------------------------------------------------
create or replace function public.ingredient_count_decide(
  p_store_id uuid,
  p_count_id uuid,
  p_decision text,
  p_expected_qty numeric,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'manager', true);
  v_count ingredient_counts%rowtype;
  v_ing ingredients%rowtype;
  v_stock ingredient_stock%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_first boolean;
  v_cost numeric;
  v_delta numeric;
  v_movement uuid;
begin
  if p_decision is null or p_decision not in ('approve', 'reject') then raise exception 'count_invalid'; end if;
  if char_length(coalesce(v_note, '')) > 200 then raise exception 'count_invalid'; end if;
  select * into v_count from ingredient_counts where id = p_count_id and store_id = p_store_id for update;
  if not found then raise exception 'count_not_found'; end if;
  -- กดซ้ำด้วยคำตอบเดิม = ไม่ทำอะไรเพิ่ม
  if (v_count.status = 'approved' and p_decision = 'approve') or (v_count.status = 'rejected' and p_decision = 'reject') then
    return jsonb_build_object('status', v_count.status, 'repeated', true);
  end if;
  if v_count.status <> 'pending' then raise exception 'count_not_pending'; end if;
  if p_expected_qty is null or p_expected_qty <> v_count.counted_qty then raise exception 'count_changed'; end if;
  if not auth_user_role_in_store(v_org, p_store_id, 'owner')
     and exists (select 1 from ingredient_count_entries where count_id = v_count.id and counted_by = auth.uid()) then
    raise exception 'count_self_approval';
  end if;

  if p_decision = 'reject' then
    update ingredient_counts set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = v_note
     where id = v_count.id;
    return jsonb_build_object('status', 'rejected', 'repeated', false);
  end if;

  select * into v_ing from ingredients where id = v_count.ingredient_id;
  insert into ingredient_stock (ingredient_id, organization_id, store_id)
  values (v_ing.id, v_org, p_store_id) on conflict (ingredient_id) do nothing;
  select * into v_stock from ingredient_stock where ingredient_id = v_ing.id for update;

  -- มีการตั้งยอดใหม่หลังเวลาที่นับ (ปรับบนเว็บ หรืออนุมัติผลนับใหม่กว่า) ผลนับนี้เก่าเกินจะใช้
  if exists (select 1 from ingredient_movements m where m.ingredient_id = v_ing.id and m.created_at > v_count.last_counted_at
              and m.movement_type in ('opening', 'manual_adjust', 'count_adjust')) then
    update ingredient_counts set status = 'superseded', decided_by = auth.uid(), decided_at = now() where id = v_count.id;
    return jsonb_build_object('status', 'superseded', 'repeated', false);
  end if;

  v_first := not exists (select 1 from ingredient_movements where ingredient_id = v_ing.id);
  v_cost := case when v_first then round(v_ing.purchase_price / v_ing.usage_per_purchase, 6) else v_stock.avg_unit_cost end;
  select v_count.counted_qty - (v_stock.on_hand - coalesce(sum(m.qty_delta), 0)) into v_delta
    from ingredient_movements m where m.ingredient_id = v_ing.id and m.created_at > v_count.last_counted_at;

  insert into ingredient_movements (
    organization_id, store_id, ingredient_id, movement_type, qty_delta, before_qty, after_qty, unit_cost,
    reason, reference_type, reference_id, actor_id
  ) values (
    v_org, p_store_id, v_ing.id, case when v_first then 'opening' else 'count_adjust' end,
    v_delta, v_stock.on_hand, v_stock.on_hand + v_delta, v_cost,
    coalesce('ตรวจนับ: ' || v_note, 'ตรวจนับ'), 'ingredient_count', v_count.id, auth.uid()
  ) returning id into v_movement;
  update ingredient_stock set on_hand = v_stock.on_hand + v_delta, avg_unit_cost = v_cost, updated_at = now()
   where ingredient_id = v_ing.id;
  update ingredient_counts set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = v_note, movement_id = v_movement
   where id = v_count.id;
  return jsonb_build_object('status', 'approved', 'repeated', false);
end;
$$;

-- ------------------------------------------------------------
-- RPC: จัดหมวดและยอดขั้นต่ำ (ผู้จัดการขึ้นไป) — ทำก่อนเปิดคลังได้
-- p_items: [{"ingredientId": uuid, "frequency"?: text|null, "minQty"?: number|null}] ช่องที่ไม่ส่งมา = คงเดิม
-- ------------------------------------------------------------
create or replace function public.ingredient_count_configure(p_store_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_done integer := 0;
begin
  perform ingredient_count_guard(p_store_id, 'manager', false);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 500 then
    raise exception 'count_invalid';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'frequency', 'daily') not in ('daily', 'weekly', 'monthly')
       or coalesce((v_item->>'minQty')::numeric, 0) not between 0 and 9999999999 then
      raise exception 'count_invalid';
    end if;
    update ingredients
       set count_frequency = case when v_item ? 'frequency' then v_item->>'frequency' else count_frequency end,
           reorder_point = case when v_item ? 'minQty' then round((v_item->>'minQty')::numeric, 4) else reorder_point end
     where id = (v_item->>'ingredientId')::uuid and store_id = p_store_id;
    if not found then raise exception 'count_ingredient_not_found'; end if;
    v_done := v_done + 1;
  end loop;
  return v_done;
end;
$$;

revoke all on function public.ingredient_count_sheet(uuid) from public, anon;
revoke all on function public.ingredient_count_badge(uuid) from public, anon;
revoke all on function public.ingredient_count_save(uuid, uuid, text, numeric, text, uuid) from public, anon;
revoke all on function public.ingredient_count_decide(uuid, uuid, text, numeric, text) from public, anon;
revoke all on function public.ingredient_count_configure(uuid, jsonb) from public, anon;
grant execute on function public.ingredient_count_sheet(uuid) to authenticated, service_role;
grant execute on function public.ingredient_count_badge(uuid) to authenticated, service_role;
grant execute on function public.ingredient_count_save(uuid, uuid, text, numeric, text, uuid) to authenticated, service_role;
grant execute on function public.ingredient_count_decide(uuid, uuid, text, numeric, text) to authenticated, service_role;
grant execute on function public.ingredient_count_configure(uuid, jsonb) to authenticated, service_role;
