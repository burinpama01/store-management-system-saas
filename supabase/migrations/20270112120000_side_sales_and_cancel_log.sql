-- รายงานรอบ 1: ยอดขาย/กำไรขั้นต้นแยกบาร์กับครัว + เริ่มเก็บการยกเลิกบิล ลบบิลพัก และคนที่ให้ส่วนลด
--   1) order_items.station_side      ฝั่ง (บาร์/ครัว) ของสถานีตอนขาย — เปลี่ยนฝั่งของสถานีทีหลัง บิลเก่าไม่ย้าย
--   2) report_order_line_net         ยอดสุทธิรายบรรทัดหลังหักส่วนลดท้ายบิล รวมกันเท่ายอดบิลทุกสตางค์
--   3) get_side_sales                รายงานแยกฝั่ง (ต้นทุน/กำไร: ผู้จัดการขึ้นไป ตรวจในฐานข้อมูล)
--   4) get_sales_insights            กำไรขั้นต้นคิดหลังส่วนลด + เลิกนับคูปองซ้ำ
--   5) pos_cancel_events             บิลที่ยกเลิกและบิลพักที่ลบ: ใคร เหตุผล เวลา ยอด (เพิ่มได้อย่างเดียว)
--   6) orders.discount_by_user_id    คนที่ให้ส่วนลด
--   7) stores.require_*_reason       บังคับเหตุผลตอนลบบิลพัก / ให้ส่วนลด — ปิดไว้เป็นค่าเริ่มต้น ร้านเปิดเอง
--   ต้องขึ้นก่อนโค้ด · เว็บรุ่นเดิมใช้กับฐานนี้ได้ (ระหว่างนั้นตั๋วที่ชำระแล้วจะถูกจดเป็น "ลบ" แบบไม่มีเหตุผล
--   จึงควรขึ้นเว็บต่อทันที) · ไม่แก้ข้อมูลเก่า
--   ย้อนกลับ: ดูท้ายไฟล์

-- ---------------------------------------------------------------- คอลัมน์ใหม่
alter table public.order_items add column if not exists station_side text;
alter table public.order_items drop constraint if exists order_items_station_side_check;
alter table public.order_items
  add constraint order_items_station_side_check check (station_side is null or station_side in ('bar', 'kitchen')) not valid;
comment on column public.order_items.station_side is 'ฝั่งของสถานีตอนขาย (bar/kitchen) ตั้งโดย trigger เท่านั้น · null = สถานียังไม่ตั้งฝั่ง หรือบิลก่อนมีคอลัมน์นี้';

alter table public.orders add column if not exists discount_by_user_id uuid references auth.users(id) on delete set null;
comment on column public.orders.discount_by_user_id is 'คนที่ให้ส่วนลดท้ายบิล (trigger ตั้งให้ แก้จากเครื่องลูกค้าไม่ได้)';

alter table public.stores
  add column if not exists require_ticket_delete_reason boolean not null default false,
  add column if not exists require_discount_reason boolean not null default false;
comment on column public.stores.require_ticket_delete_reason is 'บังคับเลือกเหตุผลก่อนลบบิลพักที่มีรายการ';
comment on column public.stores.require_discount_reason is 'บังคับเลือกเหตุผลเมื่อพนักงานให้ส่วนลดเอง (ไม่รวมคูปอง ของรางวัล และ GP)';

-- ---------------------------------------------------------------- 1) ฝั่งของสถานีตอนขาย
create or replace function public.set_order_item_station_side()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.station_side := null;
  if new.kitchen_station_id is not null then
    select s.stock_side into new.station_side from public.kitchen_stations s where s.id = new.kitchen_station_id;
  end if;
  return new;
end;
$$;
revoke all on function public.set_order_item_station_side() from public, anon, authenticated;

-- ชื่อเรียงหลัง set_order_item_kitchen_station_before_insert (trigger ทำตามลำดับตัวอักษร) จึงเห็นสถานีที่เติมแล้ว
drop trigger if exists set_order_item_station_side_before_insert on public.order_items;
create trigger set_order_item_station_side_before_insert
  before insert on public.order_items
  for each row execute function public.set_order_item_station_side();

