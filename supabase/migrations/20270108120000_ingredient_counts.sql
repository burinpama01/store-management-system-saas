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
--   * ของรายอาทิตย์/รายเดือนที่ใกล้หมด หมด หรือเหลือใช้ไม่ถึง 3 วัน ขึ้นรอบรายวันเอง (เจ้าของสั่ง 2027-01-02)
--     หมวดที่คนตั้งเก็บไว้ตามเดิม รอบที่ต้องนับจริงคำนวณทับทุกครั้งที่อ่าน จึงกลับหมวดเดิมเองเมื่อของพอ
--     ปิดได้รายตัว (count_auto_daily)
--   * เปลี่ยนหมวดได้ตลอด: ประวัติเดิมอยู่ครบ รอบที่นับค้างอยู่จบในรอบเดิม และที่นับแล้วในช่วงเดียวกันไม่ต้องนับซ้ำ
--   * เพิ่มอย่างเดียว ไม่แตะข้อมูลเดิม และไม่เปิดคลังให้ร้านไหน · ต้องขึ้นก่อนโค้ดเว็บ
--   * ถอยกลับ: ปิด stores.inventory_enabled หน้านับหยุดทันที ประวัติที่นับไว้ยังอยู่
-- ============================================================

alter table public.ingredients add column if not exists count_frequency text;
alter table public.ingredients drop constraint if exists ingredients_count_frequency_check;
alter table public.ingredients add constraint ingredients_count_frequency_check
  check (count_frequency is null or count_frequency in ('daily', 'weekly', 'monthly'));
comment on column public.ingredients.count_frequency is
  'รอบตรวจนับ: daily / weekly (เริ่มวันจันทร์) / monthly · null = ยังไม่จัดหมวด ไม่ขึ้นให้นับ';
alter table public.ingredients add column if not exists count_auto_daily boolean not null default true;
comment on column public.ingredients.count_auto_daily is
  'ของรายอาทิตย์/รายเดือนที่ใกล้หมดหรือหมดเร็ว ขึ้นให้นับรายวันเอง · false = อยู่หมวดที่ตั้งไว้เสมอ';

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

