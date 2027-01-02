-- ============================================================
-- เตือนวัตถุดิบใกล้หมด รอบ 1: เตือนจากยอดที่นับ · สรุปตอนเช้า · ของที่สั่งแล้วรอ
--
--   * ต้องขึ้นหลัง 20270108120000_ingredient_counts (ใช้ ingredient_count_rows ตัดสิน "ใกล้หมด/หมด" ตัวเดียวกับป้ายในแอป)
--     และขึ้นก่อนโค้ดเว็บ
--   * ปิดไว้ทุกร้าน: ไม่มีแถวใน ingredient_alert_settings = ไม่ตรวจ ไม่ส่ง · เจ้าของ/แอดมินเปิดเองรายสาขา
--   * ไม่แตะยอดคลังเลย กด "สั่งแล้ว"/"รับแล้ว" ไม่เปลี่ยนยอด ยอดเพิ่มตอนอนุมัติบิลซื้อหรือนับใหม่เท่านั้น
--   * ฐานข้อมูลตัดสินว่าต้องเตือนอะไรและจองกันซ้ำในธุรกรรมเดียว (ingredient_notices) เว็บมีหน้าที่แต่งข้อความและส่ง
--   * pg_cron ทุก 1 นาที เช็กในฐานข้อมูลก่อน เรียกเว็บเฉพาะเมื่อมีงาน · ใช้กุญแจ Vault เดิม closing_summary_cron_key
--   * ถอยกลับ: ปิด ingredient_alert_settings.enabled หรือ cron.unschedule('ingredient-alerts')
-- ============================================================

-- 1) ตั้งค่าต่อวัตถุดิบ (ว่าง = ใช้ค่ากลาง) ---------------------------
alter table public.ingredients
  add column if not exists buy_source text check (buy_source is null or buy_source in ('supplier', 'nearby')),
  add column if not exists lead_days int check (lead_days is null or lead_days between 0 and 180),
  add column if not exists order_lot_qty numeric(14,4) check (order_lot_qty is null or order_lot_qty > 0),
  add column if not exists restock_target_qty numeric(14,4) check (restock_target_qty is null or restock_target_qty > 0),
  add column if not exists backup_nearby boolean not null default false,
  add column if not exists backup_lot_qty numeric(14,4) check (backup_lot_qty is null or backup_lot_qty > 0),
  add column if not exists backup_note text check (backup_note is null or char_length(backup_note) <= 100);

comment on column public.ingredients.buy_source is 'ทางหลักที่ได้ของ: supplier สั่งร้านส่ง/ออนไลน์ · nearby พนักงานออกไปซื้อ · null = ตามค่ากลางของสาขา';
comment on column public.ingredients.lead_days is 'วันรอของ (รวมวันทำและวันส่ง) · null = ใช้วันรอของผู้ขายประจำ ไม่มีผู้ขาย = 1';
comment on column public.ingredients.order_lot_qty is 'สั่งครั้งละกี่หน่วยใช้ เช่น 1000 ใบ · null = 1 หน่วยซื้อ';
comment on column public.ingredients.restock_target_qty is 'เติมให้ถึงกี่หน่วยใช้ · null = 2 เท่าของขั้นต่ำ';
comment on column public.ingredients.backup_nearby is 'ของหลักมาไม่ทัน ซื้อใกล้ร้านมาใช้แทนได้';

-- แก้ขั้นต่ำจากแอปหรือเว็บแล้วต้องตรวจเตือนใหม่
create or replace function public.touch_ingredient_reorder_point()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists ingredients_touch_reorder_point on public.ingredients;
create trigger ingredients_touch_reorder_point
  before update of reorder_point on public.ingredients
  for each row when (new.reorder_point is distinct from old.reorder_point)
  execute function public.touch_ingredient_reorder_point();

