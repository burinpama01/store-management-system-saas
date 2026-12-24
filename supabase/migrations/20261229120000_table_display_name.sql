-- FLOW-03: โต๊ะเดียวกันต้องมีชื่อเดียวทุกจอ (เปิดโต๊ะ ลูกค้า ครัว เช็คบิล ใบเสร็จ)
-- เดิม RPC ฝั่ง QR เก็บแค่ number ส่วน POS เก็บ label → โต๊ะเดียวขึ้นสองชื่อ
-- ตั้งชื่อที่จุดบันทึกจุดเดียว: "2 (Center)"; ไม่มี label หรือ label ซ้ำเลข → "2"
-- กติกาเดียวกับ src/shared/utils/table-name.ts (แก้ที่หนึ่งต้องแก้อีกที่)
-- ลำดับขึ้นระบบ: ใช้ไฟล์นี้ก่อน deploy โค้ด ไม่อย่างนั้นออเดอร์ช่วงคั่นจะยังเก็บชื่อแบบเดิม
-- แถวเก่าไม่ถูกแก้ย้อนหลัง; แถวที่ไม่มี table_id (เดลิเวอรี/รับที่ร้าน) ไม่ถูกแตะ

create or replace function public.set_table_display_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select case
           when nullif(btrim(t.label), '') is null then t.number
           when btrim(t.label) in (t.number, 'โต๊ะ ' || t.number, 'โต๊ะ' || t.number) then t.number
           else t.number || ' (' || btrim(t.label) || ')'
         end
    into v_name
  from public.tables t
  where t.id = new.table_id and t.store_id = new.store_id;

  if v_name is not null then
    new.table_number := v_name;
  end if;
  return new;
end;
$$;

revoke all on function public.set_table_display_name() from public, anon, authenticated;

drop trigger if exists orders_table_display_name on public.orders;
create trigger orders_table_display_name before insert on public.orders
  for each row when (new.table_id is not null) execute function public.set_table_display_name();

drop trigger if exists pos_saved_tickets_table_display_name on public.pos_saved_tickets;
create trigger pos_saved_tickets_table_display_name before insert on public.pos_saved_tickets
  for each row when (new.table_id is not null) execute function public.set_table_display_name();

drop trigger if exists service_requests_table_display_name on public.service_requests;
create trigger service_requests_table_display_name before insert on public.service_requests
  for each row when (new.table_id is not null) execute function public.set_table_display_name();

drop trigger if exists music_requests_table_display_name on public.music_requests;
create trigger music_requests_table_display_name before insert on public.music_requests
  for each row when (new.table_id is not null) execute function public.set_table_display_name();
