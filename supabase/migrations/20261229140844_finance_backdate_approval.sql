-- Manual income/expense: today only; prior calendar dates require owner/admin approval.
-- Automatic POS, payroll and purchasing posting remain on their existing trusted paths.
create table public.finance_backdate_requests (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  requested_by uuid not null,
  type text not null check (type in ('income','expense')),
  category_id uuid not null references public.accounting_categories(id) on delete restrict,
  category_name text not null,
  amount numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  payment_method text not null check (payment_method in ('cash','transfer')),
  note text check (char_length(note) <= 200),
  date date not null,
  reason text not null check (char_length(btrim(reason)) between 1 and 200),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  cash_effect text check (cash_effect in ('current','historical')),
  posted_transaction_id uuid constraint finance_backdate_posted_transaction_fk references public.transactions(id),
  constraint finance_backdate_posted_guard check ((status='approved' and posted_transaction_id is not null and posted_transaction_id=id) or (status<>'approved' and posted_transaction_id is null)),
  constraint finance_backdate_cash_effect_guard check ((status='approved' and payment_method='cash' and cash_effect is not null) or ((status<>'approved' or payment_method<>'cash') and cash_effect is null)),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 200),
  created_at timestamptz not null default now()
);
create index finance_backdate_store_status on public.finance_backdate_requests(store_id,status,created_at desc);
alter table public.finance_backdate_requests enable row level security;
revoke all on public.finance_backdate_requests from public,anon,authenticated;
grant select on public.finance_backdate_requests to service_role;

-- Restrictive policy prevents bypass through the ordinary authenticated transactions insert.
-- Internal existing SECURITY DEFINER/service posting paths are not affected.
create policy transactions_manual_date_limit on public.transactions as restrictive for insert to authenticated
with check (
  type not in ('income','expense') or exists (
    select 1 from public.stores s where s.id=transactions.store_id and s.organization_id=transactions.organization_id
      and transactions.date = (now() at time zone coalesce(s.timezone,'Asia/Bangkok'))::date
  )
);

-- Do not allow an authenticated direct update to change a current entry into
-- a backdated one, while preserving trusted internal paths and non-date updates.
create or replace function public.guard_manual_finance_date_update()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if current_user='authenticated' and new.type in ('income','expense')
     and (new.date is distinct from old.date or new.store_id is distinct from old.store_id
          or new.organization_id is distinct from old.organization_id or new.type is distinct from old.type)
     and not exists (select 1 from public.stores s where s.id=new.store_id and s.organization_id=new.organization_id
       and new.date=(now() at time zone coalesce(s.timezone,'Asia/Bangkok'))::date) then
    raise exception 'finance_date_update_requires_approval' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_manual_finance_date_update() from public,anon,authenticated;
create trigger transactions_manual_date_update before update on public.transactions
  for each row execute function public.guard_manual_finance_date_update();

create or replace function public.request_finance_backdate(
  p_org uuid,p_store uuid,p_actor uuid,p_id uuid,p_type text,p_category uuid,p_amount numeric,
  p_payment text,p_note text,p_date date,p_reason text
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_today date;
  v_cat public.accounting_categories%rowtype;
  v_existing public.finance_backdate_requests%rowtype;
begin
  if not coalesce(public.user_has_permission_in_store(p_actor,p_org,p_store,'cashflow.record'),false) then
    raise exception 'finance_forbidden' using errcode='42501';
  end if;
  select (now() at time zone coalesce(s.timezone,'Asia/Bangkok'))::date into v_today
  from public.stores s where s.id=p_store and s.organization_id=p_org and s.is_active;
  if not found or p_id is null or p_date is null or p_date >= v_today or
     p_type is null or p_type not in ('income','expense') or p_amount is null or
     p_amount <= 0 or p_amount > 10000000 or round(p_amount,2)<>p_amount or
     p_payment is null or p_payment not in ('cash','transfer') or
     char_length(coalesce(p_note,''))>200 or
     char_length(btrim(coalesce(p_reason,''))) not between 1 and 200 then
    raise exception 'finance_invalid_request' using errcode='22023';
  end if;
  select * into v_cat from public.accounting_categories c
    where c.id=p_category and c.store_id=p_store and c.organization_id=p_org and c.type=p_type;
  if not found then raise exception 'finance_category_invalid' using errcode='22023'; end if;
  if p_type='expense' and (v_cat.cost_type='rent' or v_cat.name like '%ค่าเช่า%' or coalesce(p_note,'') like '%ค่าเช่า%')
     and not exists(select 1 from public.memberships m where m.user_id=p_actor and m.organization_id=p_org
       and (m.store_id is null or m.store_id=p_store) and m.joined_at is not null and m.role in ('owner','admin','super_admin')) then
    raise exception 'finance_forbidden' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('finance-backdate:'||p_id::text,0));
  select * into v_existing from public.finance_backdate_requests where id=p_id;
  if found then
    if v_existing.store_id<>p_store or v_existing.organization_id<>p_org or v_existing.requested_by<>p_actor or
       v_existing.type<>p_type or v_existing.category_id<>p_category or v_existing.amount<>p_amount or
       v_existing.payment_method<>p_payment or coalesce(v_existing.note,'')<>coalesce(p_note,'') or
       v_existing.date<>p_date or v_existing.reason<>btrim(p_reason) then
      raise exception 'finance_request_conflict' using errcode='23505';
    end if;
    return v_existing.status;
  end if;
  if exists(select 1 from public.transactions where id=p_id) then
    raise exception 'finance_request_conflict' using errcode='23505';
  end if;
  insert into public.finance_backdate_requests(id,organization_id,store_id,requested_by,type,category_id,category_name,amount,payment_method,note,date,reason)
    values(p_id,p_org,p_store,p_actor,p_type,p_category,v_cat.name,p_amount,p_payment,nullif(p_note,''),p_date,btrim(p_reason));
  return 'pending';