-- 2) ตาราง -----------------------------------------------------------
create table if not exists public.ingredient_alert_settings (
  store_id        uuid primary key references public.stores(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  enabled         boolean not null default false,
  summary_time    time default '08:00',
  default_source  text not null default 'supplier' check (default_source in ('supplier', 'nearby')),
  last_scan_at    timestamptz not null default '-infinity',
  updated_by      uuid,
  updated_at      timestamptz not null default now()
);
comment on column public.ingredient_alert_settings.summary_time is 'เวลาส่งสรุปเช้าตามเวลาสาขา · null = ไม่ส่งสรุป';

-- จำว่าเตือนอะไรไปแล้วต่อการเติมหนึ่งรอบ
create table if not exists public.ingredient_alert_state (
  ingredient_id uuid primary key references public.ingredients(id) on delete cascade,
  store_id      uuid not null references public.stores(id) on delete cascade,
  low_at        timestamptz,
  out_at        timestamptz
);
create index if not exists ingredient_alert_state_store_idx on public.ingredient_alert_state (store_id);

create table if not exists public.ingredient_orders (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  store_id          uuid not null references public.stores(id) on delete cascade,
  ingredient_id     uuid not null references public.ingredients(id) on delete cascade,
  source            text not null check (source in ('supplier', 'nearby')),
  supplier_id       uuid references public.suppliers(id) on delete set null,
  qty               numeric(14,4) not null check (qty > 0),
  ordered_on        date not null,
  expected_on       date not null,
  -- waiting = รอของ · received = ครบแล้ว · closed = ปิดยอดที่เหลือ (ร้านส่งไม่มีให้) · cancelled = ยกเลิกก่อนได้ของ
  status            text not null default 'waiting' check (status in ('waiting', 'received', 'closed', 'cancelled')),
  note              text check (note is null or char_length(note) <= 200),
  request_id        uuid not null,
  short_notified_at timestamptz,
  created_by        uuid not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (expected_on >= ordered_on),
  unique (store_id, request_id)
);
create index if not exists ingredient_orders_store_idx on public.ingredient_orders (store_id, updated_at desc);
create index if not exists ingredient_orders_waiting_idx on public.ingredient_orders (store_id, ingredient_id, expected_on) where status = 'waiting';

create table if not exists public.ingredient_order_receipts (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.ingredient_orders(id) on delete cascade,
  qty         numeric(14,4) not null check (qty > 0),
  request_id  uuid not null,
  received_by uuid not null,
  received_at timestamptz not null default now(),
  unique (order_id, request_id)
);

-- กล่องขาออก: ตัดสินและจองครั้งเดียว ส่งไม่สำเร็จลองใหม่ได้โดยไม่ตัดสินซ้ำ
create table if not exists public.ingredient_notices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  kind            text not null check (kind in ('alert', 'summary')),
  summary_date    date,
  payload         jsonb not null,
  -- skipped = สรุปของวันนั้นไม่มีอะไรต้องทำ (จองวันไว้ ไม่ส่ง)
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts        int not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),
  finished_at     timestamptz,
  check ((kind = 'summary') = (summary_date is not null)),
  unique (store_id, summary_date)
);
create index if not exists ingredient_notices_pending_idx on public.ingredient_notices (created_at) where status = 'pending';
create index if not exists ingredient_counts_store_time_idx on public.ingredient_counts (store_id, last_counted_at desc);

alter table public.ingredient_alert_settings enable row level security;
alter table public.ingredient_alert_state enable row level security;
alter table public.ingredient_orders enable row level security;
alter table public.ingredient_order_receipts enable row level security;
alter table public.ingredient_notices enable row level security;
-- อ่านและเขียนผ่าน RPC เท่านั้น
revoke all on table public.ingredient_alert_settings, public.ingredient_alert_state, public.ingredient_orders,
  public.ingredient_order_receipts, public.ingredient_notices from anon, authenticated;
grant all on table public.ingredient_alert_settings, public.ingredient_alert_state, public.ingredient_orders,
  public.ingredient_order_receipts, public.ingredient_notices to service_role;