-- ---------------------------------------------------------------- 2) ยอดสุทธิรายบรรทัด
-- คิดเป็นสตางค์จำนวนเต็ม แล้วแจกเศษให้บรรทัดที่เศษมากสุดก่อน (ผลรวม = orders.total เสมอ)
-- order_item_id null = ส่วนที่ไม่ใช่เมนู (ค่าส่งของออเดอร์ออนไลน์ หลังหักคูปองค่าส่ง)
-- security invoker: เรียกจากผู้ใช้ = เห็นเท่าที่ RLS ให้เห็น
create or replace function public.report_order_line_net(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns table (order_id uuid, order_item_id uuid, net numeric)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with bill as (
    select o.id, greatest(round(o.total * 100), 0)::bigint as total_st,
           round(coalesce(o.discount, 0) * 100)::bigint as discount_st,
           coalesce(o.note, '') like 'ออนไลน์ %' as is_online,
           coalesce(o.discount_note, '') like 'คูปองค่าส่ง%' as is_fee_coupon
      from orders o
     where o.store_id = p_store_id and o.status = 'paid' and o.paid_at >= p_from and o.paid_at < p_to
  ),
  line as (
    select oi.id, oi.order_id, greatest(round(oi.total_price * 100), 0)::bigint as price_st
      from order_items oi
      join bill on bill.id = oi.order_id
     where oi.voided is not true
  ),
  summed as (
    select bill.id, bill.total_st, bill.discount_st, bill.is_online, bill.is_fee_coupon,
           coalesce(sum(line.price_st), 0)::bigint as lines_st
      from bill left join line on line.order_id = bill.id
     group by 1, 2, 3, 4, 5
  ),
  split as (
    select id, lines_st, total_st,
           case when lines_st = 0 then total_st
                -- บิลออนไลน์: total = รายการ − คูปองอาหาร + ค่าส่ง − คูปองค่าส่ง
                else least(total_st, greatest(0, total_st - lines_st
                       + case when is_online and not is_fee_coupon then discount_st else 0 end)) end as extra_st
      from summed
  ),
  share as (
    select line.id, line.order_id, split.lines_st, split.total_st - split.extra_st as target_st,
           (split.total_st - split.extra_st)::numeric * line.price_st as weighted
      from line join split on split.id = line.order_id
     where split.lines_st > 0
  ),
  ranked as (
    select id, order_id, div(weighted, lines_st) as base_st,
           target_st - sum(div(weighted, lines_st)) over (partition by order_id) as left_st,
           row_number() over (partition by order_id order by mod(weighted, lines_st) desc, id) as rn
      from share
  )
  select r.order_id, r.id, (r.base_st + case when r.rn <= r.left_st then 1 else 0 end) / 100.0 from ranked r
  union all
  select s.id, null::uuid, s.extra_st / 100.0 from split s where s.extra_st > 0;
$$;
revoke all on function public.report_order_line_net(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.report_order_line_net(uuid, timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------- 3) รายงานแยกฝั่ง
-- กติกา: ฝั่งที่จดในบิล → ฝั่งของสถานีในบิล → สถานีปัจจุบันของเมนู (นับเป็น "ประมาณ") → ไม่ระบุ · ส่วนที่ไม่ใช่เมนูแยกเป็น extra
-- security definer: คนดูรายงานบางคนไม่มีสิทธิ์อ่านตารางสถานี จึงตรวจสิทธิ์เองที่นี่ และไม่ส่งต้นทุนให้คนที่ต่ำกว่าผู้จัดการ
-- แพ็กเกจ Premium ขึ้นไป (เจ้าของเลือก 3 ม.ค. 2027) · กติกาหมดอายุตรงกับ getPlanFeatures ฝั่งเว็บ · Business ยังไม่เปิดขาย
create or replace function public.organization_has_side_sales_report(p_organization_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.subscriptions s
    where s.organization_id = p_organization_id
      and s.status in ('active', 'trialing', 'past_due')
      and (
        (s.plan = 'premium' and s.current_period_end > now())
        or (s.plan = 'enterprise' and (
          (coalesce(s.enterprise_limited, false) = false and nullif(btrim(s.promo_trial_code), '') is null)
          or s.current_period_end > now()))
      )
  );
$$;
revoke all on function public.organization_has_side_sales_report(uuid) from public, anon, authenticated;
grant execute on function public.organization_has_side_sales_report(uuid) to service_role;

create or replace function public.get_side_sales(p_store_id uuid, p_date_from date, p_date_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_tz text;
  v_day_start interval;
  v_days integer;
  v_from timestamptz;
  v_to timestamptz;
  v_prev_from timestamptz;
  v_cost boolean;
  v_result jsonb;
begin
  if p_store_id is null or p_date_from is null or p_date_to is null then
    raise exception 'store และช่วงวันที่ต้องไม่ว่าง' using errcode = '22023';
  end if;
  if p_date_to < p_date_from then
    raise exception 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' using errcode = '22023';
  end if;
  v_days := (p_date_to - p_date_from) + 1;
  if v_days > 366 then
    raise exception 'ช่วงรายงานยาวได้ไม่เกิน 366 วัน' using errcode = '22023';
  end if;

  select s.organization_id, coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'), make_interval(hours => s.report_day_start_hour)
    into v_org, v_tz, v_day_start
    from stores s where s.id = p_store_id;
  if v_org is null or not auth_user_has_permission(v_org, p_store_id, 'reports.view') then
    raise exception 'ไม่มีสิทธิ์ดูรายงานของสาขานี้' using errcode = '42501';
  end if;
  if not organization_has_side_sales_report(v_org) then
    raise exception 'รายงานแยกบาร์กับครัวใช้ได้ตั้งแต่แพ็กเกจ Premium ขึ้นไป' using errcode = '42501';
  end if;
  v_cost := auth_user_role_in_store(v_org, p_store_id, 'manager');

  v_from := (p_date_from::timestamp + v_day_start) at time zone v_tz;
  v_to := ((p_date_to + 1)::timestamp + v_day_start) at time zone v_tz;
  v_prev_from := ((p_date_from - v_days)::timestamp + v_day_start) at time zone v_tz;

  with
  line as materialized (
    select o.paid_at >= v_from as is_current, n.order_id, n.order_item_id, n.net,
           oi.product_id, oi.product_name, coalesce(oi.quantity, 0) as qty,
           case when n.order_item_id is null then 'extra'
                else coalesce(oi.station_side, bs.stock_side,
                              case when oi.kitchen_station_id is null then ps.stock_side end, 'none') end as side,
           n.order_item_id is not null and oi.station_side is null and oi.kitchen_station_id is null
             and ps.stock_side is not null as is_estimate,
           case when v_cost and c.order_item_id is not null and (c.unit_cost is not null or coalesce(c.packaging_cost, 0) > 0)
                then (coalesce(c.unit_cost, 0) + coalesce(c.packaging_cost, 0)) * oi.quantity * coalesce(oi.unit_quantity, 1) end as line_cost
      from report_order_line_net(p_store_id, v_prev_from, v_to) n
      join orders o on o.id = n.order_id
      left join order_items oi on oi.id = n.order_item_id
      left join kitchen_stations bs on bs.id = oi.kitchen_station_id
      left join products p on p.id = oi.product_id
      left join kitchen_stations ps on ps.id = p.kitchen_station_id
      left join order_item_costs c on c.order_item_id = oi.id
  ),
  side_rows as (
    select side,
           coalesce(sum(qty) filter (where is_current), 0) as qty,
           coalesce(sum(net) filter (where is_current), 0) as revenue,
           count(distinct order_id) filter (where is_current) as orders,
           coalesce(sum(net) filter (where is_current and is_estimate), 0) as est_revenue,
           round(sum(line_cost) filter (where is_current), 2) as cost,
           coalesce(sum(net) filter (where is_current and line_cost is not null), 0) as costed_revenue,
           coalesce(sum(qty) filter (where not is_current), 0) as prev_qty,
           coalesce(sum(net) filter (where not is_current), 0) as prev_revenue,
           round(sum(line_cost) filter (where not is_current), 2) as prev_cost,
           coalesce(sum(net) filter (where not is_current and line_cost is not null), 0) as prev_costed_revenue
      from line group by side
  ),
  menu_rows as (
    select side, product_id, max(product_name) as name, sum(qty) as qty, sum(net) as revenue,
           round(sum(line_cost), 2) as cost, coalesce(sum(net) filter (where line_cost is not null), 0) as costed_revenue,
           row_number() over (partition by side order by sum(net) desc, sum(qty) desc, product_id) as rn
      from line where is_current and order_item_id is not null
     group by side, product_id
  ),
  shop as (
    select coalesce(sum(total) filter (where paid_at >= v_from), 0) as total,
           coalesce(sum(total) filter (where paid_at < v_from), 0) as prev_total
      from orders where store_id = p_store_id and status = 'paid' and paid_at >= v_prev_from and paid_at < v_to
  )
  select jsonb_build_object(
    'range', jsonb_build_object('from', p_date_from, 'to', p_date_to, 'days', v_days,
                                'prevFrom', p_date_from - v_days, 'prevTo', p_date_from - 1),
    'canSeeCost', v_cost,
    'total', (select total from shop),
    'prevTotal', (select prev_total from shop),
    'sides', coalesce((select jsonb_agg(
                jsonb_build_object('side', s.side, 'qty', s.qty, 'revenue', s.revenue, 'orders', s.orders,
                                   'estimatedRevenue', s.est_revenue, 'prevQty', s.prev_qty, 'prevRevenue', s.prev_revenue)
                || case when v_cost then jsonb_build_object('cost', s.cost, 'costedRevenue', s.costed_revenue,
                                                            'prevCost', s.prev_cost, 'prevCostedRevenue', s.prev_costed_revenue)
                        else '{}'::jsonb end order by s.side) from side_rows s), '[]'::jsonb),
    'menus', coalesce((select jsonb_agg(
                jsonb_build_object('side', m.side, 'productId', m.product_id,
                                   'name', coalesce((select p.name from products p where p.id = m.product_id), m.name),
                                   'qty', m.qty, 'revenue', m.revenue)
                || case when v_cost then jsonb_build_object('cost', m.cost, 'costedRevenue', m.costed_revenue) else '{}'::jsonb end
                order by m.side, m.rn) from menu_rows m where m.rn <= 10), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.get_side_sales(uuid, date, date) from public, anon;
grant execute on function public.get_side_sales(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- 4) รายงานเชิงลึก: กำไรหลังส่วนลด + คูปองไม่นับซ้ำ
create or replace function public.get_sales_insights(
  p_store_id uuid,
  p_date_from date,
  p_date_to date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_tz text;
  v_day_start interval;
  v_days integer;
  v_from timestamptz;
  v_to timestamptz;
  v_prev_from timestamptz;
  v_result jsonb;
begin
  if p_store_id is null or p_date_from is null or p_date_to is null then
    raise exception 'store และช่วงวันที่ต้องไม่ว่าง' using errcode = '22023';
  end if;
  if p_date_to < p_date_from then
    raise exception 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' using errcode = '22023';
  end if;
  v_days := (p_date_to - p_date_from) + 1;
  if v_days > 366 then
    raise exception 'ช่วงรายงานยาวได้ไม่เกิน 366 วัน' using errcode = '22023';
  end if;

  -- วันของร้านเริ่มตามเวลาที่ร้านเลือก (stores.report_day_start_hour) ตามเขตเวลาร้าน
  select coalesce(nullif(s.timezone, ''), 'Asia/Bangkok'), make_interval(hours => s.report_day_start_hour)
    into v_tz, v_day_start
    from stores s where s.id = p_store_id;
  v_tz := coalesce(v_tz, 'Asia/Bangkok');
  v_day_start := coalesce(v_day_start, interval '0');

  v_from := (p_date_from::timestamp + v_day_start) at time zone v_tz;
  v_to := ((p_date_to + 1)::timestamp + v_day_start) at time zone v_tz;
  v_prev_from := ((p_date_from - v_days)::timestamp + v_day_start) at time zone v_tz;

  with
  ord as (
    select o.id, o.total, o.subtotal, o.discount, o.customer_id,
           o.qr_order_source, o.order_number,
           (o.paid_at at time zone v_tz) as local_at,
           ((o.paid_at at time zone v_tz) - v_day_start)::date as biz_date,
           o.paid_at >= v_from as is_current
      from orders o
     where o.store_id = p_store_id
       and o.status = 'paid'
       and o.paid_at >= v_prev_from
       and o.paid_at < v_to
  ),
  cur as (select * from ord where is_current),
  prev as (select * from ord where not is_current),
  item as (
    select oi.id, oi.order_id, oi.product_id, oi.product_name, oi.quantity, oi.total_price,
           oi.quantity * coalesce(oi.unit_quantity, 1) as base_qty,
           coalesce(n.net, 0) as net_price,
           ord.is_current, ord.biz_date
      from order_items oi
      join ord on ord.id = oi.order_id
      left join report_order_line_net(p_store_id, v_prev_from, v_to) n on n.order_item_id = oi.id
     where oi.voided is not true
  ),
  item_cost as (
    select item.*,
           case when c.order_item_id is not null and (c.unit_cost is not null or coalesce(c.packaging_cost, 0) > 0)
                then (coalesce(c.unit_cost, 0) + coalesce(c.packaging_cost, 0)) * item.base_qty end as line_cost
      from item
      left join order_item_costs c on c.order_item_id = item.id
  ),
  prod as (
    select p.id, p.name, p.category_id, p.is_active, coalesce(cat.name, 'ไม่มีหมวด') as category_name
      from products p
      left join categories cat on cat.id = p.category_id
     where p.store_id = p_store_id
  ),
  summary_of as (
    select is_current,
           count(*)::int as orders,
           round(coalesce(sum(total), 0), 2) as revenue,
           -- discount รวมคูปองอยู่แล้ว (เดิมบวก coupon_discount_amount ซ้ำ)
           round(coalesce(sum(coalesce(discount, 0)), 0), 2) as discount,
           count(*) filter (where customer_id is not null)::int as member_orders
      from ord group by is_current
  ),
  items_of as (
    select is_current, coalesce(sum(quantity), 0)::numeric as items
      from item group by is_current
  ),
  product_rows as (
    select ic.product_id,
           coalesce(max(prod.name), max(ic.product_name)) as name,
           max(prod.category_id::text) as category_id,
           coalesce(max(prod.category_name), 'ไม่มีหมวด') as category_name,
           sum(ic.quantity) as qty,
           round(sum(ic.total_price), 2) as revenue,
           count(distinct ic.order_id)::int as orders,
           round(sum(ic.line_cost), 2) as cost,
           round(coalesce(sum(ic.total_price) filter (where ic.line_cost is not null), 0), 2) as costed_revenue,
           round(sum(ic.net_price), 2) as net_revenue,
           round(coalesce(sum(ic.net_price) filter (where ic.line_cost is not null), 0), 2) as costed_net_revenue
      from item_cost ic
      left join prod on prod.id = ic.product_id
     where ic.is_current
     group by ic.product_id
  ),
  prev_product_rows as (
    select product_id, sum(quantity) as qty, round(sum(total_price), 2) as revenue
      from item where not is_current group by product_id
  )
  select jsonb_build_object(
    'range', jsonb_build_object('from', p_date_from, 'to', p_date_to, 'days', v_days,
                                'prevFrom', p_date_from - v_days, 'prevTo', p_date_from - 1),
    'summary', (select jsonb_build_object('orders', coalesce(s.orders, 0), 'revenue', coalesce(s.revenue, 0),
                                          'discount', coalesce(s.discount, 0), 'memberOrders', coalesce(s.member_orders, 0),
                                          'items', coalesce((select items from items_of where is_current), 0))
                  from (select 1) x left join summary_of s on s.is_current),
    'prevSummary', (select jsonb_build_object('orders', coalesce(s.orders, 0), 'revenue', coalesce(s.revenue, 0),
                                              'discount', coalesce(s.discount, 0), 'memberOrders', coalesce(s.member_orders, 0),
                                              'items', coalesce((select items from items_of where not is_current), 0))
                      from (select 1) x left join summary_of s on not s.is_current),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'orders', n, 'revenue', r) order by d)
                         from (select biz_date as d, count(*)::int n, round(sum(total), 2) r from cur group by 1) t), '[]'::jsonb),
    'hourly', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'hour', h, 'orders', n, 'revenue', r))
                          from (select extract(isodow from local_at)::int dow, extract(hour from local_at)::int h,
                                       count(*)::int n, round(sum(total), 2) r
                                  from cur group by 1, 2) t), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
                             'productId', product_id, 'name', name, 'categoryId', category_id, 'categoryName', category_name,
                             'qty', qty, 'revenue', revenue, 'orders', orders, 'cost', cost, 'costedRevenue', costed_revenue,
                             'netRevenue', net_revenue, 'costedNetRevenue', costed_net_revenue)
                             order by revenue desc)
                            from product_rows), '[]'::jsonb),
    'prevProducts', coalesce((select jsonb_agg(jsonb_build_object('productId', product_id, 'qty', qty, 'revenue', revenue))
                                from prev_product_rows), '[]'::jsonb),
    'categoryDaily', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'categoryId', cid, 'categoryName', cname, 'revenue', r) order by d)
                                 from (select ic.biz_date d, prod.category_id::text cid,
                                              coalesce(max(prod.category_name), 'ไม่มีหมวด') cname, round(sum(ic.total_price), 2) r
                                         from item ic left join prod on prod.id = ic.product_id
                                        where ic.is_current group by 1, 2) t), '[]'::jsonb),
    'channels', (select jsonb_build_object(
                    'pos', jsonb_build_object('orders', count(*) filter (where ch = 'pos'), 'revenue', coalesce(round(sum(total) filter (where ch = 'pos'), 2), 0)),
                    'qr', jsonb_build_object('orders', count(*) filter (where ch = 'qr'), 'revenue', coalesce(round(sum(total) filter (where ch = 'qr'), 2), 0)),
                    'delivery', jsonb_build_object('orders', count(*) filter (where ch = 'delivery'), 'revenue', coalesce(round(sum(total) filter (where ch = 'delivery'), 2), 0)))
                   from (select total,
                                case when qr_order_source is true then 'qr'
                                     when order_number like 'JDC-%' then 'delivery'
                                     else 'pos' end as ch
                           from cur) t),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'count', n, 'amount', a) order by a desc)
                            from (select pay.method, count(*)::int n, round(sum(pay.amount), 2) a
                                    from payments pay join cur on cur.id = pay.order_id
                                   where pay.status = 'completed'
                                   group by pay.method) t), '[]'::jsonb),
    'idleProducts', coalesce((select jsonb_agg(jsonb_build_object('productId', p.id, 'name', p.name, 'categoryName', p.category_name) order by p.name)
                                from (select prod.* from prod
                                       where prod.is_active
                                         and not exists (select 1 from item where item.is_current and item.product_id = prod.id)
                                       order by prod.name limit 100) p), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_sales_insights(uuid, date, date) from public, anon;
grant execute on function public.get_sales_insights(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- 5) บันทึกบิลยกเลิกและบิลพักที่ลบ
create table if not exists public.pos_cancel_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  store_id uuid not null,
  kind text not null check (kind in ('bill', 'ticket')),
  source text not null check (source in ('staff', 'customer', 'delivery', 'system')),
  order_id uuid references public.orders(id) on delete set null,
  ticket_id uuid,
  bill_number text not null,
  bill_status text check (bill_status in ('voided', 'cancelled', 'refunded')),
  amount numeric(12,2) not null default 0,
  items jsonb not null default '[]'::jsonb,
  reason text,
  actor_user_id uuid references auth.users(id) on delete set null,
  opened_by_user_id uuid references auth.users(id) on delete set null,
  opened_at timestamptz,
  occurred_at timestamptz not null default now(),
  foreign key (store_id, organization_id) references public.stores(id, organization_id) on delete cascade
);
comment on table public.pos_cancel_events is 'บิลที่ยกเลิก/คืนเงิน และบิลพักที่ลบ — เขียนโดย trigger เท่านั้น ไม่มีใครแก้หรือลบจากแอปได้ · items เก็บเฉพาะบิลพัก (ชื่อเมนู จำนวน ยอด) ไม่มีข้อมูลลูกค้า';
create index if not exists pos_cancel_events_store_time on public.pos_cancel_events (store_id, occurred_at desc);
create index if not exists pos_cancel_events_order on public.pos_cancel_events (order_id) where order_id is not null;
alter table public.pos_cancel_events enable row level security;
revoke all on public.pos_cancel_events from public, anon, authenticated, service_role;
grant select on public.pos_cancel_events to authenticated, service_role;
drop policy if exists "pos_cancel_events: manager+ can read" on public.pos_cancel_events;
create policy "pos_cancel_events: manager+ can read" on public.pos_cancel_events
  for select to authenticated
  using (public.auth_user_role_in_store(organization_id, store_id, 'manager'));

