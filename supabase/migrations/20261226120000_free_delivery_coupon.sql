-- คูปองส่งฟรี / ลดค่าส่ง (แผน Free Delivery Coupon Plan v1)
-- เพิ่มคอลัมน์อย่างเดียว (ค่า default = พฤติกรรมเดิม) + แทนที่ RPC จองคูปอง + กันใช้คูปองค่าส่งนอกสั่งออนไลน์

-- 1) คูปองลดอะไร: items = ค่าอาหาร (เดิม) · delivery = ค่าส่ง (ใช้ได้เฉพาะสั่งออนไลน์แบบส่งถึงบ้าน)
alter table public.coupons
  add column if not exists applies_to text not null default 'items';
alter table public.coupons drop constraint if exists coupons_applies_to_check;
alter table public.coupons
  add constraint coupons_applies_to_check
  check (applies_to in ('items', 'delivery') and (applies_to = 'items' or allow_online));

-- 2) ส่วนลดค่าส่งของคำสั่งซื้อ (delivery_fee = ค่าส่งเต็ม) · total = subtotal - discount + delivery_fee - delivery_discount
alter table public.online_orders
  add column if not exists delivery_discount numeric(12,2) not null default 0;
alter table public.online_orders drop constraint if exists online_orders_delivery_discount_check;
alter table public.online_orders
  add constraint online_orders_delivery_discount_check
  check (delivery_discount >= 0 and delivery_discount <= delivery_fee);

-- 3) จองสิทธิ์คูปอง — เหมือนเดิม + ตรวจคูปองค่าส่ง
create or replace function public.reserve_online_order_coupon(
  p_online_order_id uuid,
  p_coupon_id uuid,
  p_customer_id uuid,
  p_discount numeric
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.online_orders%rowtype;
  v_coupon public.coupons%rowtype;
  v_used integer;
  v_used_by_customer integer;
begin
  if p_discount is null or p_discount <= 0 then
    return 'ส่วนลดคูปองไม่ถูกต้อง';
  end if;

  select * into v_order from public.online_orders where id = p_online_order_id;
  if not found then
    return 'ไม่พบคำสั่งซื้อ';
  end if;

  select * into v_coupon
  from public.coupons
  where id = p_coupon_id and store_id = v_order.store_id
  for update;
  if not found or not v_coupon.is_active then
    return 'คูปองนี้ใช้ไม่ได้แล้ว';
  end if;
  -- โค้ดสิทธิ์ระดับสมาชิก/รางวัลภารกิจ ต้องให้พนักงานยืนยันสมาชิกที่หน้าร้าน (trigger เดิมบังคับอยู่)
  if not v_coupon.allow_online
    or v_coupon.member_tier_benefit_id is not null
    or v_coupon.store_mission_id is not null then
    return 'คูปองนี้ใช้ได้ที่หน้าร้านเท่านั้น';
  end if;
  -- คูปองลดค่าส่ง: เฉพาะส่งถึงบ้านที่มีค่าส่ง · ส่วนลดไม่เกินค่าส่งและตรงกับที่บันทึกในคำสั่งซื้อ
  if coalesce(v_coupon.applies_to, 'items') = 'delivery' then
    if v_order.fulfillment <> 'delivery' then
      return 'คูปองนี้ใช้กับส่งถึงบ้านเท่านั้น';
    end if;
    if v_order.delivery_fee <= 0 then
      return 'ออเดอร์นี้ส่งฟรีอยู่แล้ว';
    end if;
    if p_discount > v_order.delivery_fee or round(p_discount, 2) <> round(v_order.delivery_discount, 2) then
      return 'ส่วนลดค่าส่งไม่ถูกต้อง';
    end if;
  elsif p_discount > v_order.subtotal then
    return 'ส่วนลดคูปองไม่ถูกต้อง';
  end if;
  if v_coupon.starts_at is not null and now() < v_coupon.starts_at then
    return 'คูปองนี้ยังไม่เริ่มใช้';
  end if;
  if v_coupon.ends_at is not null and now() > v_coupon.ends_at then
    return 'คูปองนี้หมดอายุแล้ว';
  end if;
  if array_length(v_coupon.customer_ids, 1) is not null
    and (p_customer_id is null or not (p_customer_id = any(v_coupon.customer_ids))) then
    return 'คูปองนี้ใช้ได้เฉพาะลูกค้าที่ร้านกำหนด';
  end if;

  select count(*) into v_used
  from public.coupon_redemptions
  where coupon_id = p_coupon_id and store_id = v_order.store_id and voided_at is null;
  if v_coupon.max_redemptions is not null and v_used >= v_coupon.max_redemptions then
    return 'คูปองนี้ถูกใช้ครบจำนวนแล้ว';
  end if;

  if v_coupon.max_redemptions_per_customer is not null then
    if p_customer_id is null then
      return 'คูปองนี้ใช้ได้เฉพาะสมาชิก — สั่งผ่านหน้าสมาชิกของร้าน';
    end if;
    select count(*) into v_used_by_customer
    from public.coupon_redemptions
    where coupon_id = p_coupon_id and store_id = v_order.store_id
      and customer_id = p_customer_id and voided_at is null;
    if v_used_by_customer >= v_coupon.max_redemptions_per_customer then
      return 'คุณใช้คูปองนี้ครบจำนวนแล้ว';
    end if;
  end if;

  insert into public.coupon_redemptions (
    organization_id, store_id, coupon_id, customer_id, order_id, online_order_id, discount_amount, idempotency_key
  ) values (
    v_order.organization_id, v_order.store_id, p_coupon_id, p_customer_id, null, p_online_order_id,
    round(p_discount, 2), 'online:' || p_online_order_id::text
  )
  on conflict (store_id, idempotency_key) do nothing;

  return null;
end;
$$;

revoke all on function public.reserve_online_order_coupon(uuid, uuid, uuid, numeric) from public;
revoke all on function public.reserve_online_order_coupon(uuid, uuid, uuid, numeric) from anon;
revoke all on function public.reserve_online_order_coupon(uuid, uuid, uuid, numeric) from authenticated;
grant execute on function public.reserve_online_order_coupon(uuid, uuid, uuid, numeric) to service_role;


-- 4) คูปองค่าส่งใช้ได้เฉพาะสั่งออนไลน์ — กันทุกเส้นทาง POS (เว็บ/ร้านขายของชำ/แอป/เวอร์ชันเก่า) ที่ insert การใช้คูปอง
create or replace function public.enforce_delivery_coupon_online_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.online_order_id is null
    and exists (select 1 from public.coupons c where c.id = new.coupon_id and c.applies_to = 'delivery') then
    raise exception 'คูปองนี้ใช้กับสั่งออนไลน์แบบส่งถึงบ้านเท่านั้น';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_delivery_coupon_online_only() from public;

drop trigger if exists enforce_delivery_coupon_online_only on public.coupon_redemptions;
create trigger enforce_delivery_coupon_online_only
  before insert on public.coupon_redemptions
  for each row execute function public.enforce_delivery_coupon_online_only();
