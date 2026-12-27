-- งบค่าเช่าในหน้าจุดคุ้มทุน: อ่าน/เขียนได้เฉพาะแอดมินขึ้นไป (คำสั่งเจ้าของ 2026-12-27)
-- งบอื่นยังเป็นผู้จัดการขึ้นไปเหมือนเดิม · ไม่แก้ข้อมูล เปลี่ยนเฉพาะ policy
-- กติกา "อะไรคือค่าเช่า" ต้องตรงกับ isRentCost ใน src/modules/costing/break-even.ts
-- ย้อนกลับ: สร้าง policy store_cost_budgets_manager เดิมจาก 20261109000001
drop policy if exists "store_cost_budgets_manager" on public.store_cost_budgets;
create policy "store_cost_budgets_manager" on public.store_cost_budgets for all
  using (
    auth_user_role_in_store(organization_id, store_id, 'admin')
    or (auth_user_role_in_store(organization_id, store_id, 'manager') and cost_type <> 'rent' and name not like '%ค่าเช่า%')
  )
  with check (
    auth_user_role_in_store(organization_id, store_id, 'admin')
    or (auth_user_role_in_store(organization_id, store_id, 'manager') and cost_type <> 'rent' and name not like '%ค่าเช่า%')
  );
