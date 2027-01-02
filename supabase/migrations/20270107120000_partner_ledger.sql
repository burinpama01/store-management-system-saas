-- สมุดบัญชีกลางของหุ้นส่วน รอบ 1 (แผนฟีเจอร์หุ้นส่วน): รายชื่อหุ้นส่วน เปอร์เซ็นต์ตามเดือนที่เริ่มใช้
-- เงินลงทุน/เงินให้ร้านยืม/ร้านจ่ายคืน/ถอน และของที่หุ้นส่วนออกเงินซื้อให้ร้าน
--
-- หลักการนับ (หนึ่งรายการนับฝั่งร้านครั้งเดียว ฝั่งหุ้นส่วนครั้งเดียว)
--  - เงินที่หุ้นส่วนเอาเข้า/ถอน/รับคืน ไม่ลงตาราง transactions = ไม่เป็นรายรับหรือรายจ่ายของร้าน
--  - ของที่หุ้นส่วนจ่ายให้ร้าน = รายจ่าย 1 แถวแบบ transfer (ลิ้นชักไม่ลด) หรือเงินลงทุนเริ่มต้น 1 แถว
--    แล้วผูกว่าใครจ่ายที่ partner_entries · รวมทุกคน + ส่วนที่ร้านจ่ายเอง ต้องเท่ายอดบิลพอดี
--  - ลงผิดใช้ยกเลิก ไม่ลบ · ทุกการแก้มีประวัติใน partner_ledger_events
-- สิทธิ์: เจ้าของร้านเขียน · เจ้าของและหุ้นส่วนที่ผูกบัญชีไว้อ่าน · แอดมินที่ไม่ใช่หุ้นส่วน ผู้จัดการลงไป ไม่เห็น
-- เขียนผ่าน RPC เท่านั้น (ไม่มี policy เขียน)
--
-- เพิ่มอย่างเดียว ไม่แก้ข้อมูลเดิม · ย้อนกลับ:
--   drop trigger transactions_partner_guard on public.transactions; drop trigger transactions_partner_delete on public.transactions;
--   drop trigger purchase_bills_partner_void on public.purchase_bills;
--   drop function ที่ขึ้นต้น partner_ และ can_view_partner_ledger; drop table partner_ledger_events, partner_entries,
--   partner_share_items, partner_share_sets, store_partners

-- ---------- ตาราง ----------
create table if not exists public.store_partners (
  id               uuid primary key,
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  store_id         uuid not null references public.stores(id) on delete cascade,
  display_name     text not null check (char_length(btrim(display_name)) between 1 and 80),
  user_id          uuid,   -- บัญชีในร้าน (ไม่บังคับ) · ผูกแล้วเห็นสมุดนี้ได้
  note             text check (char_length(note) <= 200),
  is_active        boolean not null default true,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, store_id),
  foreign key (store_id, organization_id) references public.stores(id, organization_id) on delete cascade
);
create unique index if not exists store_partners_user_idx on public.store_partners (store_id, user_id) where user_id is not null;
create unique index if not exists store_partners_name_idx on public.store_partners (store_id, lower(btrim(display_name)));

-- ชุดเปอร์เซ็นต์: เริ่มใช้วันที่ 1 ของเดือน · ตั้งใหม่ = ชุดใหม่ ชุดเก่ายังอยู่ เดือนเก่าจึงไม่เปลี่ยน
create table if not exists public.partner_share_sets (
  id               uuid primary key,
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  store_id         uuid not null references public.stores(id) on delete cascade,
  effective_from   date not null check (extract(day from effective_from) = 1),
  note             text check (char_length(note) <= 200),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  replaced_at      timestamptz,   -- ถูกแทนด้วยชุดใหม่ของเดือนเดียวกัน (แก้ที่กรอกผิด)
  replaced_by      uuid,
  unique (id, store_id),
  foreign key (store_id, organization_id) references public.stores(id, organization_id) on delete cascade
);
create unique index if not exists partner_share_sets_month_idx on public.partner_share_sets (store_id, effective_from) where replaced_at is null;

create table if not exists public.partner_share_items (
  set_id      uuid not null,
  store_id    uuid not null references public.stores(id) on delete cascade,
  partner_id  uuid not null,
  percent     numeric(5,2) not null check (percent > 0 and percent <= 100),
  primary key (set_id, partner_id),
  foreign key (set_id, store_id) references public.partner_share_sets(id, store_id) on delete cascade,
  foreign key (partner_id, store_id) references public.store_partners(id, store_id)
);

