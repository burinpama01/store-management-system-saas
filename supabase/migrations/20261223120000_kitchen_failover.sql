-- ครัวสำรอง (แผน Print Hub Reduction and Direct Print v1 — เฟส R3b)
--
-- พิมพ์ตั๋วครัวตรงเข้าเครื่องพิมพ์ของสถานีไม่ติด (เชื่อมต่อไม่ได้ ยังไม่ได้ส่งข้อมูล) → พิมพ์ที่เครื่องพิมพ์หลักของร้านแทน
-- null = อัตโนมัติ: เปิดเมื่อร้านมีสถานีครัวที่ผูกเครื่องพิมพ์ไม่เกิน 1 สถานี (ผู้ใช้เลือก "ตั้งเลย" 2026-12-10)
--        ร้านหลายสถานีปิดไว้ก่อน — ตั๋วบาร์ไปออกหน้าร้านอาจสับสน ให้ร้านเลือกเปิดเอง
-- true/false = ร้านเลือกเอง
-- ถอยกลับ: alter table public.receipt_settings drop column kitchen_failover;

alter table public.receipt_settings
  add column if not exists kitchen_failover boolean;

comment on column public.receipt_settings.kitchen_failover is
  'ครัวสำรอง: null = อัตโนมัติ (เปิดเมื่อมีสถานีครัวที่ผูกเครื่องพิมพ์ ≤ 1), true/false = ร้านเลือกเอง';
