-- รายจ่ายค่าเช่าในบัญชี: อ่าน/เพิ่ม/แก้/ลบได้เฉพาะแอดมินขึ้นไป (คำสั่งเจ้าของ 2026-12-27)
-- เพิ่ม policy แบบ restrictive ซ้อนของเดิม · ไม่แก้ข้อมูล และไม่แตะ policy เดิม
-- กติกา "อะไรคือค่าเช่า" ต้องตรงกับ isRentExpense ใน src/modules/accounting/rent.ts
-- ยอดเงินสดในลิ้นชักคิดจาก cash_ledger_entries จึงไม่เปลี่ยน
-- ย้อนกลับ: drop policy ทั้งสองตัวข้างล่าง
drop policy if exists "transactions_rent_admin_only" on public.transactions;
create policy "transactions_rent_admin_only" on public.transactions as restrictive for all
  using (
    type <> 'expense'
    or (
      category_name not like '%ค่าเช่า%'
      and coalesce(note, '') not like '%ค่าเช่า%'
      and not exists (
        select 1 from public.accounting_categories c
        where c.id = category_id and (c.cost_type = 'rent' or c.name like '%ค่าเช่า%')
      )
    )
    or auth_user_role_in_store(organization_id, store_id, 'admin')
  );

-- เปลี่ยนชื่อ/ประเภทของหมวดค่าเช่า = ทำให้รายจ่ายค่าเช่าโผล่
drop policy if exists "accounting_categories_rent_admin_only" on public.accounting_categories;
create policy "accounting_categories_rent_admin_only" on public.accounting_categories as restrictive for update
  using (
    (cost_type is distinct from 'rent' and name not like '%ค่าเช่า%')
    or auth_user_role_in_store(organization_id, store_id, 'admin')
  );