create table if not exists public.partner_entries (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  store_id            uuid not null references public.stores(id) on delete cascade,
  partner_id          uuid not null,
  group_id            uuid not null,   -- รายการที่บันทึกพร้อมกัน (บิลเดียวหลายคนจ่าย) = รหัสคำขอ กันกดซ้ำ
  kind                text not null check (kind in ('investment', 'loan', 'repayment', 'withdrawal')),
  source              text not null check (source in ('money', 'expense', 'startup')),
  amount              numeric(12,2) not null check (amount > 0),
  entry_date          date not null,
  description         text not null check (char_length(btrim(description)) between 1 and 200),
  transaction_id      uuid references public.transactions(id) on delete set null,
  budget_id           uuid references public.store_cost_budgets(id) on delete set null,
  created_shop_side   boolean not null default false,   -- รายจ่าย/เงินลงทุนฝั่งร้านถูกสร้างพร้อมรายการนี้
  drawer_ledger_id    uuid references public.cash_ledger_entries(id) on delete set null,
  created_by          uuid not null,
  created_at          timestamptz not null default now(),
  voided_at           timestamptz,
  voided_by           uuid,
  void_reason         text check (char_length(void_reason) <= 200),
  foreign key (partner_id, store_id) references public.store_partners(id, store_id),
  foreign key (store_id, organization_id) references public.stores(id, organization_id) on delete cascade,
  check (source <> 'money' or (transaction_id is null and budget_id is null)),
  check (source = 'money' or kind in ('investment', 'loan')),
  check (voided_at is null or void_reason is not null)
);
create index if not exists partner_entries_store_idx on public.partner_entries (store_id, entry_date desc, created_at desc);
create index if not exists partner_entries_partner_idx on public.partner_entries (partner_id);
create index if not exists partner_entries_group_idx on public.partner_entries (group_id);
create index if not exists partner_entries_transaction_idx on public.partner_entries (transaction_id) where transaction_id is not null;
create index if not exists partner_entries_budget_idx on public.partner_entries (budget_id) where budget_id is not null;

create table if not exists public.partner_ledger_events (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  store_id         uuid not null references public.stores(id) on delete cascade,
  actor_id         uuid,   -- null = ระบบ
  action           text not null check (action in ('partner_added', 'partner_updated', 'shares_set', 'entry_added', 'entry_voided')),
  detail           jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default clock_timestamp()
);
create index if not exists partner_ledger_events_store_idx on public.partner_ledger_events (store_id, created_at desc);

-- ---------- สิทธิ์อ่าน ----------
create or replace function public.can_view_partner_ledger(p_org uuid, p_store uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.auth_user_role_in_store(p_org, p_store, 'owner')
      or (p_store in (select public.auth_user_store_ids())
          and exists (select 1 from public.store_partners p
                       where p.store_id = p_store and p.organization_id = p_org and p.user_id = auth.uid() and p.is_active));
$$;
revoke all on function public.can_view_partner_ledger(uuid, uuid) from public, anon;
grant execute on function public.can_view_partner_ledger(uuid, uuid) to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['store_partners', 'partner_share_sets', 'partner_share_items', 'partner_entries', 'partner_ledger_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    if t = 'partner_share_items' then
      execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.partner_share_sets s where s.id = set_id))', t || '_select', t);
    else
      execute format('create policy %I on public.%I for select to authenticated using (public.can_view_partner_ledger(organization_id, store_id))', t || '_select', t);
    end if;
  end loop;
end $$;

-- ---------- ตัวช่วยภายใน (เรียกจาก RPC เท่านั้น) ----------
/* เจ้าของร้านเท่านั้น + ล็อกสมุดของสาขา กันสองคำขอพร้อมกัน · คืน org */
create or replace function public.partner_begin(p_store uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.stores where id = p_store and is_active;
  if v_org is null or auth.uid() is null or not coalesce(public.auth_user_role_in_store(v_org, p_store, 'owner'), false) then
    raise exception 'partner_forbidden' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('partner_ledger:' || p_store::text));
  return v_org;
end;
$$;

create or replace function public.partner_store_today(p_store uuid)
returns date language sql stable security definer set search_path = public, pg_temp as $$
  select (now() at time zone coalesce(timezone, 'Asia/Bangkok'))::date from public.stores where id = p_store;
$$;

create or replace function public.partner_log(p_org uuid, p_store uuid, p_action text, p_detail jsonb)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.partner_ledger_events (organization_id, store_id, actor_id, action, detail)
  values (p_org, p_store, auth.uid(), p_action, p_detail);
$$;

