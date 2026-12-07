-- วันทำงานแบบมีวันที่มีผล + สลับวันหยุดเฉพาะสัปดาห์
-- แผน: Plan/Employee Working Days Effective Date Plan v2.html
--
-- เดิม employee_profiles.working_days / store_hr_settings.working_days เก็บชุดเดียว ไม่มีวันที่มีผล
-- ⇒ แก้วันหยุดแล้วปฏิทิน/เงินเดือนงวดที่ยังไม่ปิดถูกคิดใหม่ย้อนหลังทั้งงวด
-- ใหม่: เก็บประวัติพร้อม effective_from (แบบเดียวกับ employee_pay_rates) และการสลับรายวัน
-- คอลัมน์ working_days เดิมยังอัปเดตเป็นชุดล่าสุด (ใช้เมื่อไม่มีประวัติ + ย้อนโค้ดได้)

-- ---------------------------------------------------------------------------
-- 1) ประวัติวันทำงานของพนักงาน
-- ---------------------------------------------------------------------------
create table if not exists employee_working_day_history (
  id              uuid primary key default uuid_generate_v4(),
  organization_id uuid not null references organizations(id) on delete cascade,
  store_id        uuid not null references stores(id) on delete cascade,
  user_id         uuid not null,
  -- ว่าง {} = ใช้วันเปิดทำการของร้าน (ความหมายเดียวกับ employee_profiles.working_days)
  working_days    int[] not null default '{}',
  effective_from  date not null,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (store_id, user_id, effective_from),
  check (working_days <@ array[0,1,2,3,4,5,6])
);
create index if not exists employee_working_day_history_lookup_idx
  on employee_working_day_history(store_id, user_id, effective_from);

alter table employee_working_day_history enable row level security;
drop policy if exists "employee_working_day_history: own row or attendance manager can read" on employee_working_day_history;
create policy "employee_working_day_history: own row or attendance manager can read"
  on employee_working_day_history for select
  using (
    user_id = auth.uid()
    or auth_user_has_permission(organization_id, store_id, 'attendance.manage')
  );
-- เขียนผ่าน service client หลังตรวจสิทธิ์ใน server action เท่านั้น (ไม่มี policy เขียน)

-- ---------------------------------------------------------------------------
-- 2) ประวัติวันเปิดทำการของร้าน
-- ---------------------------------------------------------------------------
create table if not exists store_working_day_history (
  id              uuid primary key default uuid_generate_v4(),
  organization_id uuid not null references organizations(id) on delete cascade,
  store_id        uuid not null references stores(id) on delete cascade,
  working_days    int[] not null,
  effective_from  date not null,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (store_id, effective_from),
  check (working_days <@ array[0,1,2,3,4,5,6])
);
create index if not exists store_working_day_history_lookup_idx
  on store_working_day_history(store_id, effective_from);

alter table store_working_day_history enable row level security;
drop policy if exists "store_working_day_history: store member can read" on store_working_day_history;
create policy "store_working_day_history: store member can read"
  on store_working_day_history for select
  using (store_id in (select auth_user_store_ids()));

-- ---------------------------------------------------------------------------
-- 3) สลับวันหยุดรายวัน (1 การสลับ = 2 แถว swap_group เดียวกัน)
-- ---------------------------------------------------------------------------
create table if not exists employee_day_overrides (
  id              uuid primary key default uuid_generate_v4(),
  organization_id uuid not null references organizations(id) on delete cascade,
  store_id        uuid not null references stores(id) on delete cascade,
  user_id         uuid not null,
  date            date not null,
  kind            text not null check (kind in ('off','work')),
  swap_group      uuid not null,
  note            text check (note is null or char_length(note) <= 200),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (store_id, user_id, date)
);
create index if not exists employee_day_overrides_lookup_idx on employee_day_overrides(store_id, user_id, date);
create index if not exists employee_day_overrides_group_idx on employee_day_overrides(swap_group);

alter table employee_day_overrides enable row level security;
drop policy if exists "employee_day_overrides: own row or attendance manager can read" on employee_day_overrides;
create policy "employee_day_overrides: own row or attendance manager can read"
  on employee_day_overrides for select
  using (
    user_id = auth.uid()
    or auth_user_has_permission(organization_id, store_id, 'attendance.manage')
  );

-- ---------------------------------------------------------------------------
-- 4) เติมข้อมูลเดิม: ตารางปัจจุบันมีผลตั้งแต่ 2000-01-01 ⇒ วันที่ผ่านมาคิดเหมือนเดิมทุกประการ
--    รันซ้ำได้ (on conflict do nothing)
-- ---------------------------------------------------------------------------
insert into employee_working_day_history (organization_id, store_id, user_id, working_days, effective_from)
select organization_id, store_id, user_id, coalesce(working_days, '{}'), date '2000-01-01'
from employee_profiles
on conflict (store_id, user_id, effective_from) do nothing;

insert into store_working_day_history (organization_id, store_id, working_days, effective_from)
select organization_id, store_id, coalesce(working_days, '{0,1,2,3,4,5,6}'), date '2000-01-01'
from store_hr_settings
on conflict (store_id, effective_from) do nothing;
