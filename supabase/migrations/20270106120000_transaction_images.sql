-- รูปใบเสร็จของรายรับ/รายจ่ายทั่วไป (บันทึกจากแอป POS) — บิลซื้อวัตถุดิบยังใช้ purchase_bill_images เดิม
-- เพิ่มตารางใหม่อย่างเดียว ไม่แก้ข้อมูลเดิม · ไฟล์อยู่ใน bucket ส่วนตัว purchase-evidence ที่มีอยู่แล้ว
-- เห็นรูปได้เฉพาะคนที่เห็นรายการนั้น: เงื่อนไขอ้าง transactions จึงติด policy ค่าเช่า (เฉพาะเจ้าของ/แอดมิน) ไปด้วย
-- เขียนผ่าน service client หลังเซิร์ฟเวอร์ตรวจสิทธิ์แล้วเท่านั้น (ไม่มี policy เขียน)
-- โค้ดทำงานได้แม้ยังไม่รันไฟล์นี้ (แอปซ่อนปุ่มแนบรูป) · ย้อนกลับ: drop table public.transaction_images
create table if not exists public.transaction_images (
  id               uuid primary key,
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  store_id         uuid not null references public.stores(id) on delete cascade,
  transaction_id   uuid not null references public.transactions(id) on delete cascade,
  storage_path     text not null unique check (char_length(storage_path) <= 300),
  bytes            int check (bytes is null or bytes >= 0),
  uploaded_by      uuid not null,
  created_at       timestamptz not null default now()
);
create index if not exists transaction_images_transaction_idx on public.transaction_images (transaction_id);
create index if not exists transaction_images_store_idx on public.transaction_images (store_id, created_at desc);

alter table public.transaction_images enable row level security;
revoke all on public.transaction_images from anon, authenticated;
grant select on public.transaction_images to authenticated;
grant all on public.transaction_images to service_role;
drop policy if exists "transaction_images_select" on public.transaction_images;
create policy "transaction_images_select" on public.transaction_images for select
  using (exists (select 1 from public.transactions t where t.id = transaction_id));