/* เงินสดเข้า/ออกลิ้นชักของรอบที่เปิดอยู่ — ไม่ลง transactions จึงไม่เป็นรายรับรายจ่าย
   สมุดเงินสดอ่านได้ทุกคนในร้าน จึงไม่เขียนชื่อหุ้นส่วน */
create or replace function public.partner_move_drawer(p_org uuid, p_store uuid, p_delta numeric)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_session record;
  v_prev numeric;
  v_prev_at timestamptz;
  v_at_open numeric;
  v_id uuid;
begin
  -- คีย์ล็อกและลำดับเดียวกับ decide_finance_backdate / purchase_record_payment
  perform pg_advisory_xact_lock(hashtextextended(p_store::text, 0));
  perform pg_advisory_xact_lock(hashtext('cash_ledger:' || p_store::text));
  select opening_float, opened_at into v_session from public.cash_sessions
   where store_id = p_store and status = 'open' order by opened_at desc limit 1;
  if v_session.opened_at is null then
    raise exception 'partner_drawer_closed' using errcode = '22023';
  end if;
  select balance_after, created_at into v_prev, v_prev_at from public.cash_ledger_entries
   where store_id = p_store order by created_at desc limit 1;
  select balance_after into v_at_open from public.cash_ledger_entries
   where store_id = p_store and created_at < v_session.opened_at order by created_at desc limit 1;
  if v_session.opening_float + coalesce(v_prev, 0) - coalesce(v_at_open, 0) + p_delta < 0 then
    raise exception 'partner_drawer_insufficient' using errcode = '22023';
  end if;
  insert into public.cash_ledger_entries (organization_id, store_id, type, amount, balance_after, note, created_by_user_id, created_at)
  values (p_org, p_store, 'adjustment', abs(p_delta), coalesce(v_prev, 0) + p_delta,
          case when p_delta > 0 then 'เจ้าของนำเงินสดเข้าลิ้นชัก' else 'เจ้าของนำเงินสดออกจากลิ้นชัก' end,
          auth.uid(), greatest(clock_timestamp(), v_prev_at + interval '1 microsecond'))
  returning id into v_id;
  return v_id;
end;
$$;

/* ยอดที่ร้านยังค้างหุ้นส่วน = เงินให้ยืม − ที่จ่ายคืนแล้ว */
create or replace function public.partner_owed(p_partner uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(case kind when 'loan' then amount when 'repayment' then -amount else 0 end), 0)
    from public.partner_entries where partner_id = p_partner and voided_at is null;
$$;

