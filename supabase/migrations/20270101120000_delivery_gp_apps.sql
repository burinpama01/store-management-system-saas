-- ปุ่มหักค่า GP แอปเดลิเวอรี (Grab / LINE MAN / Foodman ฯลฯ) ที่ร้านตั้งเอง
--   delivery_apps      = รายชื่อแอป + GP% ของแต่ละสาขา (ทศนิยม 2 ตำแหน่ง) เลิกใช้ = is_active=false ไม่ลบแถว
--   order_delivery_gp  = บิลไหนขายผ่านแอปไหน หัก GP เท่าไร (คัดลอกชื่อ/% ไว้ แก้ค่าทีหลังไม่กระทบบิลเก่า)
--   orders.total ยังเป็นยอดหลังหัก GP และ orders.discount คือค่า GP — รายงานเดิมจึงนับยอดหลังหักโดยไม่ต้องแก้
--   ต้องขึ้นก่อนโค้ด · ย้อนกลับ: ถอนโค้ดก่อน แล้ว drop trigger/function + สองตารางนี้

create table if not exists public.delivery_apps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  gp_percent numeric(5,2) not null check (gp_percent > 0 and gp_percent < 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists delivery_apps_store_name_active_uniq
  on public.delivery_apps (store_id, lower(name)) where is_active;

alter table public.delivery_apps enable row level security;

drop policy if exists "delivery_apps: store member can read" on public.delivery_apps;
create policy "delivery_apps: store member can read"
  on public.delivery_apps for select
  using (auth_user_role_in_store(organization_id, store_id, 'staff'));

drop policy if exists "delivery_apps: settings managers can insert" on public.delivery_apps;
create policy "delivery_apps: settings managers can insert"
  on public.delivery_apps for insert
  with check (
    exists (
      select 1 from public.stores
      where stores.id = delivery_apps.store_id
        and stores.organization_id = delivery_apps.organization_id
    )
    and auth_user_has_permission(organization_id, store_id, 'settings.manage_store')
  );

drop policy if exists "delivery_apps: settings managers can update" on public.delivery_apps;
create policy "delivery_apps: settings managers can update"
  on public.delivery_apps for update
  using (auth_user_has_permission(organization_id, store_id, 'settings.manage_store'))
  with check (
    exists (
      select 1 from public.stores
      where stores.id = delivery_apps.store_id
        and stores.organization_id = delivery_apps.organization_id
    )
    and auth_user_has_permission(organization_id, store_id, 'settings.manage_store')
  );

revoke all on public.delivery_apps from anon;
revoke delete, truncate on public.delivery_apps from authenticated;

drop trigger if exists set_updated_at on public.delivery_apps;
create trigger set_updated_at before update on public.delivery_apps
  for each row execute function set_updated_at();

create table if not exists public.order_delivery_gp (
  order_id uuid primary key references public.orders(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  delivery_app_id uuid not null references public.delivery_apps(id),
  app_name text not null,
  gp_percent numeric(5,2) not null check (gp_percent > 0 and gp_percent < 100),
  gross_amount numeric(12,2) not null check (gross_amount > 0),
  gp_amount numeric(12,2) not null check (gp_amount >= 0),
  net_amount numeric(12,2) not null check (net_amount > 0),
  created_at timestamptz not null default now(),
  check (net_amount = gross_amount - gp_amount)
);

create index if not exists order_delivery_gp_store_idx on public.order_delivery_gp (store_id);
create index if not exists order_delivery_gp_app_idx on public.order_delivery_gp (delivery_app_id);

alter table public.order_delivery_gp enable row level security;

drop policy if exists "order_delivery_gp: store member can read" on public.order_delivery_gp;
create policy "order_delivery_gp: store member can read"
  on public.order_delivery_gp for select
  using (auth_user_role_in_store(organization_id, store_id, 'staff'));

-- เขียนจากเซิร์ฟเวอร์ (service role) ตอนรับชำระเท่านั้น
revoke all on public.order_delivery_gp from anon;
revoke insert, update, delete, truncate on public.order_delivery_gp from authenticated;

-- ไรเดอร์จ่ายสดไม่ตรงเศษสตางค์ (บิล 45.60 ให้มา 46 หรือ 45): เงินจริงต้องเข้าลิ้นชักในทรานแซกชันเดียวกับการรับเงิน
--   เซิร์ฟเวอร์ส่งส่วนต่างมาใน reference = 'ROUND:0.40' ของการรับเงินครั้งนั้น (ไม่พักค่าไว้ก่อน — สองเครื่องกดพร้อมกันไม่สลับกัน)
--   close_pos_order_payment ยังตรวจและลงยอดขายเท่ายอดบิลเหมือนเดิม แล้ว trigger สองตัวนี้บวกส่วนต่างให้
--   แถวรับเงินกับสมุดเงินสด (ปิดรอบ/แก้ช่องทางชำระอ่านจากสองที่นี้ จึงได้ยอดจริงตรงกัน)
--   มีผลเฉพาะบิลที่มีแถวใน order_delivery_gp และต่างไม่ถึง 1 บาท
create or replace function public.apply_delivery_cash_rounding()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rounding numeric;
begin
  if not exists (select 1 from public.order_delivery_gp where order_id = new.order_id) then
    return new;
  end if;

  if tg_table_name = 'payments' then
    if new.reference !~ '^ROUND:-?0\.[0-9]{2}$' then
      return new;
    end if;
    v_rounding := substr(new.reference, 7)::numeric;
    new.received_amount := new.amount + v_rounding;
    new.change_amount := 0;
    new.reference := null;
  else
    select received_amount - change_amount - amount into v_rounding
    from public.payments
    where order_id = new.order_id and method = 'cash' and status = 'completed'
    limit 1;
    new.amount := new.amount + coalesce(v_rounding, 0);
    new.balance_after := new.balance_after + coalesce(v_rounding, 0);
  end if;
  return new;
end;
$$;

revoke all on function public.apply_delivery_cash_rounding() from public, anon, authenticated;

drop trigger if exists apply_delivery_cash_rounding on public.payments;
create trigger apply_delivery_cash_rounding before insert on public.payments
  for each row when (new.method = 'cash' and new.reference is not null)
  execute function public.apply_delivery_cash_rounding();

drop trigger if exists apply_delivery_cash_rounding on public.cash_ledger_entries;
create trigger apply_delivery_cash_rounding before insert on public.cash_ledger_entries
  for each row when (new.type = 'pos_sale' and new.order_id is not null)
  execute function public.apply_delivery_cash_rounding();

-- สรุปต่อแอปในช่วงเวลา: เฉพาะบิลที่จ่ายแล้ว · RLS ของผู้เรียกคุมสาขาที่เห็น (security invoker)
create or replace function public.report_delivery_gp(
  p_store_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  delivery_app_id uuid,
  app_name text,
  order_count bigint,
  gross_amount numeric,
  gp_amount numeric,
  net_amount numeric,
  cash_amount numeric,
  cash_rounding numeric,
  app_transfer_amount numeric
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select g.delivery_app_id, g.app_name, count(*),
         sum(g.gross_amount), sum(g.gp_amount), sum(g.net_amount),
         sum(coalesce(p.cash, 0)), sum(coalesce(p.rounding, 0)), sum(coalesce(p.other, 0))
  from public.order_delivery_gp g
  join public.orders o on o.id = g.order_id and o.store_id = g.store_id
  left join lateral (
    select sum(coalesce(pay.received_amount - pay.change_amount, pay.amount)) filter (where pay.method = 'cash') as cash,
           sum(coalesce(pay.received_amount - pay.change_amount, pay.amount) - pay.amount) filter (where pay.method = 'cash') as rounding,
           sum(pay.amount) filter (where pay.method = 'other' and pay.reference like 'DELIVERY:%') as other
    from public.payments pay
    where pay.order_id = g.order_id and pay.status = 'completed'
  ) p on true
  where g.store_id = p_store_id
    and o.status = 'paid'
    and o.paid_at >= p_from
    and o.paid_at < p_to
  group by g.delivery_app_id, g.app_name
  order by sum(g.net_amount) desc, g.app_name
$$;

revoke all on function public.report_delivery_gp(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.report_delivery_gp(uuid, timestamptz, timestamptz) to authenticated, service_role;
