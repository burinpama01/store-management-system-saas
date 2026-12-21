-- จอลูกค้าผ่านเครือข่าย (แผน Customer Display All Devices v3 — เฟส E3)
--
-- ขั้นตอน (แบบเดียวกับ device_login_requests):
--   1. จอลูกค้า (เบราว์เซอร์ /display บนคอมพิวเตอร์/แท็บเล็ต/ทีวี) ขอคำขอ → ได้รหัสสั้นโชว์บนจอ + รหัสลับของจอ (เก็บในจอเท่านั้น)
--   2. แคชเชียร์ที่ล็อกอินอยู่ในแอป POS พิมพ์รหัสสั้น → ผูกจอกับร้าน + เครื่องขายเครื่องนั้น + สุ่มช่อง Realtime
--   3. จอถามด้วยรหัสลับ ได้ token ยาว (ครั้งเดียว) → ใช้ token ขอชื่อช่อง/โฆษณาทุกครั้งที่เปิด
--   4. เครื่องขายส่ง snapshot บิลผ่าน Supabase Realtime broadcast ตรงไปที่ช่อง — ไม่เขียน DB ต่อข้อความ ไม่ผ่าน Vercel
--
-- ชื่อช่อง (topic) สุ่ม 32 ไบต์ = ความลับของการจับคู่ · ยกเลิก = ไม่ให้ชื่อช่องกับใครอีก (เครื่องขายหยุดส่ง)
-- ตารางนี้อ่าน/เขียนผ่าน service role จาก API เท่านั้น (เปิด RLS ไม่มี policy = client แตะไม่ได้)

create table if not exists public.customer_display_links (
  id                  uuid primary key default gen_random_uuid(),
  short_code          text not null check (short_code ~ '^[A-Z0-9]{3}-[A-Z0-9]{3}$'),
  display_secret_hash text not null check (length(display_secret_hash) = 64),
  display_label       text check (display_label is null or length(display_label) <= 80),
  user_agent          text check (user_agent is null or length(user_agent) <= 300),
  requester_ip_hash   text check (requester_ip_hash is null or length(requester_ip_hash) = 64),
  status              text not null default 'pending'
                        check (status in ('pending', 'approved', 'paired', 'revoked', 'cancelled')),
  organization_id     uuid references public.organizations(id) on delete cascade,
  store_id            uuid references public.stores(id) on delete cascade,
  -- เครื่องขายที่จอนี้รับบิล (รหัสสุ่มของแอปแต่ละเครื่อง)
  sender_device_id    text check (sender_device_id is null or sender_device_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  topic               text unique check (topic is null or topic ~ '^cd-[A-Za-z0-9_-]{40,64}$'),
  token_hash          text unique check (token_hash is null or length(token_hash) = 64),
  approved_by         uuid references auth.users(id) on delete set null,
  approved_at         timestamptz,
  paired_at           timestamptz,
  revoked_by          uuid references auth.users(id) on delete set null,
  revoked_at          timestamptz,
  last_seen_at        timestamptz,
  expires_at          timestamptz not null,
  created_at          timestamptz not null default now(),
  constraint customer_display_links_bound check (
    status in ('pending', 'cancelled')
    or (organization_id is not null and store_id is not null and sender_device_id is not null and topic is not null)
  )
);

comment on table public.customer_display_links is
  'จอลูกค้าที่จับคู่ผ่านเครือข่าย (E3) — service role เท่านั้น; รหัสลับจอและ token เก็บเป็น sha256; topic = ชื่อช่อง Realtime ลับ';

create index if not exists customer_display_links_code_idx on public.customer_display_links (short_code)
  where status = 'pending';
create index if not exists customer_display_links_sender_idx on public.customer_display_links (store_id, sender_device_id)
  where status in ('approved', 'paired');
create index if not exists customer_display_links_ip_idx on public.customer_display_links (requester_ip_hash, created_at desc)
  where requester_ip_hash is not null;
create index if not exists customer_display_links_expires_idx on public.customer_display_links (expires_at)
  where status = 'pending';

-- รหัสสั้นไม่ซ้ำกันในแถวที่รอจับคู่ (ชนกัน = insert ล้ม → ขอรหัสใหม่)
create unique index if not exists customer_display_links_code_pending_uniq
  on public.customer_display_links (short_code)
  where status = 'pending';

alter table public.customer_display_links enable row level security;
revoke all on public.customer_display_links from anon, authenticated;
