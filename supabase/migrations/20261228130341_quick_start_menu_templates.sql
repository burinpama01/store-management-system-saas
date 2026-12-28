-- Quick Start: สร้างเมนูหน้าร้านจาก snapshot กลางที่ผ่านการตรวจสอบจาก server
-- ไม่อ่านข้อมูลร้านต้นแบบระหว่างนำเข้า ไม่ทับข้อมูลเดิม และไม่เปิดช่องทางออนไลน์
create table public.quick_start_menu_imports (
  store_id uuid not null references public.stores(id) on delete cascade,
  template_id text not null,
  item_key text not null,
  template_version integer not null,
  product_id uuid not null,
  imported_at timestamptz not null default now(),
  primary key (store_id, template_id, item_key)
);
alter table public.quick_start_menu_imports enable row level security;
revoke all on table public.quick_start_menu_imports from public, anon, authenticated, service_role;

create or replace function public.import_quick_start_menu(
  p_organization_id uuid, p_store_id uuid, p_actor_user_id uuid,
  p_template_id text, p_version integer, p_items jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_variant jsonb;
  v_group jsonb;
  v_option jsonb;
  v_category uuid;
  v_product uuid;
  v_group_id uuid;
  v_category_matches int;
  v_added int := 0;
  v_skipped int := 0;
  v_name text;
  v_category_name text;
  v_mode text;
begin
  -- Only the server may provide an actor or a curated template payload.
  if not coalesce(public.floor_plan_user_can_access(p_actor_user_id, p_organization_id, p_store_id, 'settings.manage_store'), false)
     or not coalesce(public.user_has_permission_in_store(p_actor_user_id, p_organization_id, p_store_id, 'catalog.manage'), false) then
    raise exception 'quick_start_forbidden' using errcode = '42501';
  end if;
  if p_template_id is null or p_template_id not in ('cafe','restaurant','bar','retail')
     or p_version is distinct from 1 or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'quick_start_invalid' using errcode = '22023';
  end if;

  -- Serialize competing template imports for the same store. Keep the setup mode
  -- current inside the transaction, including when a different browser tab changes it.
  perform pg_advisory_xact_lock(hashtextextended('quick-start-menu:' || p_store_id::text, 0));
  select setup_profile->>'businessMode' into v_mode from public.stores
    where id=p_store_id and organization_id=p_organization_id and is_active for update;
  if not found or
     v_mode is distinct from (case when p_template_id='retail' then 'retail' else 'restaurant' end) then
    raise exception 'quick_start_store_mode' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_name := btrim(v_item->>'name');
    v_category_name := btrim(v_item->>'category');
    if nullif(v_name,'') is null or char_length(v_name)>120
       or nullif(v_category_name,'') is null or char_length(v_category_name)>120
       or nullif(v_item->>'key','') is null or char_length(v_item->>'key')>400
       or jsonb_typeof(v_item->'price') is distinct from 'number'
       or (v_item->>'price')::numeric not between 0 and 999999
       or round((v_item->>'price')::numeric,2)<>(v_item->>'price')::numeric
       or jsonb_typeof(coalesce(v_item->'variants','[]'::jsonb)) <> 'array'
       or jsonb_typeof(coalesce(v_item->'groups','[]'::jsonb)) <> 'array' then
      raise exception 'quick_start_invalid_item' using errcode = '22023';
    end if;

    if exists (select 1 from public.quick_start_menu_imports where store_id=p_store_id
       and template_id=p_template_id and item_key=v_item->>'key') then
      v_skipped := v_skipped+1; continue;
    end if;

    -- Reuse exactly one existing active category; never resurrect inactive
    -- categories or choose arbitrarily between duplicate matching categories.
    select count(*), (array_agg(id order by id))[1] into v_category_matches, v_category
      from public.categories where store_id=p_store_id and organization_id=p_organization_id
      and lower(btrim(name))=lower(v_category_name) and is_active;
    if v_category_matches>1 or exists (
      select 1 from public.products p join public.categories c on c.id=p.category_id
        and c.store_id=p.store_id and c.organization_id=p.organization_id
      where p.store_id=p_store_id and p.organization_id=p_organization_id
      and lower(btrim(c.name))=lower(v_category_name) and lower(btrim(p.name))=lower(v_name)
    ) then
      v_skipped := v_skipped+1; continue;
    end if;
    if v_category_matches=0 then
      if exists (select 1 from public.categories where store_id=p_store_id and organization_id=p_organization_id
        and lower(btrim(name))=lower(v_category_name)) then
        v_skipped := v_skipped+1; continue;
      end if;
      insert into public.categories(organization_id,store_id,name)
        values(p_organization_id,p_store_id,v_category_name) returning id into v_category;
    end if;

    insert into public.products(organization_id,store_id,category_id,name,base_price,
      is_active,available_for_pos,available_for_qr,available_for_delivery,online_enabled,out_of_stock)
    values(p_organization_id,p_store_id,v_category,v_name,(v_item->>'price')::numeric,
      true,true,false,false,false,false) returning id into v_product;

    for v_variant in select value from jsonb_array_elements(coalesce(v_item->'variants','[]'::jsonb)) loop
      insert into public.product_variants(product_id,store_id,name,price_adjustment,track_stock,is_active,sort_order)
      values(v_product,p_store_id,v_variant->>'name',(v_variant->>'adjustment')::numeric,false,true,
        (select count(*) from public.product_variants where product_id=v_product));
    end loop;

    for v_group in select value from jsonb_array_elements(coalesce(v_item->'groups','[]'::jsonb)) loop
      if jsonb_typeof(v_group->'options') is distinct from 'array'
         or jsonb_array_length(v_group->'options') < (v_group->>'max')::int
         or (v_group->>'min')::int > (v_group->>'max')::int
         or ((v_group->>'type')='single' and (v_group->>'max')::int<>1)
         or ((v_group->>'required')::boolean and (v_group->>'min')::int<1) then
        raise exception 'quick_start_invalid_group' using errcode = '22023';
      end if;
      insert into public.modifier_groups(product_id,name,selection_type,is_required,min_selections,max_selections,sort_order)
      values(v_product,v_group->>'name',v_group->>'type',(v_group->>'required')::boolean,
        (v_group->>'min')::int,(v_group->>'max')::int,
        (select count(*) from public.modifier_groups where product_id=v_product)) returning id into v_group_id;
      for v_option in select value from jsonb_array_elements(v_group->'options') loop
        insert into public.modifier_options(modifier_group_id,name,price_adjustment,is_default,is_active,sort_order)
        values(v_group_id,v_option->>'name',(v_option->>'adjustment')::numeric,
          coalesce((v_option->>'default')::boolean,false),true,
          (select count(*) from public.modifier_options where modifier_group_id=v_group_id));
      end loop;
    end loop;
    -- The receipt intentionally survives product rename/delete: replays never
    -- restore or overwrite a user's edited/deleted menu.
    insert into public.quick_start_menu_imports(store_id,template_id,item_key,template_version,product_id)
      values(p_store_id,p_template_id,v_item->>'key',p_version,v_product);
    v_added := v_added+1;
  end loop;

  if v_added>0 then
    insert into public.audit_logs(organization_id,store_id,actor_user_id,action,reason,after)
    values(p_organization_id,p_store_id,p_actor_user_id,'catalog.quick_start.import','เทมเพลตเมนู StoreOS',
      jsonb_build_object('template',p_template_id,'version',p_version,'added',v_added,'skipped',v_skipped));
  end if;
  return jsonb_build_object('added',v_added,'skipped',v_skipped);
end;
$$;

revoke all on function public.import_quick_start_menu(uuid,uuid,uuid,text,integer,jsonb) from public, anon, authenticated;
grant execute on function public.import_quick_start_menu(uuid,uuid,uuid,text,integer,jsonb) to service_role;