-- 3) อัตราใช้ต่อวัน (หน่วยใช้) = ยอดขาย 30 วัน x สูตรปัจจุบัน / วันที่มีบิล
-- ขายไม่ถึง 3 วัน = ยังไม่รู้ · ของที่ไม่มีสูตรไม่มีแถว
create or replace function public.ingredient_daily_use(p_store_id uuid)
returns table (ingredient_id uuid, daily_use numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with bills as materialized (
    select o.id, (o.created_at at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date as day
      from orders o join stores s on s.id = o.store_id
     where o.store_id = p_store_id and o.created_at >= now() - interval '30 days'
       and o.status not in ('voided', 'cancelled', 'refunded')
  ),
  sold as materialized (
    select oi.product_id, oi.variant_id, oi.modifiers, sum(oi.quantity * coalesce(oi.unit_quantity, 1)) as units
      from bills b
      join order_items oi on oi.order_id = b.id and oi.voided is not true
      join products p on p.id = oi.product_id and p.sourcing_mode = 'made'
     where not exists (select 1 from prepaid_pass_plans pl where pl.sale_product_id = oi.product_id)
     group by oi.product_id, oi.variant_id, oi.modifiers
  ),
  days as (select count(distinct day) as n from bills)
  select rl.ingredient_id, round(sum(rl.quantity / (i.yield_pct / 100) * s.units) / d.n, 4)
    from sold s
    cross join days d
    cross join lateral ingredient_usage_options(s.product_id, s.modifiers) o
    cross join lateral costing_recipe_lines(s.product_id, s.variant_id, o.option_ids) rl
    join ingredients i on i.id = rl.ingredient_id and i.is_active
   where d.n >= 3
   group by rl.ingredient_id, d.n;
$$;

create or replace function public.ingredient_lot_ceil(p_qty numeric, p_lot numeric)
returns numeric language sql immutable set search_path = public, pg_temp as $$
  select greatest(ceil(p_qty / p_lot), 1) * p_lot;
$$;

-- 4) หนึ่งแถวต่อวัตถุดิบ: เหลือเท่าไร กำลังมาเท่าไร ต้องทำอะไร ---------
-- ใช้ร่วมกันทั้งหน้าเว็บ สรุปเช้า และการเตือน เพื่อให้ตรงกันเสมอ
--   action: count = ยอดเก่าเกินรอบนับ ไม่เดาจำนวน · buy = ต้องสั่งหรือซื้อ (หักของที่กำลังมาแล้ว)
--   short_*: ของจะหมดก่อนรายการที่รอจะมาถึง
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
                 and m.reference_type is distinct from 'ingredient_count')) as set_at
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
                 - f.use_day * greatest(extract(epoch from now() - coalesce(f.set_at, now()))::numeric / 86400, 0)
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
             when f.low is not null and greatest(f.level, 0) + f.waiting + f.arrived <= coalesce(f.reorder_point, 0) then 'buy'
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

-- ข้อมูลหนึ่งรายการที่เว็บใช้แต่งข้อความ: ไม่มีราคาหรือต้นทุน
create or replace function public.ingredient_restock_items(p_store_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredientId', r.ingredient_id, 'name', r.name,
    'purchaseUnit', r.purchase_unit, 'usageUnit', r.usage_unit, 'usagePerPurchase', r.usage_per_purchase,
    'source', r.source, 'supplierId', r.supplier_id, 'supplierName', r.supplier_name, 'leadDays', r.lead_days, 'safetyDays', r.safety_days,
    'minQty', r.min_qty, 'targetQty', r.target_qty, 'lotQty', r.lot_qty,
    'backupNearby', r.backup_nearby, 'backupLotQty', r.backup_lot_qty, 'backupNote', r.backup_note,
    'level', r.level, 'low', r.low, 'countedAt', r.counted_at, 'dailyUse', r.daily_use, 'suggestedMin', r.suggested_min,
    'incomingQty', r.incoming_qty, 'action', r.action, 'buyQty', r.buy_qty,
    'short', case when r.short_order_id is not null then jsonb_build_object(
      'orderId', r.short_order_id, 'expectedOn', r.short_expected_on, 'days', r.short_days, 'qty', r.short_qty) end
  ) order by (r.low = 'out') desc nulls last, (r.low = 'low') desc nulls last, r.name), '[]'::jsonb)
  from ingredient_restock_rows(p_store_id) r;
