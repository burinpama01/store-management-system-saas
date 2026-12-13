-- ตั้งค่าต่อเครื่องพิมพ์ (แผน Print Hub Reduction and Direct Print v1 — เฟส R3d)
--
-- feed_lines    = บรรทัดว่างเพิ่มก่อนตัดกระดาษ 0–10 (null = ค่าเดิม ไม่เพิ่ม) — บางรุ่นตัดชิดข้อความเกินไป
-- ticket_copies = จำนวนสำเนาตั๋วครัวที่เครื่องนี้พิมพ์ 1–5 (null = 1) — ใบเสร็จใช้ receipt_settings.print_copies เดิม
-- ใช้ตอนพิมพ์ตรงจากโปรแกรม StoreOS POS (ทุกร้านโหมด direct แล้ว) — คิว Print Hub เดิมไม่อ่านค่าเหล่านี้
-- ถอยกลับ: alter table public.printers drop column feed_lines, drop column ticket_copies;

alter table public.printers
  add column if not exists feed_lines smallint,
  add column if not exists ticket_copies smallint;

alter table public.printers
  drop constraint if exists printers_feed_lines_range,
  add constraint printers_feed_lines_range check (feed_lines is null or feed_lines between 0 and 10),
  drop constraint if exists printers_ticket_copies_range,
  add constraint printers_ticket_copies_range check (ticket_copies is null or ticket_copies between 1 and 5);

comment on column public.printers.feed_lines is 'บรรทัดว่างเพิ่มก่อนตัดกระดาษ 0–10 (null = ไม่เพิ่ม) — R3d';
comment on column public.printers.ticket_copies is 'จำนวนสำเนาตั๋วครัวที่เครื่องนี้พิมพ์ 1–5 (null = 1) — R3d';
