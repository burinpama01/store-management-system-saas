-- AI menu scan: serialize imports and re-check existing menu before adding/updating.
-- No unique constraint on the whole catalog: manually created duplicates remain valid.
create or replace function public.save_reviewed_menu_scan(
  p_organization_id uuid, p_store_id uuid, p_actor_user_id uuid,
  p_items jsonb, p_pos boolean, p_qr boolean, p_delivery boolean, p_station_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_role text;
  v_member_store uuid;
  v_suspended timestamptz;
  v_tz text;
  v_name text;
  v_category_name text;
  v_name_key text;
  v_category_key text;
  v_category uuid;
  v_categories int;
  v_category_active boolean;
  v_matches int;
  v_product uuid;
  v_existing public.products%rowtype;
  v_price numeric;
  v_status text;
  v_message text;
  v_results jsonb := '[]'::jsonb;
  v_product_id uuid;
begin
  if p_actor_user_id is null or not coalesce(public.user_has_permission_in_store(p_actor_user_id,p_organization_id,p_store_id,'catalog.manage'),false) then
    raise exception 'menu_scan_forbidden' using errcode='42501';
  end if;
  -- Share the quick-start lock so both import entry points cannot create the same item concurrently.
  perform pg_advisory_xact_lock(hashtextextended('quick-start-menu:' || p_store_id::text,0));
  select o.suspended_at,s.timezone into v_suspended,v_tz from public.stores s
    join public.organizations o on o.id=s.organization_id
    where s.id=p_store_id and s.organization_id=p_organization_id and s.is_active for update of s;
  if not found then raise exception 'menu_scan_store' using errcode='42501'; end if;
  select m.role,m.store_id into v_role,v_member_store from public.memberships m
    where m.user_id=p_actor_user_id and m.organization_id=p_organization_id
      and (m.store_id=p_store_id or m.store_id is null) and m.joined_at is not null
    order by case when m.store_id=p_store_id then 0 else 1 end limit 1;
  if not found or (v_suspended is not null and v_role<>'super_admin') then
    raise exception 'menu_scan_forbidden' using errcode='42501';
  end if;
  if v_role not in ('owner','super_admin') then
    if v_member_store is not null and exists (
      select 1 from public.employee_profiles e where e.store_id=p_store_id and e.organization_id=p_organization_id
        and e.user_id=p_actor_user_id and e.employment_end_date < (now() at time zone coalesce(v_tz,'Asia/Bangkok'))::date
    ) then raise exception 'menu_scan_forbidden' using errcode='42501'; end if;
    if v_member_store is null and exists (
      select 1 from public.employee_profiles e where e.organization_id=p_organization_id and e.user_id=p_actor_user_id
    ) and not exists (
      select 1 from public.employee_profiles e join public.stores s on s.id=e.store_id
        where e.organization_id=p_organization_id and e.user_id=p_actor_user_id
        and (e.employment_end_date is null or e.employment_end_date >= (now() at time zone coalesce(s.timezone,'Asia/Bangkok'))::date)
    ) then raise exception 'menu_scan_forbidden' using errcode='42501'; end if;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 60
    or p_pos is null or p_qr is null or p_delivery is null then
    raise exception 'menu_scan_invalid' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where i->>'mode'='add') then
    if not (p_pos or p_qr or p_delivery) then raise exception 'menu_scan_channels' using errcode='22023'; end if;
    if p_qr and not exists (select 1 from public.kitchen_stations k where k.id=p_station_id
      and k.store_id=p_store_id and k.organization_id=p_organization_id and k.is_active) then
      raise exception 'menu_scan_station' using errcode='22023';
    end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_name := btrim(v_item->>'name');
    v_category_name := btrim(v_item->>'category');
    v_name_key := lower(btrim(regexp_replace(v_name,'[[:space:]]+',' ','g')));
    v_category_key := lower(btrim(regexp_replace(v_category_name,'[[:space:]]+',' ','g')));
    if v_name_key is null or v_name_key='' or char_length(v_name)>120
      or v_category_key is null or v_category_key='' or char_length(v_category_name)>60
      or v_item->>'mode' is null or v_item->>'mode' not in ('add','update')
      or jsonb_typeof(v_item->'price') is distinct from 'number'
      or (v_item->>'price')::numeric not between 0 and 999999
      or round((v_item->>'price')::numeric,2)<>(v_item->>'price')::numeric then
      raise exception 'menu_scan_invalid_item' using errcode='22023';
    end if;
    v_price := (v_item->>'price')::numeric;
    select count(*),(array_agg(id order by id))[1],bool_and(is_active)
      into v_categories,v_category,v_category_active
      from public.categories where store_id=p_store_id and organization_id=p_organization_id
      and lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))=v_category_key;
    select count(*),(array_agg(id order by id))[1] into v_matches,v_product
      from public.products where store_id=p_store_id and organization_id=p_organization_id
      and lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))=v_name_key;

    v_status := 'conflict'; v_message := 'พบชื่อหรือหมวดเดิมที่กำกวม กรุณาตรวจหน้าสินค้า';
    if v_item->>'mode'='add' then
      if v_matches>0 then
        v_status:='skipped'; v_message:='มีชื่อเมนูนี้แล้ว ไม่สร้างซ้ำ';
      elsif v_categories>1 or (v_categories=1 and not v_category_active) then
        v_message:='หมวดหมู่ซ้ำหรือปิดใช้งานอยู่';
      else
        if v_categories=0 then
          insert into public.categories(organization_id,store_id,name)
            values(p_organization_id,p_store_id,v_category_name) returning id into v_category;
        end if;
        v_product_id := gen_random_uuid();
        insert into public.products(id,organization_id,store_id,category_id,menu_link_id,name,base_price,
          available_for_pos,available_for_qr,available_for_delivery,online_enabled,kitchen_station_id)
          values(v_product_id,p_organization_id,p_store_id,v_category,v_product_id,v_name,v_price,
            p_pos,p_qr,p_delivery,false,case when p_qr then p_station_id else null end);
        v_status:='added'; v_message:='สร้างเมนูใหม่แล้ว';
      end if;
    else
      if jsonb_typeof(v_item->'previousPrice') is distinct from 'number' or nullif(v_item->>'productId','') is null then
        raise exception 'menu_scan_invalid_update' using errcode='22023';
      end if;
      if v_matches=1 and v_categories=1 and v_category_active and v_product=(v_item->>'productId')::uuid then
        select * into v_existing from public.products where id=v_product and store_id=p_store_id
          and organization_id=p_organization_id for update;
        if found and v_existing.is_active and v_existing.category_id=v_category
          and lower(btrim(regexp_replace(v_existing.name,'[[:space:]]+',' ','g')))=v_name_key then
          if v_existing.base_price=v_price then
            v_status:='skipped'; v_message:='ราคาเท่ากัน ไม่ต้องแก้ไข';
          elsif v_existing.base_price<>(v_item->>'previousPrice')::numeric then
            v_message:='ราคาเดิมเปลี่ยนแล้ว กรุณาตรวจใหม่ก่อนยืนยัน';
          else
            update public.products set base_price=v_price,updated_at=now() where id=v_product and store_id=p_store_id
              and organization_id=p_organization_id;
            insert into public.audit_logs(organization_id,store_id,actor_user_id,action,reason,before,after)
              values(p_organization_id,p_store_id,p_actor_user_id,'catalog.ai_scan.price_update','ผู้ใช้ยืนยันราคาใหม่',
                jsonb_build_object('product_id',v_product,'base_price',v_existing.base_price),
                jsonb_build_object('product_id',v_product,'base_price',v_price));
            v_status:='updated'; v_message:='อัปเดตเฉพาะราคาหน้าร้านแล้ว';
          end if;
        end if;
      end if;
    end if;
    v_results := v_results || jsonb_build_array(jsonb_build_object('name',v_name,'status',v_status,'message',v_message));
  end loop;
  return v_results;
end;
$$;
revoke all on function public.save_reviewed_menu_scan(uuid,uuid,uuid,jsonb,boolean,boolean,boolean,uuid) from public,anon,authenticated;
grant execute on function public.save_reviewed_menu_scan(uuid,uuid,uuid,jsonb,boolean,boolean,boolean,uuid) to service_role;