create or replace function public.log_cancelled_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := coalesce(auth.uid(), new.voided_by_user_id);
  v_reason text := nullif(btrim(new.void_reason), '');
  v_amount numeric := new.total;
  v_source text := 'staff';
begin
  -- รวมบิลโต๊ะ: ออเดอร์ต้นทางถูกปิดเพราะย้ายไปอยู่ในบิลใหม่ ไม่ใช่การยกเลิก
  if new.merged_into_order_id is not null then return null; end if;

  if v_reason like 'system:%' then
    v_source := 'system';
    v_reason := btrim(substr(v_reason, 8));
  elsif v_reason in ('void_order', 'ยกเลิกจาก POS bill history') then
    v_reason := null; -- ข้อความที่เว็บรุ่นเก่าใส่ให้เองทุกบิล
  end if;
  -- ออเดอร์ QR: เหตุผลอยู่ที่รายการ
  if v_reason is null then
    select btrim(oi.voided_reason) into v_reason
      from order_items oi
     where oi.order_id = new.id and oi.voided and nullif(btrim(oi.voided_reason), '') is not null
     limit 1;
  end if;
  -- แอป POS ที่ร้านใช้อยู่ (Android 1.1.1 / iOS 32) ยังไม่มีปุ่มเลือกเหตุผล จึงส่งข้อความเดิมทุกครั้ง: รับไว้ตามปกติ แต่ไม่นับเป็นเหตุผล
  if v_reason = 'ยกเลิกจากแอป POS' then
    v_reason := 'ไม่ได้เลือกเหตุผล (แอป POS รุ่นเก่า)';
  elsif v_reason = 'ครัวปฏิเสธออเดอร์' then
    v_reason := null; -- ข้อความที่เซิร์ฟเวอร์ใส่ให้เมื่อไม่ได้ส่งเหตุผลมา
  end if;
  -- ยกเลิกทีละรายการจนหมด: ยอดบิลเหลือ 0 แล้ว จึงใช้ยอดของรายการที่ถูกยกเลิก
  if coalesce(v_amount, 0) = 0 then
    select coalesce(sum(oi.total_price), 0) into v_amount from order_items oi where oi.order_id = new.id;
  end if;
  if v_actor is null and v_source = 'staff' then
    v_source := case
      when new.order_number like 'JDC-%' then 'delivery'
      when new.qr_order_source and exists (select 1 from order_items oi where oi.order_id = new.id and oi.voided is not true) then 'customer'
      else 'system' end;
  end if;

  insert into pos_cancel_events (organization_id, store_id, kind, source, order_id, bill_number, bill_status, amount,
                                 reason, actor_user_id, opened_by_user_id, opened_at)
  values (new.organization_id, new.store_id, 'bill', v_source, new.id, new.order_number, new.status, coalesce(v_amount, 0),
          left(v_reason, 200), v_actor, new.cashier_id, new.created_at);
  return null;