$$;

create or replace function public.ingredient_restock_orders(p_store_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'orderId', o.id, 'ingredientId', o.ingredient_id, 'name', i.name,
    'purchaseUnit', i.purchase_unit, 'usageUnit', i.usage_unit, 'usagePerPurchase', i.usage_per_purchase,
    'source', o.source, 'supplierName', sp.name, 'qty', o.qty, 'receivedQty', got.qty,
    'orderedOn', o.ordered_on, 'expectedOn', o.expected_on, 'note', o.note,
    'overdueDays', greatest((now() at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date - o.expected_on, 0)
  ) order by o.expected_on, i.name), '[]'::jsonb)
  from ingredient_orders o
  join stores s on s.id = o.store_id
  join ingredients i on i.id = o.ingredient_id
  left join suppliers sp on sp.id = o.supplier_id
  cross join lateral (select coalesce(sum(x.qty), 0) as qty from ingredient_order_receipts x where x.order_id = o.id) got
  where o.store_id = p_store_id and o.status = 'waiting';
$$;

revoke all on function public.touch_ingredient_reorder_point() from public, anon, authenticated;
revoke all on function public.ingredient_daily_use(uuid) from public, anon, authenticated;
revoke all on function public.ingredient_lot_ceil(numeric, numeric) from public, anon, authenticated;
revoke all on function public.ingredient_restock_rows(uuid) from public, anon, authenticated;
revoke all on function public.ingredient_restock_items(uuid) from public, anon, authenticated;
revoke all on function public.ingredient_restock_orders(uuid) from public, anon, authenticated;

-- 5) RPC ของหน้าเว็บ (ผู้จัดการขึ้นไป · สวิตช์และเวลาส่ง = เจ้าของ/แอดมิน) ----
create or replace function public.ingredient_restock_sheet(p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'manager', false);
  v_set ingredient_alert_settings%rowtype;
begin
  select * into v_set from ingredient_alert_settings where store_id = p_store_id;
  return jsonb_build_object(
    'inventoryEnabled', (select inventory_enabled from stores where id = p_store_id),
    'canConfigure', auth_user_role_in_store(v_org, p_store_id, 'admin'),
    'settings', jsonb_build_object(
      'enabled', coalesce(v_set.enabled, false),
      'summaryTime', case when v_set.store_id is null then '08:00' else to_char(v_set.summary_time, 'HH24:MI') end,
      'defaultSource', coalesce(v_set.default_source, 'supplier')),
    'items', ingredient_restock_items(p_store_id),
    'orders', ingredient_restock_orders(p_store_id));
end;
$$;

create or replace function public.ingredient_alert_configure(p_store_id uuid, p_enabled boolean, p_summary_time time, p_default_source text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'admin', coalesce(p_enabled, false));
begin
  if p_enabled is null or p_default_source is null or p_default_source not in ('supplier', 'nearby') then raise exception 'restock_invalid'; end if;
  insert into ingredient_alert_settings (store_id, organization_id, enabled, summary_time, default_source, updated_by)
  values (p_store_id, v_org, p_enabled, p_summary_time, p_default_source, auth.uid())
  on conflict (store_id) do update
    set enabled = excluded.enabled, summary_time = excluded.summary_time, default_source = excluded.default_source,
        updated_by = excluded.updated_by, updated_at = now();
end;
$$;