/* ผูกว่าใครจ่าย: p_payers = [{"partnerId","amount","refund"}] · รวมกับ p_shop_amount ต้องเท่ายอดบิลพอดี */
create or replace function public.partner_add_payers(
  p_org uuid, p_store uuid, p_group uuid, p_source text, p_target uuid, p_total numeric, p_shop_amount numeric,
  p_date date, p_description text, p_created boolean, p_payers jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row jsonb;
  v_partner uuid;
  v_amount numeric;
  v_sum numeric := 0;
  v_seen uuid[] := '{}';
begin
  if p_payers is null or jsonb_typeof(p_payers) <> 'array' or jsonb_array_length(p_payers) not between 1 and 20
     or p_shop_amount is null or p_shop_amount < 0 or round(p_shop_amount, 2) <> p_shop_amount then
    raise exception 'partner_payers_invalid' using errcode = '22023';
  end if;
  for v_row in select * from jsonb_array_elements(p_payers) loop
    v_partner := (v_row->>'partnerId')::uuid;
    v_amount := (v_row->>'amount')::numeric;
    if v_partner is null or v_partner = any (v_seen) or v_amount is null or v_amount <= 0 or round(v_amount, 2) <> v_amount then
      raise exception 'partner_payers_invalid' using errcode = '22023';
    end if;
    if not exists (select 1 from public.store_partners where id = v_partner and store_id = p_store and is_active) then
      raise exception 'partner_not_found' using errcode = '22023';
    end if;
    v_seen := v_seen || v_partner;
    v_sum := v_sum + v_amount;
    insert into public.partner_entries (organization_id, store_id, partner_id, group_id, kind, source, amount, entry_date,
                                        description, transaction_id, budget_id, created_shop_side, created_by)
    values (p_org, p_store, v_partner, p_group, case when coalesce((v_row->>'refund')::boolean, false) then 'loan' else 'investment' end,
            p_source, v_amount, p_date, left(btrim(p_description), 200),
            case when p_source = 'expense' then p_target end, case when p_source = 'startup' then p_target end, p_created, auth.uid());
  end loop;
  if v_sum + p_shop_amount <> p_total then
    raise exception 'partner_split_mismatch' using errcode = '22023';
  end if;
  perform public.partner_log(p_org, p_store, 'entry_added', jsonb_build_object('groupId', p_group, 'source', p_source,
    'description', left(btrim(p_description), 200), 'total', p_total, 'shopAmount', p_shop_amount, 'date', p_date, 'payers', p_payers));
end;
$$;

/* true = คำขอนี้บันทึกไปแล้ว (เน็ตหลุดแล้วกดซ้ำ) · ข้อมูลไม่ตรงกับครั้งแรก = ผิดพลาด */
create or replace function public.partner_is_replay(p_store uuid, p_group uuid, p_date date, p_partner_total numeric)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v record;
begin
  if p_group is null then raise exception 'partner_invalid' using errcode = '22023'; end if;
  select count(*) as n, sum(amount) as total, min(entry_date) as d, bool_and(store_id = p_store and created_by = auth.uid()) as own
    into v from public.partner_entries where group_id = p_group;
  if v.n = 0 then return false; end if;
  if v.own and v.d = p_date and v.total = p_partner_total then return true; end if;
  raise exception 'partner_request_conflict' using errcode = '23505';
end;
$$;

-- ---------- RPC: รายชื่อหุ้นส่วน ----------
create or replace function public.partner_save(p_store uuid, p_id uuid, p_name text, p_user uuid, p_note text, p_active boolean)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.partner_begin(p_store);
  v_old public.store_partners%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if p_id is null or char_length(v_name) not between 1 and 80 or char_length(coalesce(p_note, '')) > 200 or p_active is null then
    raise exception 'partner_invalid' using errcode = '22023';
  end if;
  if p_user is not null and not exists (
    select 1 from public.memberships m where m.user_id = p_user and m.organization_id = v_org
       and (m.store_id is null or m.store_id = p_store) and m.joined_at is not null) then
    raise exception 'partner_user_not_member' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_partners where store_id = p_store and id <> p_id and lower(btrim(display_name)) = lower(v_name)) then
    raise exception 'partner_name_taken' using errcode = '23505';
  end if;
  if p_user is not null and exists (select 1 from public.store_partners where store_id = p_store and id <> p_id and user_id = p_user) then
    raise exception 'partner_user_taken' using errcode = '23505';
  end if;
  select * into v_old from public.store_partners where id = p_id;
  if v_old.id is null then
    insert into public.store_partners (id, organization_id, store_id, display_name, user_id, note, is_active, created_by)
    values (p_id, v_org, p_store, v_name, p_user, nullif(btrim(coalesce(p_note, '')), ''), p_active, auth.uid());
    perform public.partner_log(v_org, p_store, 'partner_added', jsonb_build_object('partnerId', p_id, 'name', v_name));
    return p_id;
  end if;
  if v_old.store_id <> p_store then raise exception 'partner_not_found' using errcode = '22023'; end if;
  -- ยังมีเปอร์เซ็นต์ในเดือนนี้หรือชุดที่ตั้งไว้ล่วงหน้า ต้องตั้งเปอร์เซ็นต์ใหม่ก่อน ไม่อย่างนั้นยอดรวมจะไม่ครบ 100
  if v_old.is_active and not p_active and exists (
    select 1 from public.partner_share_sets s join public.partner_share_items i on i.set_id = s.id
     where s.store_id = p_store and s.replaced_at is null and i.partner_id = p_id
       and s.effective_from >= coalesce((select max(c.effective_from) from public.partner_share_sets c
             where c.store_id = p_store and c.replaced_at is null and c.effective_from <= public.partner_store_today(p_store)), '-infinity'::date)) then
    raise exception 'partner_has_share' using errcode = '22023';
  end if;
  update public.store_partners set display_name = v_name, user_id = p_user, note = nullif(btrim(coalesce(p_note, '')), ''),
         is_active = p_active, updated_at = now() where id = p_id;
  perform public.partner_log(v_org, p_store, 'partner_updated', jsonb_build_object('partnerId', p_id,
    'before', jsonb_build_object('name', v_old.display_name, 'active', v_old.is_active, 'linked', v_old.user_id is not null),
    'after', jsonb_build_object('name', v_name, 'active', p_active, 'linked', p_user is not null)));
  return p_id;
end;
$$;