end;
$$;
revoke all on function public.log_cancelled_order() from public, anon, authenticated;

drop trigger if exists zz_orders_cancel_log on public.orders;
create trigger zz_orders_cancel_log
  after update of status on public.orders
  for each row
  when (new.status in ('voided', 'cancelled', 'refunded') and old.status not in ('voided', 'cancelled', 'refunded'))
  execute function public.log_cancelled_order();

-- บิลพัก: จดทุกครั้งที่ตั๋วที่มีรายการถูกลบ ยกเว้นตั๋วที่กลายเป็นบิลแล้ว (finish_pos_saved_ticket ยืนยันบิลให้)
create or replace function public.log_deleted_saved_ticket()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_items jsonb;
begin
  if jsonb_array_length(old.cart_snapshot -> 'items') = 0
     or current_setting('storeos.finished_ticket', true) = old.id::text
     or not exists (select 1 from stores s where s.id = old.store_id) then -- ลบทั้งสาขา
    return null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', left(i.v ->> 'productName', 120), 'qty', i.v -> 'quantity',
                                               'total', i.v -> 'totalPrice') order by i.n), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(old.cart_snapshot -> 'items') with ordinality i(v, n) where i.n <= 50;
  insert into pos_cancel_events (organization_id, store_id, kind, source, ticket_id, bill_number, amount, items,
                                 reason, actor_user_id, opened_by_user_id, opened_at)
  values (old.organization_id, old.store_id, 'ticket', case when auth.uid() is null then 'system' else 'staff' end,
          old.id, old.ticket_number,
          case when jsonb_typeof(old.cart_snapshot -> 'total') = 'number' then round((old.cart_snapshot ->> 'total')::numeric, 2) else 0 end,
          v_items, left(nullif(btrim(current_setting('storeos.ticket_reason', true)), ''), 200),
          auth.uid(), old.created_by_user_id, old.created_at);
  return null;