-- p_expected_on ว่าง = วันนี้ + วันรอของวัตถุดิบนั้น
create or replace function public.ingredient_order_create(
  p_store_id uuid, p_ingredient_id uuid, p_qty numeric, p_expected_on date, p_source text, p_note text, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := ingredient_count_guard(p_store_id, 'manager', true);
  v_today date;
  v_source text;
  v_supplier uuid;
  v_lead int;
  v_id uuid;
  v_expected date;
begin
  if p_request_id is null or (p_source is not null and p_source not in ('supplier', 'nearby')) or char_length(coalesce(p_note, '')) > 200 then
    raise exception 'restock_invalid';
  end if;
  if p_qty is null or p_qty <= 0 or p_qty > 9999999999 then raise exception 'restock_invalid_qty'; end if;
  select (now() at time zone coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'))::date,
         coalesce(p_source, i.buy_source, a.default_source, 'supplier'), sp.id, coalesce(i.lead_days, sp.lead_days, 1)
    into v_today, v_source, v_supplier, v_lead
    from ingredients i
    join stores s on s.id = i.store_id
    left join ingredient_alert_settings a on a.store_id = i.store_id
    left join suppliers sp on sp.id = i.default_supplier_id and sp.is_active
   where i.id = p_ingredient_id and i.store_id = p_store_id and i.is_active;
  if not found then raise exception 'count_ingredient_not_found'; end if;
  v_expected := coalesce(p_expected_on, v_today + case when v_source = 'nearby' then 0 else v_lead end);
  if v_expected < v_today or v_expected > v_today + 365 then raise exception 'restock_invalid_date'; end if;

  insert into ingredient_orders (organization_id, store_id, ingredient_id, source, supplier_id, qty, ordered_on, expected_on, note, request_id, created_by)
  values (v_org, p_store_id, p_ingredient_id, v_source, case when v_source = 'supplier' then v_supplier end, round(p_qty, 4),
          v_today, v_expected, nullif(btrim(coalesce(p_note, '')), ''), p_request_id, auth.uid())
  on conflict (store_id, request_id) do nothing
  returning id into v_id;
  if v_id is null then
    select id, expected_on into v_id, v_expected from ingredient_orders where store_id = p_store_id and request_id = p_request_id;
    return jsonb_build_object('orderId', v_id, 'expectedOn', v_expected, 'repeated', true);
  end if;
  return jsonb_build_object('orderId', v_id, 'expectedOn', v_expected, 'repeated', false);
end;
$$;

-- รับตามจำนวนจริง ครบหรือเกิน = จบ · ไม่ครบ = ที่เหลือยังรออยู่ · ไม่แตะยอดคลัง
create or replace function public.ingredient_order_receive(p_store_id uuid, p_order_id uuid, p_qty numeric, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order ingredient_orders%rowtype;
  v_total numeric;
begin
  perform ingredient_count_guard(p_store_id, 'manager', true);
  if p_request_id is null then raise exception 'restock_invalid'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 9999999999 then raise exception 'restock_invalid_qty'; end if;
  select * into v_order from ingredient_orders where id = p_order_id and store_id = p_store_id for update;
  if not found then raise exception 'restock_order_not_found'; end if;
  if exists (select 1 from ingredient_order_receipts where order_id = v_order.id and request_id = p_request_id) then
    return jsonb_build_object('status', v_order.status, 'repeated', true);
  end if;
  if v_order.status <> 'waiting' then raise exception 'restock_order_done'; end if;
  insert into ingredient_order_receipts (order_id, qty, request_id, received_by) values (v_order.id, round(p_qty, 4), p_request_id, auth.uid());
  select sum(qty) into v_total from ingredient_order_receipts where order_id = v_order.id;
  update ingredient_orders set status = case when v_total >= qty then 'received' else 'waiting' end, updated_at = now()
   where id = v_order.id returning status into v_order.status;
  return jsonb_build_object('status', v_order.status, 'repeated', false);
end;
$$;

-- reschedule เลื่อนวัน · stop หยุดรอ: ยังไม่ได้ของเลย = ยกเลิก ได้บางส่วนแล้ว = ปิดยอดที่เหลือ
create or replace function public.ingredient_order_change(p_store_id uuid, p_order_id uuid, p_action text, p_expected_on date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order ingredient_orders%rowtype;
  v_today date;
begin
  perform ingredient_count_guard(p_store_id, 'manager', false);
  select * into v_order from ingredient_orders where id = p_order_id and store_id = p_store_id for update;
  if not found then raise exception 'restock_order_not_found'; end if;
  if v_order.status <> 'waiting' then raise exception 'restock_order_done'; end if;
  if p_action = 'reschedule' then
    select (now() at time zone coalesce(nullif(timezone, ''), 'Asia/Bangkok'))::date into v_today from stores where id = p_store_id;
    if p_expected_on is null or p_expected_on < v_today or p_expected_on > v_today + 365 then raise exception 'restock_invalid_date'; end if;
    update ingredient_orders set expected_on = p_expected_on, short_notified_at = null, updated_at = now() where id = v_order.id;
  elsif p_action = 'stop' then
    update ingredient_orders set updated_at = now(),
           status = case when exists (select 1 from ingredient_order_receipts where order_id = v_order.id) then 'closed' else 'cancelled' end
     where id = v_order.id returning status into v_order.status;
  else
    raise exception 'restock_invalid';
  end if;
  return jsonb_build_object('status', v_order.status);
end;
$$;

revoke all on function public.ingredient_restock_sheet(uuid) from public, anon;
revoke all on function public.ingredient_alert_configure(uuid, boolean, time, text) from public, anon;
revoke all on function public.ingredient_order_create(uuid, uuid, numeric, date, text, text, uuid) from public, anon;
revoke all on function public.ingredient_order_receive(uuid, uuid, numeric, uuid) from public, anon;
revoke all on function public.ingredient_order_change(uuid, uuid, text, date) from public, anon;
grant execute on function public.ingredient_restock_sheet(uuid) to authenticated, service_role;
grant execute on function public.ingredient_alert_configure(uuid, boolean, time, text) to authenticated, service_role;
grant execute on function public.ingredient_order_create(uuid, uuid, numeric, date, text, text, uuid) to authenticated, service_role;
grant execute on function public.ingredient_order_receive(uuid, uuid, numeric, uuid) to authenticated, service_role;
grant execute on function public.ingredient_order_change(uuid, uuid, text, date) to authenticated, service_role;

-- 6) ตัดสินและจองการเตือน (service_role เท่านั้น) -------------------------
-- ร้านที่มีงาน: summary = ถึงเวลาสรุป (ย้อนได้ 3 ชม. กันส่งสรุปเช้าตอนเย็น) · scan = ยอดหรือรายการสั่งเปลี่ยน
-- รอให้นิ่ง 1 นาที เพื่อรวมของที่นับติด ๆ กันเป็นข้อความเดียว แต่ไม่รอเกิน 5 นาที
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
   where c.last_at <= p_now - interval '1 minute' or c.first_at <= p_now - interval '5 minutes';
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
  create temp table restock_scan on commit drop as select * from ingredient_restock_rows(p_store_id);

  -- เริ่มรอบใหม่: ยอดสูงกว่าขั้นต่ำแล้ว · เคยหมดแล้วรับของเข้ามา เตือนหมดได้อีกครั้ง
  delete from ingredient_alert_state st using restock_scan r
   where st.ingredient_id = r.ingredient_id and r.low is null and r.level is not null;
  update ingredient_alert_state st set out_at = null from restock_scan r
   where st.ingredient_id = r.ingredient_id and r.low = 'low' and st.out_at is not null
     and exists (select 1 from ingredient_movements m where m.ingredient_id = r.ingredient_id and m.movement_type = 'receive' and m.created_at > st.out_at);

  -- ของที่สั่งแล้วและพอ ไม่เตือนใกล้หมด แต่ถ้าหมดยังเตือน
  select array_agg(r.ingredient_id) into v_new
    from restock_scan r left join ingredient_alert_state st on st.ingredient_id = r.ingredient_id
   where (r.low = 'out' and st.out_at is null)
      or (r.low = 'low' and st.low_at is null and greatest(r.level, 0) + r.incoming_qty <= r.min_qty);
  select array_agg(r.short_order_id) into v_short
    from restock_scan r join ingredient_orders o on o.id = r.short_order_id and o.short_notified_at is null;

  insert into ingredient_alert_state (ingredient_id, store_id, low_at, out_at)
  select r.ingredient_id, p_store_id, p_now, case when r.low = 'out' then p_now end from restock_scan r where r.ingredient_id = any(v_new)
  on conflict (ingredient_id) do update set low_at = coalesce(ingredient_alert_state.low_at, excluded.low_at), out_at = coalesce(excluded.out_at, ingredient_alert_state.out_at);
  update ingredient_orders set short_notified_at = p_now where id = any(v_short);
  -- เผื่อธุรกรรมที่เริ่มก่อนแต่จบหลังการตรวจนี้
  update ingredient_alert_settings set last_scan_at = p_now - interval '30 seconds' where store_id = p_store_id;

  if v_new is null and v_short is null then return false; end if;
  insert into ingredient_notices (organization_id, store_id, kind, created_at, payload)
  select v_set.organization_id, p_store_id, 'alert', p_now, jsonb_build_object('items', jsonb_agg(x.item order by x.ord))
    from (
      select e.ord, e.item || jsonb_build_object(
               'isNew', (e.item->>'ingredientId')::uuid = any(coalesce(v_new, '{}')),
               'short', case when (e.item->'short'->>'orderId')::uuid = any(coalesce(v_short, '{}')) then e.item->'short' end) as item
        from jsonb_array_elements(ingredient_restock_items(p_store_id)) with ordinality e(item, ord)
       where (e.item->>'ingredientId')::uuid = any(coalesce(v_new, '{}')) or (e.item->'short'->>'orderId')::uuid = any(coalesce(v_short, '{}'))
    ) x;
  return true;
end;
$$;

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
  v_needed boolean;
  v_id uuid;
begin
  select organization_id into v_org from ingredient_alert_settings where store_id = p_store_id and enabled for update skip locked;
  if not found then return false; end if;
  select coalesce(jsonb_agg(e.item order by e.ord), '[]'::jsonb) into v_items
    from jsonb_array_elements(ingredient_restock_items(p_store_id)) with ordinality e(item, ord)
   where e.item->>'action' is not null or e.item->'short' <> 'null'::jsonb;
  v_orders := ingredient_restock_orders(p_store_id);
  v_needed := jsonb_array_length(v_items) > 0 or jsonb_path_exists(v_orders, '$[*] ? (@.overdueDays > 0)');
  insert into ingredient_notices (organization_id, store_id, kind, summary_date, created_at, payload, status, finished_at)
  values (v_org, p_store_id, 'summary', p_date, p_now, jsonb_build_object('items', v_items, 'orders', v_orders),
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

-- เว็บเรียกครั้งเดียวได้งานที่ต้องส่ง: ร้านหนึ่งพังไม่ลากร้านอื่น · ส่งซ้ำได้ไม่เกิน 5 ครั้ง ภายใน 6 ชม.
create or replace function public.ingredient_notice_take(p_now timestamptz default now(), p_limit int default 20)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_due record;
  v_errors jsonb := '[]'::jsonb;
  v_notices jsonb;
begin
  for v_due in select * from ingredient_alert_due(p_now) order by job desc loop
    begin
      if v_due.job = 'summary' then perform ingredient_summary_make(v_due.store_id, v_due.summary_date, p_now);
      else perform ingredient_alert_scan(v_due.store_id, p_now); end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('storeId', v_due.store_id, 'job', v_due.job, 'error', sqlerrm);
    end;
  end loop;
  update ingredient_notices set status = 'failed', finished_at = p_now
   where status = 'pending' and coalesce(locked_until, p_now) <= p_now and (attempts >= 5 or created_at < p_now - interval '6 hours');
  with picked as (
    select id from ingredient_notices
     where status = 'pending' and coalesce(locked_until, p_now) <= p_now
     order by created_at limit p_limit for update skip locked
  ), taken as (
    update ingredient_notices n set attempts = n.attempts + 1, locked_until = p_now + interval '2 minutes'
      from picked where n.id = picked.id
    returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'storeId', t.store_id, 'kind', t.kind,
           'summaryDate', t.summary_date, 'attempt', t.attempts, 'payload', t.payload) order by t.created_at), '[]'::jsonb)
    into v_notices from taken t;
  return jsonb_build_object('notices', v_notices, 'errors', v_errors);
end;
$$;

create or replace function public.ingredient_notice_finish(p_id uuid, p_ok boolean)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update ingredient_notices
     set status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
         finished_at = case when p_ok or attempts >= 5 then now() end
   where id = p_id and status = 'pending';
$$;

create or replace function public.ingredient_notice_waiting(p_now timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from ingredient_alert_due(p_now))
      or exists (select 1 from ingredient_notices where status = 'pending' and coalesce(locked_until, p_now) <= p_now);
$$;

revoke all on function public.ingredient_alert_due(timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_alert_scan(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_summary_make(uuid, date, timestamptz) from public, anon, authenticated;
revoke all on function public.ingredient_notice_take(timestamptz, int) from public, anon, authenticated;
revoke all on function public.ingredient_notice_finish(uuid, boolean) from public, anon, authenticated;
revoke all on function public.ingredient_notice_waiting(timestamptz) from public, anon, authenticated;
grant execute on function public.ingredient_notice_take(timestamptz, int) to service_role;
grant execute on function public.ingredient_notice_finish(uuid, boolean) to service_role;

-- 7) ชนิดแจ้งเตือนใหม่ ingredient_stock (ใส่ชนิดเดิมครบทุกตัว) -----------------
alter table public.notification_settings drop constraint if exists notification_settings_notification_type_check;
alter table public.notification_settings add constraint notification_settings_notification_type_check check (
  notification_type in (
    'payment', 'new_table', 'new_pos_order', 'new_qr_order', 'new_buffet_order',
    'new_delivery_order', 'kitchen_order', 'buffet_expiring', 'stock_alert',
    'order_cancelled', 'approval', 'service_request', 'attendance_clock_in',
    'attendance_clock_out', 'test', 'activation_nudge', 'subscription_expiring',
    'daily_summary', 'ops_checklist', 'new_online_order', 'salary_advance_request',
    'pass_purchase', 'ad_order', 'cod_collected', 'ingredient_stock'
  )
);
alter table public.notification_templates drop constraint if exists notification_templates_notification_type_check;
alter table public.notification_templates add constraint notification_templates_notification_type_check check (
  notification_type in (
    'payment', 'new_table', 'new_pos_order', 'new_qr_order', 'new_buffet_order',
    'new_delivery_order', 'kitchen_order', 'buffet_expiring', 'stock_alert',
    'order_cancelled', 'approval', 'service_request', 'attendance_clock_in',
    'attendance_clock_out', 'test', 'activation_nudge', 'subscription_expiring',
    'daily_summary', 'ops_checklist', 'new_online_order', 'salary_advance_request',
    'pass_purchase', 'ad_order', 'cod_collected', 'ingredient_stock'
  )
);

-- 8) pg_cron ทุก 1 นาที — ไม่มีงาน = ไม่มี request ไป Vercel ----------------
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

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
