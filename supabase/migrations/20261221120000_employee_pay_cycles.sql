-- รอบเงินเดือนรายคน (เช่น นาย A รอบ 6–5, นาย B รอบ 9–8 ในสาขาเดียวกัน)
-- แผน: Plan/Per-Employee Pay Cycle Plan v1.html
--
-- 1) ประวัติรอบเงินเดือนของพนักงานแบบมีวันที่มีผล (ไม่มีแถว = ใช้รอบของร้าน)
-- 2) payroll_periods: สาขาเดียวมีงวดที่วันเริ่มตรงกันได้ถ้าวันจบต่างกัน (งวดเชื่อมตอนเปลี่ยนรอบ)
--    unique (store_id, period_start) → unique (store_id, period_start, period_end)
-- 3) RPC ปิดงวด v2 (ระบุงวดด้วยวันเริ่ม+วันจบ, เลขสลิปส่งมาจาก server) · ตัวเดิมเรียก v2 ต่อ (โค้ดเก่ายังทำงาน)
-- ทั้งหมด additive: ไม่มีใครตั้งรอบรายคน = พฤติกรรมเดิมทุกอย่าง

-- ---------------------------------------------------------------------------
-- 1) ประวัติรอบเงินเดือนรายคน
-- ---------------------------------------------------------------------------
create table if not exists employee_pay_cycle_history (
  id              uuid primary key default uuid_generate_v4(),
  organization_id uuid not null references organizations(id) on delete cascade,
  store_id        uuid not null references stores(id) on delete cascade,
  user_id         uuid not null,
  -- null = กลับไปใช้รอบของร้าน
  start_day       int check (start_day between 1 and 28),
  -- 0 = วันสุดท้ายของเดือน · null = ค่าเริ่มต้น (วันจบรอบ) หรือวันจ่ายของร้านเมื่อ start_day เป็น null
  pay_day         int check (pay_day between 0 and 31),
  effective_from  date not null,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (store_id, user_id, effective_from)
);
create index if not exists employee_pay_cycle_history_lookup_idx
  on employee_pay_cycle_history(store_id, user_id, effective_from);

alter table employee_pay_cycle_history enable row level security;
drop policy if exists "employee_pay_cycle_history: own or attendance manager read" on employee_pay_cycle_history;
create policy "employee_pay_cycle_history: own or attendance manager read"
  on employee_pay_cycle_history for select
  using (
    user_id = auth.uid()
    or auth_user_has_permission(organization_id, store_id, 'attendance.manage')
  );
-- เขียนผ่าน service client หลังตรวจสิทธิ์ใน server action เท่านั้น (ไม่มี policy เขียน)

-- ---------------------------------------------------------------------------
-- 2) payroll_periods: unique ตามวันเริ่ม+วันจบ
-- ---------------------------------------------------------------------------
do $$
declare
  v_name text;
begin
  select c.conname into v_name
    from pg_constraint c
   where c.conrelid = 'public.payroll_periods'::regclass
     and c.contype = 'u'
     and (select array_agg(a.attname::text order by a.attname)
            from unnest(c.conkey) k
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) = array['period_start', 'store_id'];
  if v_name is not null then
    execute format('alter table public.payroll_periods drop constraint %I', v_name);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.payroll_periods'::regclass
       and conname = 'payroll_periods_store_start_end_key'
  ) then
    alter table public.payroll_periods
      add constraint payroll_periods_store_start_end_key unique (store_id, period_start, period_end);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3) RPC ปิดงวด v2 — ธุรกรรมเดียว + ล็อกต่อสาขา/งวด (วันเริ่ม+วันจบ)