end;
$$;
revoke all on function public.log_deleted_saved_ticket() from public, anon, authenticated;

drop trigger if exists zz_pos_saved_tickets_delete_log on public.pos_saved_tickets;
create trigger zz_pos_saved_tickets_delete_log
  after delete on public.pos_saved_tickets
  for each row execute function public.log_deleted_saved_ticket();

-- พนักงานลบบิลพัก (ส่งเหตุผล + เลือกเคลียร์โต๊ะ) · ร้านที่เปิดบังคับ: ไม่มีเหตุผลลบไม่ได้
create or replace function public.delete_pos_saved_ticket(p_store_id uuid, p_ticket_id uuid, p_reason text, p_close_table boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ticket pos_saved_tickets%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501';
  end if;
  select * into v_ticket from pos_saved_tickets where id = p_ticket_id and store_id = p_store_id for update;
  if not found or not auth_user_role_in_store(v_ticket.organization_id, p_store_id, 'cashier') then
    raise exception 'ไม่พบตั๋วที่ต้องการลบ หรือไม่มีสิทธิ์ลบ' using errcode = '42501';
  end if;
  if v_reason is null and jsonb_array_length(v_ticket.cart_snapshot -> 'items') > 0
     and (select s.require_ticket_delete_reason from stores s where s.id = p_store_id) then
    raise exception 'ต้องเลือกเหตุผลก่อนลบบิลพัก' using errcode = '22023';
  end if;
  if p_close_table and v_ticket.table_id is not null then
    update tables
       set status = 'available', current_session_id = null, session_started_at = null, session_expires_at = null, updated_at = now()
     where id = v_ticket.table_id and store_id = p_store_id;
  end if;
  perform set_config('storeos.ticket_reason', coalesce(v_reason, ''), true);
  delete from pos_saved_tickets where id = p_ticket_id and store_id = p_store_id;
  perform set_config('storeos.ticket_reason', '', true);
end;
$$;
revoke all on function public.delete_pos_saved_ticket(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.delete_pos_saved_ticket(uuid, uuid, text, boolean) to authenticated;

-- เก็บเงินจากบิลพักเสร็จ: เอาตั๋วออกโดยไม่จดว่าเป็นการลบ เฉพาะเมื่อมีบิลของร้านนี้ที่ยังไม่ถูกยกเลิก
-- ไม่ตรงเงื่อนไข = จดไว้เป็นการลบที่ไม่มีเหตุผล · ร้านที่เปิดบังคับเหตุผล: ไม่ลบให้
create or replace function public.finish_pos_saved_ticket(p_store_id uuid, p_ticket_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ticket pos_saved_tickets%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501';
  end if;
  select * into v_ticket from pos_saved_tickets where id = p_ticket_id and store_id = p_store_id for update;
  if not found or not auth_user_role_in_store(v_ticket.organization_id, p_store_id, 'cashier') then
    raise exception 'ไม่พบตั๋วที่ต้องการลบ หรือไม่มีสิทธิ์ลบ' using errcode = '42501';
  end if;
  if exists (select 1 from orders o where o.id = p_order_id and o.store_id = p_store_id
                and o.status in ('open', 'pending_payment', 'paid') and o.created_at >= v_ticket.created_at - interval '1 day') then -- เวลาเปิดตั๋วมาจากเครื่องขาย นาฬิกาอาจเพี้ยน
    perform set_config('storeos.finished_ticket', p_ticket_id::text, true);
  elsif jsonb_array_length(v_ticket.cart_snapshot -> 'items') > 0
        and (select st.require_ticket_delete_reason from stores st where st.id = p_store_id) then
    raise exception 'ไม่พบบิลที่เก็บเงินจากตั๋วนี้ — ถ้าต้องการลบ กรุณาเลือกเหตุผล' using errcode = '22023';
  end if;
  delete from pos_saved_tickets where id = p_ticket_id and store_id = p_store_id;
  perform set_config('storeos.finished_ticket', '', true);
end;
$$;
revoke all on function public.finish_pos_saved_ticket(uuid, uuid, uuid) from public, anon;
grant execute on function public.finish_pos_saved_ticket(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- 6) คนที่ให้ส่วนลด
create or replace function public.set_order_discount_giver()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- ไม่มีผู้ใช้ = โค้ดฝั่ง server (service role) หรือการลบบัญชีพนักงาน: เชื่อค่าที่ส่งมา
  if auth.uid() is null and (new.discount_by_user_id is not null or (tg_op = 'UPDATE' and new.discount = old.discount)) then
    return new;
  end if;
  if coalesce(new.discount, 0) <= 0 then
    new.discount_by_user_id := null;
  elsif tg_op = 'UPDATE' and new.discount = old.discount then
    new.discount_by_user_id := old.discount_by_user_id;
  else
    -- บิลรวมโต๊ะ: ส่วนลดมาจากออเดอร์ต้นทาง คนให้ก็เป็นคนเดิม
    new.discount_by_user_id := coalesce(
      case when new.table_bill_key is not null then
        (select o.discount_by_user_id from orders o
          where o.merged_into_order_id = new.id and o.discount > 0 and o.discount_by_user_id is not null
          order by o.created_at limit 1) end,
      auth.uid(), new.cashier_id);
  end if;
  return new;
end;
$$;
revoke all on function public.set_order_discount_giver() from public, anon, authenticated;

drop trigger if exists orders_discount_giver on public.orders;
create trigger orders_discount_giver
  before insert or update of discount, discount_by_user_id on public.orders
  for each row execute function public.set_order_discount_giver();

-- ย้อนกลับ (หลังถอยเว็บแล้ว):
--   drop trigger orders_discount_giver on orders; drop trigger zz_orders_cancel_log on orders;
--   drop trigger zz_pos_saved_tickets_delete_log on pos_saved_tickets; drop trigger set_order_item_station_side_before_insert on order_items;
--   drop function set_order_discount_giver(), log_cancelled_order(), log_deleted_saved_ticket(), set_order_item_station_side(),
--     delete_pos_saved_ticket(uuid,uuid,text,boolean), finish_pos_saved_ticket(uuid,uuid,uuid), get_side_sales(uuid,date,date), organization_has_side_sales_report(uuid);
--   รันนิยาม get_sales_insights เดิมจาก 20261231120000 แล้ว drop function report_order_line_net(uuid,timestamptz,timestamptz);
--   ตาราง pos_cancel_events และคอลัมน์ใหม่เก็บไว้ได้ (มีประวัติจริงของร้าน) — ไม่กระทบเว็บรุ่นเดิม
