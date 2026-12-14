-- พิมพ์ตรงเป็นค่าเริ่มต้น + ย้ายร้านเดิมทั้งหมด (แผน Print Hub Reduction and Direct Print v1 — เฟส R2)
--
-- ผู้ใช้อนุมัติ 2026-12-10: "ย้ายเลย" — วัดก่อนย้าย: งานเข้าคิว Hub 7 วัน = 0, ไม่มี Hub ติดต่อเข้ามาตั้งแต่ 26 พ.ย.
-- ความหมายของ 'direct' ตั้งแต่เฟสนี้: ทุกเครื่องพิมพ์ด้วยช่องทางของตัวเอง (โปรแกรม StoreOS POS → IP,
-- แอปมือถือ → Bluetooth, เบราว์เซอร์ → Bluetooth/USB/หน้าพิมพ์) ไม่ผ่านคิวคลาวด์
-- ถอยกลับ: ร้านเปลี่ยนเป็น 'hub' เองได้ที่ ตั้งค่า > ใบเสร็จ (หรือ update ทีละร้าน)
-- ถอยทั้งระบบ (เฉพาะ 19 ร้านที่เป็น hub ก่อนย้าย — snapshot 2026-12-10):
--   alter table public.stores alter column print_mode set default 'hub';
--   update public.stores set print_mode = 'hub' where id in (
--     'ece3dbc6-cad6-435b-bed4-e8642309dd75',
--     'cecd1eb8-6587-4b20-a29e-764aedbe6b11',
--     'cc29356b-fdfc-49e8-af06-219a29791f5f',
--     'c57a56b1-ee56-43af-8646-125e642cd0fa',
--     '3fc2cf4f-d044-4272-b39b-f5ed63ee82ea',
--     '1f49bfba-7463-43b9-b724-397b7e9d9168',
--     'cccccccc-0000-0000-0000-000000000001',
--     'c52de5f0-c9e4-41f6-984e-f2073ec14097',
--     'a79fe447-20ff-4478-b0b4-6cd2635e3e32',
--     '181d503f-8eae-458c-baf5-bebd555c73e2',
--     '3f76b6ed-e8c6-41cd-9491-80bf49eb7a11',
--     'dc382a8a-ae96-43b9-911a-f917bb0656f5',
--     'da6bf687-ea05-4344-8abb-bd35f58f85fb',
--     '35148a85-d78d-4a43-9c5c-5aa855d50db7',
--     '65158d45-7268-48a7-a438-ca1fc12c7dd8',
--     'cc9bb124-49ad-4457-bb43-13a80faf4e23',
--     '8f79be28-26df-4b36-91a8-6fd82d86279c',
--     'd5cf7740-1c18-4873-ae07-82f714feca36',
--     'edc2fbcc-e381-44d9-84b3-0b93a90b389e'
--   );

alter table public.stores
  alter column print_mode set default 'direct';

update public.stores
   set print_mode = 'direct'
 where print_mode = 'hub';

comment on column public.stores.print_mode is
  'direct = ทุกเครื่องพิมพ์ด้วยช่องทางของตัวเอง ไม่ผ่านคิวคลาวด์ (ค่าเริ่มต้น) / hub = คิวคลาวด์ + Print Hub (แบบเดิม)';