-- ---------- RPC: ตั้งเปอร์เซ็นต์ (รวมต้อง 100 พอดี) ----------
create or replace function public.partner_set_shares(p_store uuid, p_id uuid, p_month date, p_items jsonb, p_note text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.partner_begin(p_store);
  v_month date := date_trunc('month', p_month)::date;
  v_this_month date := date_trunc('month', public.partner_store_today(p_store))::date;
  v_same public.partner_share_sets%rowtype;
  v_latest date;
  v_sum numeric;
  v_count int;
begin
  if p_id is null or p_month is null or p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 20 or char_length(coalesce(p_note, '')) > 200 then
    raise exception 'partner_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from public.partner_share_sets where id = p_id and store_id = p_store and effective_from = v_month) then
    return p_id;   -- กดซ้ำ
  end if;
  select sum((i->>'percent')::numeric), count(distinct i->>'partnerId') into v_sum, v_count from jsonb_array_elements(p_items) i;
  if v_count <> jsonb_array_length(p_items) or exists (
    select 1 from jsonb_array_elements(p_items) i
     where (i->>'percent') is null or (i->>'percent')::numeric <= 0 or round((i->>'percent')::numeric, 2) <> (i->>'percent')::numeric) then
    raise exception 'partner_shares_invalid' using errcode = '22023';
  end if;
  if v_sum <> 100 then raise exception 'partner_shares_not_100' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where not exists (
    select 1 from public.store_partners p where p.id = (i->>'partnerId')::uuid and p.store_id = p_store and p.is_active)) then
    raise exception 'partner_not_found' using errcode = '22023';
  end if;

  -- เดือนเก่าห้ามเปลี่ยน: ชุดแรกย้อนได้ · ชุดต่อไปต้องเริ่มตั้งแต่เดือนนี้ · แก้ชุดที่เพิ่งกรอกผิดได้ใน 24 ชั่วโมง
  select max(effective_from) into v_latest from public.partner_share_sets where store_id = p_store and replaced_at is null;
  select * into v_same from public.partner_share_sets where store_id = p_store and effective_from = v_month and replaced_at is null;
  if v_latest is not null and v_month < v_this_month
     and not (v_same.id is not null and v_month = v_latest and v_same.created_at > now() - interval '24 hours') then
    raise exception 'partner_shares_past' using errcode = '22023';
  end if;
  if v_same.id is not null then
    update public.partner_share_sets set replaced_at = now(), replaced_by = p_id where id = v_same.id;
  end if;
  insert into public.partner_share_sets (id, organization_id, store_id, effective_from, note, created_by)
  values (p_id, v_org, p_store, v_month, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  insert into public.partner_share_items (set_id, store_id, partner_id, percent)
  select p_id, p_store, (i->>'partnerId')::uuid, (i->>'percent')::numeric from jsonb_array_elements(p_items) i;
  perform public.partner_log(v_org, p_store, 'shares_set', jsonb_build_object('setId', p_id, 'effectiveFrom', v_month,
    'items', p_items, 'replaced', v_same.id));
  return p_id;
end;
$$;

-- ---------- RPC: เงินเข้า ให้ยืม จ่ายคืน ถอน ----------
create or replace function public.partner_record_money(
  p_store uuid, p_id uuid, p_partner uuid, p_kind text, p_amount numeric, p_date date, p_through_drawer boolean, p_description text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.partner_begin(p_store);
  v_today date := public.partner_store_today(p_store);
  v_ledger uuid;
  v_text text := btrim(coalesce(p_description, ''));
begin
  if p_kind is null or p_kind not in ('investment', 'loan', 'repayment', 'withdrawal') or p_amount is null or p_amount <= 0
     or p_amount > 1000000000 or round(p_amount, 2) <> p_amount or p_date is null or p_date > v_today
     or p_through_drawer is null or char_length(v_text) not between 1 and 200 then
    raise exception 'partner_invalid' using errcode = '22023';
  end if;
  if public.partner_is_replay(p_store, p_id, p_date, p_amount) then return p_id; end if;
  if not exists (select 1 from public.store_partners where id = p_partner and store_id = p_store
                  and (is_active or p_kind in ('repayment', 'withdrawal'))) then
    raise exception 'partner_not_found' using errcode = '22023';
  end if;
  if p_kind = 'repayment' and p_amount > public.partner_owed(p_partner) then
    raise exception 'partner_repay_too_much' using errcode = '22023';
  end if;
  if p_through_drawer then
    -- เงินสดของวันก่อนถูกนับในรอบเก่าไปแล้ว
    if p_date <> v_today then raise exception 'partner_drawer_today_only' using errcode = '22023'; end if;
    v_ledger := public.partner_move_drawer(v_org, p_store, case when p_kind in ('investment', 'loan') then p_amount else -p_amount end);
  end if;
  insert into public.partner_entries (id, organization_id, store_id, partner_id, group_id, kind, source, amount, entry_date,
                                      description, drawer_ledger_id, created_by)
  values (p_id, v_org, p_store, p_partner, p_id, p_kind, 'money', p_amount, p_date, v_text, v_ledger, auth.uid());
  perform public.partner_log(v_org, p_store, 'entry_added', jsonb_build_object('groupId', p_id, 'source', 'money', 'kind', p_kind,
    'partnerId', p_partner, 'total', p_amount, 'date', p_date, 'description', v_text, 'throughDrawer', p_through_drawer));
  return p_id;
end;
$$;

-- ---------- RPC: หุ้นส่วนออกเงินซื้อของ/จ่ายแทนร้าน (สร้างรายการฝั่งร้านให้ด้วย) ----------
-- p_side = expense: รายจ่ายของร้าน (p_category) · startup: ของชิ้นใหญ่/ตกแต่ง ลงเป็นเงินลงทุนเริ่มต้นในหน้าจุดคุ้มทุน
create or replace function public.partner_record_purchase(
  p_store uuid, p_id uuid, p_side text, p_category uuid, p_description text, p_total numeric, p_shop_amount numeric,
  p_date date, p_life_months int, p_payers jsonb
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.partner_begin(p_store);
  v_cat public.accounting_categories%rowtype;
  v_text text := btrim(coalesce(p_description, ''));
begin
  if p_side is null or p_side not in ('expense', 'startup') or p_total is null or p_total <= 0 or p_total > 1000000000
     or round(p_total, 2) <> p_total or p_date is null or p_date > public.partner_store_today(p_store)
     or char_length(v_text) not between 1 and 200
     or (p_life_months is not null and p_life_months not between 1 and 600) then
    raise exception 'partner_invalid' using errcode = '22023';
  end if;
  if public.partner_is_replay(p_store, p_id, p_date, p_total - coalesce(p_shop_amount, 0)) then return p_id; end if;
  if p_side = 'expense' then
    select * into v_cat from public.accounting_categories where id = p_category and store_id = p_store and type = 'expense';
    if v_cat.id is null then raise exception 'partner_category_invalid' using errcode = '22023'; end if;
    insert into public.transactions (id, organization_id, store_id, type, category_id, category_name, amount, payment_method, note, date, created_by_user_id)
    values (p_id, v_org, p_store, 'expense', v_cat.id, v_cat.name, p_total, 'transfer', v_text, p_date, auth.uid());
  else
    insert into public.store_cost_budgets (id, organization_id, store_id, kind, cost_type, name, amount, useful_life_months)
    values (p_id, v_org, p_store, 'startup', 'other', left(v_text, 80), p_total, p_life_months);
  end if;
  perform public.partner_add_payers(v_org, p_store, p_id, p_side, p_id, p_total, p_shop_amount, p_date, v_text, true, p_payers);
  return p_id;
end;
$$;

-- ---------- RPC: ระบุว่าใครจ่าย ให้รายจ่าย/บิลซื้อ/เงินลงทุนเริ่มต้นที่มีอยู่แล้ว ----------
create or replace function public.partner_tag_existing(p_store uuid, p_id uuid, p_side text, p_target uuid, p_shop_amount numeric, p_payers jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.partner_begin(p_store);
  v_tx public.transactions%rowtype;
  v_budget public.store_cost_budgets%rowtype;
begin
  if p_side = 'expense' then
    select * into v_tx from public.transactions where id = p_target and store_id = p_store for update;
    if v_tx.id is null or v_tx.type <> 'expense' then raise exception 'partner_target_not_found' using errcode = '22023'; end if;
    if public.partner_is_replay(p_store, p_id, v_tx.date, v_tx.amount - coalesce(p_shop_amount, 0)) then return p_id; end if;
    -- จ่ายเงินสดจากลิ้นชัก = ร้านจ่ายเอง ถ้านับเป็นเงินหุ้นส่วนด้วยจะนับสองครั้ง
    if v_tx.payment_method <> 'transfer' then raise exception 'partner_target_cash' using errcode = '22023'; end if;
    if exists (select 1 from public.partner_entries where transaction_id = p_target and voided_at is null) then
      raise exception 'partner_target_tagged' using errcode = '23505';
    end if;
    perform public.partner_add_payers(v_org, p_store, p_id, 'expense', p_target, v_tx.amount, p_shop_amount, v_tx.date,
      coalesce(nullif(btrim(coalesce(v_tx.note, '')), ''), v_tx.category_name), false, p_payers);
  elsif p_side = 'startup' then
    select * into v_budget from public.store_cost_budgets where id = p_target and store_id = p_store and kind = 'startup' for update;
    if v_budget.id is null then raise exception 'partner_target_not_found' using errcode = '22023'; end if;
    if public.partner_is_replay(p_store, p_id, least((v_budget.created_at at time zone 'Asia/Bangkok')::date, public.partner_store_today(p_store)),
                                v_budget.amount - coalesce(p_shop_amount, 0)) then return p_id; end if;
    if exists (select 1 from public.partner_entries where budget_id = p_target and voided_at is null) then
      raise exception 'partner_target_tagged' using errcode = '23505';
    end if;
    perform public.partner_add_payers(v_org, p_store, p_id, 'startup', p_target, v_budget.amount, p_shop_amount,
      least((v_budget.created_at at time zone 'Asia/Bangkok')::date, public.partner_store_today(p_store)), v_budget.name, false, p_payers);
  else
    raise exception 'partner_invalid' using errcode = '22023';
  end if;
  return p_id;
end;
$$;

-- ---------- RPC: ยกเลิก (ทั้งชุดที่บันทึกพร้อมกัน เพราะยกเลิกคนเดียวยอดบิลจะไม่ครบ) ----------
-- p_remove_shop_side = true: ลงผิดทั้งรายการ ลบรายจ่าย/เงินลงทุนฝั่งร้านที่สร้างพร้อมกันด้วย · false: ผิดแค่คนจ่าย
create or replace function public.partner_void(p_store uuid, p_group uuid, p_reason text, p_remove_shop_side boolean)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.partner_begin(p_store);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_e public.partner_entries%rowtype;
  v_partner uuid;
  v_ledger record;
  v_opened timestamptz;
  v_n int;
begin
  if char_length(v_reason) not between 1 and 200 then raise exception 'partner_reason_required' using errcode = '22023'; end if;
  select * into v_e from public.partner_entries where group_id = p_group and store_id = p_store and voided_at is null order by id limit 1;
  if v_e.id is null then raise exception 'partner_entry_not_found' using errcode = '22023'; end if;

  update public.partner_entries set voided_at = now(), voided_by = auth.uid(), void_reason = v_reason
   where group_id = p_group and store_id = p_store and voided_at is null;
  get diagnostics v_n = row_count;
  -- ร้านจ่ายคืนไปแล้ว: ต้องยกเลิกรายการจ่ายคืนก่อน ไม่อย่างนั้นร้านจ่ายคืนเกินที่ยืม
  for v_partner in select partner_id from public.partner_entries where group_id = p_group and kind = 'loan' loop
    if public.partner_owed(v_partner) < 0 then raise exception 'partner_loan_repaid' using errcode = '22023'; end if;
  end loop;

  -- เงินสดในลิ้นชัก: กลับรายการเฉพาะเมื่อยังอยู่ในรอบเดียวกัน (รอบที่ปิดแล้วนับเงินจริงไปแล้ว)
  if v_e.drawer_ledger_id is not null then
    select amount, created_at into v_ledger from public.cash_ledger_entries where id = v_e.drawer_ledger_id;
    select opened_at into v_opened from public.cash_sessions where store_id = p_store and status = 'open' order by opened_at desc limit 1;
    if v_ledger.created_at >= v_opened then
      perform public.partner_move_drawer(v_org, p_store, case when v_e.kind in ('investment', 'loan') then -v_e.amount else v_e.amount end);
    end if;
  end if;

  if coalesce(p_remove_shop_side, false) then
    if not v_e.created_shop_side then raise exception 'partner_shop_side_not_ours' using errcode = '22023'; end if;
    delete from public.transactions where id = v_e.transaction_id and store_id = p_store;
    delete from public.store_cost_budgets where id = v_e.budget_id and store_id = p_store;
  end if;
  perform public.partner_log(v_org, p_store, 'entry_voided', jsonb_build_object('groupId', p_group, 'description', v_e.description,
    'reason', v_reason, 'count', v_n, 'removedShopSide', coalesce(p_remove_shop_side, false)));
  return v_n;
end;
$$;

-- ---------- ยอดรวมต่อคน (อ่านผ่าน RLS) ----------
create or replace function public.partner_totals(p_store uuid)
returns table (partner_id uuid, invested numeric, withdrawn numeric, lent numeric, repaid numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  select e.partner_id,
         coalesce(sum(e.amount) filter (where e.kind = 'investment'), 0),
         coalesce(sum(e.amount) filter (where e.kind = 'withdrawal'), 0),
         coalesce(sum(e.amount) filter (where e.kind = 'loan'), 0),
         coalesce(sum(e.amount) filter (where e.kind = 'repayment'), 0)
    from public.partner_entries e where e.store_id = p_store and e.voided_at is null group by e.partner_id;
$$;

-- ---------- รายการฝั่งร้านที่ผูกไว้ เปลี่ยนยอด/ลบโดยไม่ผ่านสมุดหุ้นส่วนไม่ได้ ----------
create or replace function public.partner_guard_transaction()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.partner_entries where transaction_id = old.id and voided_at is null) then
    raise exception 'partner_linked_transaction' using errcode = '23503';
  end if;
  return new;
end;
$$;
drop trigger if exists transactions_partner_guard on public.transactions;
create trigger transactions_partner_guard before update on public.transactions for each row
  when (old.amount is distinct from new.amount or old.type is distinct from new.type
        or old.payment_method is distinct from new.payment_method or old.store_id is distinct from new.store_id)
  execute function public.partner_guard_transaction();

/* security invoker: current_user บอกว่าเป็นคนกดลบเอง หรือระบบ (ลบร้าน/ฟังก์ชันภายใน) */
create or replace function public.partner_on_transaction_delete()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon') then
    if public.partner_transaction_linked(old.id) then
      raise exception 'partner_linked_transaction' using errcode = '23503';
    end if;
  elsif exists (select 1 from public.organizations where id = old.organization_id) and exists (select 1 from public.stores where id = old.store_id) then
    -- กำลังลบทั้งร้าน: ไม่ต้องยกเลิก แถวจะหายไปพร้อมร้านเอง
    update public.partner_entries set voided_at = now(), void_reason = 'รายการบัญชีถูกลบ'
     where transaction_id = old.id and voided_at is null;
  end if;
  return old;
end;
$$;
/* บอกแค่ว่าผูกอยู่หรือไม่ (คนที่ดูสมุดไม่ได้ก็ต้องลบไม่ได้) */
create or replace function public.partner_transaction_linked(p_transaction uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.partner_entries e where e.transaction_id = p_transaction and e.voided_at is null
                   and (auth.uid() is null or e.store_id in (select public.auth_user_store_ids())));
$$;
drop trigger if exists transactions_partner_delete on public.transactions;
create trigger transactions_partner_delete before delete on public.transactions for each row
  execute function public.partner_on_transaction_delete();

-- ยกเลิกบิลซื้อ = ของคืน เงินคืนคนจ่าย → เงินลงทุนของบิลนั้นยกเลิกตาม (บิลไม่อนุมัติ: เงินออกไปแล้วจริง จึงคงไว้)
create or replace function public.partner_on_bill_void()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  update public.partner_entries e set voided_at = now(), voided_by = auth.uid(), void_reason = 'บิลซื้อถูกยกเลิก'
    from public.purchase_bill_payments p
   where p.bill_id = new.id and p.kind = 'payment' and e.transaction_id = p.transaction_id and e.voided_at is null;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform public.partner_log(new.organization_id, new.store_id, 'entry_voided', jsonb_build_object('billId', new.id,
      'description', concat_ws(' ', 'บิล', coalesce(new.supplier_name, new.bill_no), to_char(new.total, 'FM999,999,999,990.00')), 'reason', 'บิลซื้อถูกยกเลิก', 'count', v_n));
  end if;
  return new;
end;
$$;
drop trigger if exists purchase_bills_partner_void on public.purchase_bills;
create trigger purchase_bills_partner_void after update of status on public.purchase_bills for each row
  when (new.status = 'voided' and old.status is distinct from 'voided') execute function public.partner_on_bill_void();

-- ---------- สิทธิ์เรียก ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('partner_begin', 'partner_store_today', 'partner_log', 'partner_move_drawer',
              'partner_owed', 'partner_add_payers', 'partner_is_replay', 'partner_save', 'partner_set_shares', 'partner_record_money',
              'partner_record_purchase', 'partner_tag_existing', 'partner_void', 'partner_totals', 'partner_guard_transaction',
              'partner_on_transaction_delete', 'partner_transaction_linked', 'partner_on_bill_void') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.name in ('partner_save', 'partner_set_shares', 'partner_record_money', 'partner_record_purchase', 'partner_tag_existing',
                  'partner_void', 'partner_totals', 'partner_transaction_linked') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
