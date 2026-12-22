-- คำขอลา (หน้ารออนุมัติ A2)
--
-- เดิม: ผู้จัดการเพิ่มวันลาให้พนักงานเอง (payroll_adjustments type 'leave' วันละแถว)
-- ใหม่: พนักงานยื่นคำขอเป็นช่วงวัน → ผู้จัดการอนุมัติ → ระบบเพิ่มแถว leave ให้ครบทุกวันในช่วง
--   กติกาค่าแรงไม่เปลี่ยน (ใช้แถว leave แบบเดิม)
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null,
  employee_name text not null,
  leave_type text not null check (leave_type in ('sick', 'personal', 'vacation')),
  date_from date not null,
  date_to date not null,
  reason text,
  image_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by_user_id uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leave_requests_range check (date_to >= date_from and date_to <= date_from + 30)
);

create index if not exists leave_requests_store_status_idx
  on public.leave_requests (store_id, status, created_at desc);
create index if not exists leave_requests_user_idx
  on public.leave_requests (user_id, store_id, date_from);

alter table public.leave_requests enable row level security;

-- เห็นเฉพาะคำขอของตัวเอง หรือผู้ที่มีสิทธิ์จัดการเวลาทำงานของสาขานั้น (มีเหตุผลการป่วย/ใบรับรองแพทย์)
drop policy if exists leave_requests_select on public.leave_requests;
create policy leave_requests_select on public.leave_requests
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.auth_user_has_permission(organization_id, store_id, 'attendance.manage')
  );
-- เขียนผ่าน RPC ด้านล่างเท่านั้น
revoke all on table public.leave_requests from anon;
revoke insert, update, delete, truncate on table public.leave_requests from authenticated;

-- bucket ส่วนตัว (ไม่มี storage policy = อ่าน/เขียนผ่าน service client ฝั่งเซิร์ฟเวอร์เท่านั้น)
insert into storage.buckets (id, name, public)
values ('leave-evidence', 'leave-evidence', false)
on conflict (id) do nothing;

-- ช่วงวันนี้แตะงวดเงินเดือนที่ปิดแล้วของพนักงานคนนี้หรือไม่ (นับเฉพาะงวดที่เขามีสลิป — แบบเดียวกับสลับวันหยุด)
create or replace function public.leave_range_in_closed_payroll(
  p_store_id uuid, p_user_id uuid, p_from date, p_to date
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.payroll_periods p
      join public.payslips s on s.period_id = p.id and s.user_id = p_user_id and s.superseded_at is null
     where p.store_id = p_store_id and p.status = 'closed'
       and p.period_start <= p_to and p.period_end >= p_from
  );