end;
$$;

create or replace function public.decide_finance_backdate(p_org uuid,p_store uuid,p_actor uuid,p_id uuid,p_decision text,p_note text,p_cash_effect text)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r public.finance_backdate_requests%rowtype;
  v_cat public.accounting_categories%rowtype;
  v_balance numeric;
begin
  if not coalesce(public.user_has_permission_in_store(p_actor,p_org,p_store,'cashflow.manage'),false)
     or coalesce((select m.role from public.memberships m where m.user_id=p_actor and m.organization_id=p_org
       and (m.store_id is null or m.store_id=p_store) and m.joined_at is not null
       order by case when m.store_id=p_store then 0 else 1 end limit 1),'') not in ('owner','admin') then
    raise exception 'finance_forbidden' using errcode='42501';
  end if;
  if p_decision is null or p_decision not in ('approve','reject') or char_length(coalesce(p_note,''))>200 then
    raise exception 'finance_invalid_decision' using errcode='22023';
  end if;
  select * into r from public.finance_backdate_requests
    where id=p_id and organization_id=p_org and store_id=p_store for update;
  if not found then raise exception 'finance_request_not_found' using errcode='22023'; end if;
  if p_decision='approve' and r.payment_method='cash' then
    if p_cash_effect is null or p_cash_effect not in ('current','historical') then raise exception 'finance_cash_effect_required' using errcode='22023'; end if;
  elsif p_cash_effect is not null then raise exception 'finance_invalid_decision' using errcode='22023'; end if;
  if r.status<>'pending' then
    if (p_decision='approve' and r.status='approved' and r.cash_effect is not distinct from p_cash_effect) or (p_decision='reject' and r.status='rejected') then return r.status; end if;
    raise exception 'finance_request_decided' using errcode='22023';
  end if;
  if p_decision='approve' then
    if not exists(select 1 from public.stores s where s.id=p_store and s.organization_id=p_org and s.is_active) then raise exception 'finance_forbidden' using errcode='42501'; end if;
    select * into v_cat from public.accounting_categories c where c.id=r.category_id and c.store_id=p_store and c.organization_id=p_org and c.type=r.type;
    if not found then raise exception 'finance_category_invalid' using errcode='22023'; end if;
    -- Same ID as the immutable request. The ledger and status are committed atomically.
    -- Share the existing POS/session and purchasing cash-ledger lock keys.
    perform pg_advisory_xact_lock(hashtextextended(p_store::text,0));
    perform pg_advisory_xact_lock(hashtext('cash_ledger:'||p_store::text));
    insert into public.transactions(id,organization_id,store_id,type,category_id,category_name,amount,payment_method,note,date,created_by_user_id)
      values(r.id,p_org,p_store,r.type,r.category_id,v_cat.name,r.amount,r.payment_method,r.note,r.date,r.requested_by);
    -- Historical cash was already physically settled before today's drawer; record the accounting date only.
    if r.payment_method='cash' and p_cash_effect='current' then
      select balance_after into v_balance from public.cash_ledger_entries where store_id=p_store and organization_id=p_org
        order by created_at desc,id desc limit 1;
      insert into public.cash_ledger_entries(organization_id,store_id,type,amount,balance_after,transaction_id,created_by_user_id)
        values(p_org,p_store,r.type,r.amount,coalesce(v_balance,0)+case when r.type='expense' then -r.amount else r.amount end,r.id,p_actor);
    end if;
  end if;
  update public.finance_backdate_requests set status=case when p_decision='approve' then 'approved' else 'rejected' end,
    posted_transaction_id=case when p_decision='approve' then r.id else null end, cash_effect=p_cash_effect,decided_by=p_actor,decided_at=now(),decision_note=nullif(btrim(coalesce(p_note,'')),'') where id=r.id;
  return case when p_decision='approve' then 'approved' else 'rejected' end;
end;
$$;
revoke all on function public.request_finance_backdate(uuid,uuid,uuid,uuid,text,uuid,numeric,text,text,date,text) from public,anon,authenticated;
grant execute on function public.request_finance_backdate(uuid,uuid,uuid,uuid,text,uuid,numeric,text,text,date,text) to service_role;
revoke all on function public.decide_finance_backdate(uuid,uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.decide_finance_backdate(uuid,uuid,uuid,uuid,text,text,text) to service_role;
