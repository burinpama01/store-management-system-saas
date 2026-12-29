// deps จริงของ tool บัญชี — แยกจากไฟล์ tool เพื่อให้ตัว tool ทดสอบได้โดยไม่ต้องมี DB
//
// เรียกชั้น repository เดียวกับที่หน้าเว็บใช้ ไม่ลง query เอง — กติกาทางธุรกิจที่อยู่
// ในชั้นนั้น (เช่นค่าเริ่มต้นของช่องทางชำระ) จึงเป็นชุดเดียวกันทั้งสองทาง

import { getStore } from "@/modules/stores/repository";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { financeDateDisposition } from "@/modules/accounting/backdate-policy";
import {
  createTransaction,
  listAccountingCategories,
  listTransactions,
} from "@/modules/accounting/repository";
import { isRentExpense, RENT_EXPENSE_DENIED } from "@/modules/accounting/rent";
import { canViewRent } from "@/modules/costing/access-policy";
import { ingredientExpenseBlock } from "@/modules/purchasing/access";
import { SettingUnavailableError } from "../foundation";
import type { AccountingToolDeps } from "./accounting-tools";

export function createServerAccountingToolDeps(): AccountingToolDeps {
  return {
    async listCategories(storeId, role) {
      const result = await listAccountingCategories(storeId);
      if (result.error) throw new Error("Assistant accounting categories unavailable");
      return (result.data ?? []).filter((c) => canViewRent(role) || !isRentExpense({ type: c.type, categoryName: c.name, costType: c.costType }));
    },
    async listRecentTransactions(storeId, limit, role) {
      // ดึงหน้าเดียวพอ — ใช้เดาหมวดจากรายการล่าสุด ไม่ได้ทำรายงาน
      // (Supabase egress ยังเกินโควตาอยู่ อย่าดึงประวัติทั้งร้านมาเดาหมวดเด็ดขาด)
      const result = await listTransactions(storeId, { pageSize: Math.min(100, limit), page: 1, canViewRent: canViewRent(role) });
      if (result.error) throw new Error("Assistant accounting history unavailable");
      return result.data ?? [];
    },
    async createTransaction(input) {
      // หมวดประเภท rent ถูกตัดออกจาก listCategories แล้ว ตรงนี้กันชื่อหมวดและหมายเหตุ
      if (!canViewRent(input.role) && isRentExpense(input)) throw new Error(RENT_EXPENSE_DENIED);
      const blocked = input.type === "expense" ? await ingredientExpenseBlock(input, input.categoryName) : null;
      if (blocked) throw blocked.retry ? new SettingUnavailableError(blocked.message) : new Error(blocked.message);
      const store = await getStore(input.storeId);
      if (store.error || !store.data?.timezone) throw new SettingUnavailableError("โหลดเวลาร้านไม่สำเร็จ");
      const disposition = financeDateDisposition(input.date, getStoreLocalDate(store.data.timezone));
      if (disposition !== "direct") throw new Error(disposition === "approval" ? "ย้อนหลังตั้งแต่ 1 วัน กรุณาส่งคำขออนุมัติในหน้าบัญชี" : "วันที่ไม่ถูกต้อง");
      const result = await createTransaction({
        storeId: input.storeId,
        organizationId: input.organizationId,
        type: input.type,
        categoryId: input.categoryId,
        categoryName: input.categoryName,
        amount: input.amount,
        note: input.note,
        date: input.date,
        createdByUserId: input.createdByUserId,
      });
      if (result.error || !result.data) throw new Error("Assistant accounting write failed");
      return { id: result.data.id };
    },
  };
}