$$;
revoke all on function public.leave_range_in_closed_payroll(uuid, uuid, date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- พนักงานยื่นคำขอลา
-- ---------------------------------------------------------------------------
create or replace function public.request_leave(
  p_store_id uuid,
  p_type text,
  p_from date,
  p_to date,
  p_reason text,
  p_image_path text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_tz text;
  v_today date;
  v_name text;
  v_id uuid;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  select organization_id, coalesce(timezone, 'Asia/Bangkok') into v_org, v_tz from public.stores where id = p_store_id;
  if v_org is null then raise exception 'ไม่พบร้าน'; end if;
  if not public.auth_user_has_permission(v_org, p_store_id, 'attendance.clock') then
    raise exception 'ไม่มีสิทธิ์ขอลาในสาขานี้';
  end if;
  if p_type is null or p_type not in ('sick', 'personal', 'vacation') then raise exception 'เลือกประเภทการลา'; end if;
  if p_from is null or p_to is null then raise exception 'เลือกวันที่ลาให้ครบ'; end if;
  if p_to < p_from then raise exception 'วันสุดท้ายต้องไม่ก่อนวันแรก'; end if;
  if p_to > p_from + 30 then raise exception 'ลาได้ครั้งละไม่เกิน 31 วัน'; end if;
  v_today := (now() at time zone v_tz)::date;
  if p_from < v_today - 31 then raise exception 'ขอลาย้อนหลังได้ไม่เกิน 31 วัน'; end if;
  if p_to > v_today + 366 then raise exception 'ขอลาล่วงหน้าได้ไม่เกิน 1 ปี'; end if;
  -- รูปต้องเป็นไฟล์ในโฟลเดอร์ของผู้ขอเอง (RPC นี้เรียกตรงได้ — กันชี้ไปรูปของคนอื่น)
  if p_image_path is not null
     and p_image_path !~ ('^' || v_org::text || '/' || p_store_id::text || '/' || v_uid::text || '/[0-9a-f-]{36}\.jpg$') then
    raise exception 'รูปแนบไม่ถูกต้อง';
  end if;

  -- กันกดส่งซ้ำพร้อมกัน: ตรวจวันทับกับ insert ต้องเป็นลำดับเดียว
  perform pg_advisory_xact_lock(hashtextextended('leave_request:' || p_store_id::text || ':' || v_uid::text, 0));
  if exists (
    select 1 from public.leave_requests
     where store_id = p_store_id and user_id = v_uid and status = 'pending'
       and date_from <= p_to and date_to >= p_from
  ) then raise exception 'มีคำขอลาของวันเหล่านี้รออนุมัติอยู่แล้ว'; end if;
  if exists (
    select 1 from public.payroll_adjustments
     where store_id = p_store_id and user_id = v_uid and type = 'leave' and date between p_from and p_to
  ) then raise exception 'มีวันลาในช่วงนี้อยู่แล้ว — เลือกวันที่ไม่ทับกัน'; end if;
  if public.leave_range_in_closed_payroll(p_store_id, v_uid, p_from, p_to) then
    raise exception 'ช่วงนี้อยู่ในงวดเงินเดือนที่ปิดแล้ว — ติดต่อผู้จัดการ';
  end if;

  v_name := coalesce(
    (select nullif(btrim(display_name), '') from public.employee_profiles where store_id = p_store_id and user_id = v_uid limit 1),
    (select employee_name from public.attendance_records where store_id = p_store_id and user_id = v_uid order by created_at desc limit 1),
    (select email from auth.users where id = v_uid),
    v_uid::text
  );
  insert into public.leave_requests (organization_id, store_id, user_id, employee_name, leave_type, date_from, date_to, reason, image_path)
  values (v_org, p_store_id, v_uid, v_name, p_type, p_from, p_to, nullif(left(btrim(coalesce(p_reason, '')), 200), ''), p_image_path)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- ผู้จัดการอนุมัติ / ปฏิเสธ (พนักงานยกเลิกคำขอของตัวเองได้ด้วย p_action = 'cancel')
-- ---------------------------------------------------------------------------
create or replace function public.decide_leave_request(
  p_request_id uuid,
  p_action text,
  p_note text
) returns public.leave_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.leave_requests%rowtype;
  v_label text;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  if p_action is null or p_action not in ('approve', 'reject', 'cancel') then raise exception 'คำสั่งไม่ถูกต้อง'; end if;
  select * into v_req from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'ไม่พบคำขอ'; end if;

  -- ตรวจสิทธิ์ก่อนบอกสถานะ (ไม่ให้คนนอกรู้ว่าคำขอนี้มีอยู่/ตัดสินแล้ว)
  if p_action = 'cancel' then
    if v_req.user_id <> v_uid then raise exception 'ยกเลิกได้เฉพาะคำขอของตัวเอง'; end if;
  elsif not public.auth_user_has_permission(v_req.organization_id, v_req.store_id, 'attendance.manage') then
    raise exception 'ไม่มีสิทธิ์อนุมัติการลา';
  elsif v_req.user_id = v_uid then
    raise exception 'อนุมัติหรือปฏิเสธคำขอลาของตัวเองไม่ได้ ให้ผู้อนุมัติคนอื่นกด';
  end if;
  if v_req.status <> 'pending' then raise exception 'คำขอนี้ถูกดำเนินการไปแล้ว'; end if;

  if p_action = 'approve' then
    if public.leave_range_in_closed_payroll(v_req.store_id, v_req.user_id, v_req.date_from, v_req.date_to) then
      raise exception 'ช่วงนี้อยู่ในงวดเงินเดือนที่ปิดแล้ว — เปิดงวดแก้ไขก่อน หรือปฏิเสธคำขอนี้';
    end if;
    v_label := case v_req.leave_type when 'sick' then 'ลาป่วย' when 'personal' then 'ลากิจ' else 'ลาพักร้อน' end;
    -- วันที่ผู้จัดการเพิ่มวันลาไว้เองแล้วระหว่างรอ = ข้าม ไม่ให้ซ้ำ
    insert into public.payroll_adjustments (organization_id, store_id, user_id, employee_name, date, type, amount, note, created_by_user_id)
    select v_req.organization_id, v_req.store_id, v_req.user_id, v_req.employee_name, d::date, 'leave', 0,
           left(concat_ws(' · ', v_label, v_req.reason), 200), v_uid
      from generate_series(v_req.date_from::timestamp, v_req.date_to::timestamp, interval '1 day') d
     where not exists (
       select 1 from public.payroll_adjustments a
        where a.store_id = v_req.store_id and a.user_id = v_req.user_id and a.type = 'leave' and a.date = d::date
     );
  end if;

  update public.leave_requests
     set status = case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'cancelled' end,
         decided_by_user_id = v_uid,
         decided_at = now(),
         decision_note = nullif(left(btrim(coalesce(p_note, '')), 200), ''),
         updated_at = now()
   where id = v_req.id
   returning * into v_req;
  return v_req;
end;
$$;

revoke all on function public.request_leave(uuid, text, date, date, text, text) from public, anon;
grant execute on function public.request_leave(uuid, text, date, date, text, text) to authenticated, service_role;
revoke all on function public.decide_leave_request(uuid, text, text) from public, anon;
grant execute on function public.decide_leave_request(uuid, text, text) to authenticated, service_role;