--    สลิปเฉพาะคนในกลุ่มรอบที่ server ส่งมา · ปิดแล้ว = ไม่ทำซ้ำ · เปิดแก้แล้วปิดใหม่ = revision+1
-- ---------------------------------------------------------------------------
create or replace function public.close_payroll_period_snapshot_v2(
  p_organization_id uuid,
  p_store_id uuid,
  p_period_start date,
  p_period_end date,
  p_pay_date date,
  p_closed_by uuid,
  p_slips jsonb,
  p_doc_ym text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing payroll_periods%rowtype;
  v_found boolean;
  v_revision int;
  v_period_id uuid;
  v_total numeric;
  v_count int;
  v_ym text := coalesce(nullif(p_doc_ym, ''), to_char(p_period_end, 'YYYYMM'));
begin
  perform pg_advisory_xact_lock(hashtext('payroll_close:' || p_store_id::text || ':' || p_period_start::text || ':' || p_period_end::text));

  select * into v_existing from payroll_periods
   where store_id = p_store_id and period_start = p_period_start and period_end = p_period_end
   for update;
  v_found := found;
  if v_found and v_existing.status = 'closed' then
    return jsonb_build_object('status', 'already_closed', 'period_id', v_existing.id, 'revision', v_existing.revision);
  end if;
  v_revision := case when v_found then v_existing.revision + 1 else 1 end;

  select coalesce(round(sum((s->>'net_pay')::numeric), 2), 0), count(*)
    into v_total, v_count
    from jsonb_array_elements(coalesce(p_slips, '[]'::jsonb)) s;

  insert into payroll_periods (
    organization_id, store_id, period_start, period_end, pay_date, status, revision,
    closed_at, closed_by, total_net_pay, employee_count
  ) values (
    p_organization_id, p_store_id, p_period_start, p_period_end, p_pay_date, 'closed', v_revision,
    now(), p_closed_by, v_total, v_count
  )
  on conflict (store_id, period_start, period_end) do update
    set pay_date = excluded.pay_date,
        status = 'closed',
        revision = excluded.revision,
        closed_at = excluded.closed_at,
        closed_by = excluded.closed_by,
        total_net_pay = excluded.total_net_pay,
        employee_count = excluded.employee_count
  returning id into v_period_id;

  update payslips set superseded_at = now()
   where period_id = v_period_id and superseded_at is null;

  insert into payslips (organization_id, store_id, period_id, user_id, revision, doc_no, net_pay, data, visible_from)
  select p_organization_id, p_store_id, v_period_id, (s->>'user_id')::uuid, v_revision,
         'PS-' || v_ym || '-' || upper(substr(replace(s->>'user_id', '-', ''), 1, 8))
           || case when v_revision > 1 then '-R' || v_revision else '' end,
         (s->>'net_pay')::numeric, s->'data', p_pay_date
    from jsonb_array_elements(coalesce(p_slips, '[]'::jsonb)) s;

  return jsonb_build_object('status', 'closed', 'period_id', v_period_id, 'revision', v_revision,
                            'total', v_total, 'count', v_count);
end;
$$;

revoke all on function public.close_payroll_period_snapshot_v2(uuid, uuid, date, date, date, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.close_payroll_period_snapshot_v2(uuid, uuid, date, date, date, uuid, jsonb, text) to service_role;

-- ตัวเดิม: unique (store_id, period_start) ไม่มีแล้ว → ส่งต่อให้ v2 (โค้ดเวอร์ชันก่อนหน้ายังปิดงวดได้ระหว่าง deploy)
create or replace function public.close_payroll_period_snapshot(
  p_organization_id uuid,
  p_store_id uuid,
  p_period_start date,
  p_period_end date,
  p_pay_date date,
  p_closed_by uuid,
  p_slips jsonb
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select public.close_payroll_period_snapshot_v2(
    p_organization_id, p_store_id, p_period_start, p_period_end, p_pay_date, p_closed_by, p_slips,
    to_char(p_period_end, 'YYYYMM')
  );
$$;

revoke all on function public.close_payroll_period_snapshot(uuid, uuid, date, date, date, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.close_payroll_period_snapshot(uuid, uuid, date, date, date, uuid, jsonb) to service_role;