-- อัตราใช้ต่อวัน (หน่วยใช้) เฉพาะของที่อาจขึ้นรายวันเอง: รายอาทิตย์/รายเดือน เปิดขึ้นเอง และรู้ยอดแล้ว
-- = ค่าที่มากกว่าระหว่าง (ก) ยอดขาย 7 วันหลังสุด x สูตร กับ (ข) ของที่หายไประหว่างผลนับสองครั้งหลัง รวมของที่รับเข้า
-- (ข) จับของเสียและของที่ไม่มีสูตร · นับห่างกันไม่ถึง 20 ชั่วโมงไม่ใช้ เพราะเฉลี่ยต่อวันแล้วเพี้ยน
create or replace function public.ingredient_count_use(p_store_id uuid, p_ingredient_id uuid default null)
returns table (ingredient_id uuid, daily_use numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with target as materialized (
    select i.id, i.yield_pct
      from ingredients i
     where i.store_id = p_store_id and i.is_active and i.count_auto_daily and i.count_frequency in ('weekly', 'monthly')
       and (p_ingredient_id is null or i.id = p_ingredient_id)
       and (exists (select 1 from ingredient_stock st where st.ingredient_id = i.id)
            or exists (select 1 from ingredient_counts c where c.ingredient_id = i.id and c.status = 'pending'))
  ),
  -- รวมรายการที่เหมือนกันก่อนแตกสูตร: ขายลาเต้เย็นหวานน้อย 80 แก้ว แตกสูตรครั้งเดียว
  sold as materialized (
    select oi.product_id, oi.variant_id, oi.modifiers, sum(oi.quantity * coalesce(oi.unit_quantity, 1)) as units
      from orders o
      join order_items oi on oi.order_id = o.id and oi.voided is not true
      join products p on p.id = oi.product_id and p.sourcing_mode = 'made'
     where o.store_id = p_store_id and o.created_at >= now() - interval '7 days'
       and o.status not in ('voided', 'cancelled', 'refunded')
       and not exists (select 1 from prepaid_pass_plans pl where pl.sale_product_id = oi.product_id)
       and oi.product_id in (select rl.product_id from recipe_lines rl join target t on t.id = rl.ingredient_id)
     group by oi.product_id, oi.variant_id, oi.modifiers
  ),
  by_sales as (
    select t.id, sum(rl.quantity / (t.yield_pct / 100) * s.units) / 7 as daily
      from sold s
      cross join lateral ingredient_usage_options(s.product_id, s.modifiers) o
      cross join lateral costing_recipe_lines(s.product_id, s.variant_id, o.option_ids) rl
      join target t on t.id = rl.ingredient_id
     group by t.id
  ),
  by_counts as (
    select t.id,
           (c0.counted_qty - c1.counted_qty + coalesce((
              select sum(m.qty_delta) from ingredient_movements m
               where m.ingredient_id = t.id and m.created_at > c0.last_counted_at and m.created_at <= c1.last_counted_at
                 and (m.movement_type in ('receive', 'receive_void') or (m.movement_type = 'manual_adjust' and m.qty_delta > 0))), 0))
           / (extract(epoch from c1.last_counted_at - c0.last_counted_at)::numeric / 86400) as daily
      from target t
      cross join lateral (
        select c.counted_qty, c.last_counted_at from ingredient_counts c
         where c.ingredient_id = t.id and c.status in ('pending', 'matched', 'approved')
         order by c.last_counted_at desc limit 1
      ) c1
      -- นับถี่: เทียบย้อนไปไกลสุดใน 7 วัน · นับห่าง: เทียบกับครั้งก่อนหน้า
      cross join lateral (
        select c.counted_qty, c.last_counted_at from ingredient_counts c
         where c.ingredient_id = t.id and c.status in ('pending', 'matched', 'approved')
           and c.last_counted_at <= c1.last_counted_at - interval '20 hours'
         order by (c.last_counted_at >= c1.last_counted_at - interval '7 days') desc,
                  case when c.last_counted_at >= c1.last_counted_at - interval '7 days' then c.last_counted_at end,
                  c.last_counted_at desc
         limit 1
      ) c0
  )
  select t.id, greatest(coalesce(s.daily, 0), coalesce(c.daily, 0))
    from target t
    left join by_sales s on s.id = t.id
    left join by_counts c on c.id = t.id;
$$;

-- หนึ่งแถวต่อวัตถุดิบที่เปิดใช้: ใช้ร่วมกันทั้งหน้านับ จุดแดง และตอนบันทึก เพื่อให้ตรงกันเสมอ
-- level = ยอดล่าสุดที่รู้: ผลนับที่รออนุมัติรวมของที่เข้าออกหลังนับ (สูตรเดียวกับตอนอนุมัติ) ถ้าไม่มีใช้ยอดคลัง (null = ยังไม่เคยนับ)
-- frequency = หมวดที่คนตั้ง · round = รอบที่ต้องนับจริง · moved = เหตุที่ round ต่างจาก frequency:
--   out หมด · low ถึงขั้นต่ำ · fast เหลือใช้ไม่ถึง 3 วัน (ยอดล่าสุด - อัตราใช้ x วันตั้งแต่นับ) · started นับค้างในรอบเดิม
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
             when coalesce(pend.counted_qty, st.on_hand) <= 0 then 'out'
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
           case when u.daily_use > 0 then b.level / u.daily_use - extract(epoch from now() - coalesce(
             b.pending_at,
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

revoke all on function public.ingredient_count_guard(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.ingredient_count_sides(uuid) from public, anon, authenticated;
revoke all on function public.ingredient_count_period(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_count_use(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ingredient_count_rows(uuid, uuid) from public, anon, authenticated;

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
        'frequency', r.frequency, 'autoDaily', r.auto_daily, 'round', r.round, 'moved', r.moved, 'daysLeft', r.days_left, 'minQty', r.min_qty, 'onHand', r.on_hand, 'sides', to_jsonb(r.sides),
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

-- RPC: ตัวเลขจุดแดง — รายวันที่ยังไม่นับ (รวมของที่ขึ้นรายวันเอง) · ของใกล้หมด/หมด · ผลนับรออนุมัติ (เฉพาะผู้จัดการขึ้นไป)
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
           'due', count(*) filter (where r.round = 'daily' and cardinality(r.due_sides) > 0),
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
  v_round text;
  v_total numeric;
  v_on_hand numeric;
  v_status text;
begin
  if p_request_id is null then raise exception 'count_invalid'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 9999999999 then raise exception 'count_invalid_qty'; end if;
  if char_length(coalesce(v_note, '')) > 200 then raise exception 'count_invalid'; end if;
  select * into v_ing from ingredients where id = p_ingredient_id and store_id = p_store_id and is_active
   for no key update; -- ทีละคนต่อวัตถุดิบ: รอบที่ต้องนับขึ้นกับผลนับล่าสุด
  if not found then raise exception 'count_ingredient_not_found'; end if;
  if v_ing.count_frequency is null then raise exception 'count_not_scheduled'; end if;
  v_sides := ingredient_count_sides(v_ing.id);
  if p_side is null or not (p_side = any(v_sides)) then raise exception 'count_invalid_side'; end if;

  -- เน็ตหลุดแล้วแอปส่งซ้ำ: คำขอเดิมไม่เขียนทับสิ่งที่เกิดหลังจากนั้น · ดูทุกรอบ เพราะครั้งแรกอาจทำให้ของย้ายรอบไปแล้ว
  select c.status into v_status from ingredient_count_entries e join ingredient_counts c on c.id = e.count_id
   where c.ingredient_id = v_ing.id and e.request_id = p_request_id limit 1;
  if found then return jsonb_build_object('status', v_status, 'repeated', true); end if;

  select timezone into v_tz from stores where id = p_store_id;
  select r.round into v_round from ingredient_count_rows(p_store_id, v_ing.id) r;
  insert into ingredient_counts (organization_id, store_id, ingredient_id, frequency, period_start)
  values (v_org, p_store_id, v_ing.id, v_round, ingredient_count_period(v_round, v_tz))
  on conflict (ingredient_id, frequency, period_start) do nothing;
  select * into v_count from ingredient_counts
   where ingredient_id = v_ing.id and frequency = v_round
     and period_start = ingredient_count_period(v_round, v_tz)
   for update;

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
-- RPC: จัดหมวด ยอดขั้นต่ำ และการขึ้นรายวันเอง (ผู้จัดการขึ้นไป) — ทำก่อนเปิดคลังได้
-- p_items: [{"ingredientId": uuid, "frequency"?: text|null, "minQty"?: number|null, "autoDaily"?: boolean}] ช่องที่ไม่ส่งมา = คงเดิม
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
       or coalesce((v_item->>'minQty')::numeric, 0) not between 0 and 9999999999
       or (v_item ? 'autoDaily' and jsonb_typeof(v_item->'autoDaily') <> 'boolean') then
      raise exception 'count_invalid';
    end if;
    update ingredients
       set count_frequency = case when v_item ? 'frequency' then v_item->>'frequency' else count_frequency end,
           reorder_point = case when v_item ? 'minQty' then round((v_item->>'minQty')::numeric, 4) else reorder_point end,
           count_auto_daily = case when v_item ? 'autoDaily' then (v_item->>'autoDaily')::boolean else count_auto_daily end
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
