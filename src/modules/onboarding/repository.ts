// Onboarding readiness repository (F1/Task 5+6) — real count snapshots.
// Every query is user-scoped (RLS) AND explicitly scoped by organization_id +
// store_id derived from the permission resolver by the caller.
import { createSupabaseServerClient, type createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { isOperationsEnabled } from "@/modules/operations/repository";
import type { ReadinessSnapshot } from "./readiness";
import { hasPaySet, type StaffSetupSnapshot } from "./staff-setup";

type OnboardingDb =
  | Awaited<ReturnType<typeof createSupabaseServerClient>>
  | Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/**
 * profileComplete: name + address + phone are all filled (the fields the old
 * onboarding step 1 asked for). Deterministic, no AI.
 */
function deriveProfileComplete(store: { name: string | null; address: string | null; phone: string | null }): boolean {
  return Boolean(store.name?.trim() && store.address?.trim() && store.phone?.trim());
}

/**
 * ร้านรับเงินด้วย QR ได้หรือยัง — เลขพร้อมเพย์ในตั้งค่าใบเสร็จ หรือ Beam ที่เปิดใช้อยู่ (POS ใช้ QR ของ Beam แทนได้)
 * อ่านไม่ได้ = โยน error ให้ผู้เรียกตัดสินใจ ห้ามเดาว่า "ยังไม่ได้ตั้ง"
 */
export async function hasQrPayment(db: OnboardingDb, storeId: string, organizationId: string): Promise<boolean> {
  const receipt = await db
    .from("receipt_settings")
    .select("promptpay_id")
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (receipt.error) throw new Error(receipt.error.message);
  if (receipt.data?.promptpay_id?.trim()) return true;
  const beam = await db
    .from("payment_provider_configs")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .eq("provider_key", "beam")
    .eq("mode", "open_api")
    .eq("is_enabled", true)
    .is("disabled_at", null);
  if (beam.error) throw new Error(beam.error.message);
  return (beam.count ?? 0) > 0;
}

export async function getReadinessSnapshot(
  storeId: string,
  organizationId: string,
): Promise<{ data: ReadinessSnapshot | null; error: string | null }> {
  const supabase = await createSupabaseServerClient();

  const storeRes = await supabase
    .from("stores")
    .select("name, address, phone")
    .eq("id", storeId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (storeRes.error) return { data: null, error: storeRes.error.message };
  const store = storeRes.data as { name: string | null; address: string | null; phone: string | null } | null;
  if (!store) return { data: null, error: "store_not_found" };

  const countRows = async (
    table: "products" | "tables" | "printers" | "customers" | "orders",
    extra?: Record<string, string>,
  ): Promise<number> => {
    let query = supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId)
      .eq("organization_id", organizationId);
    if (extra) {
      for (const [column, value] of Object.entries(extra)) query = query.eq(column, value);
    }
    const res = await query;
    if (res.error) throw new Error(res.error.message);
    return res.count ?? 0;
  };

  try {
    const [products, tables, printers, members, paidOrders, qrPaymentReady] = await Promise.all([
      countRows("products"),
      countRows("tables"),
      countRows("printers"),
      countRows("customers"),
      countRows("orders", { status: "paid" }),
      hasQrPayment(supabase, storeId, organizationId),
    ]);
    const data: ReadinessSnapshot = {
      profileComplete: deriveProfileComplete(store),
      products,
      tables,
      printers,
      members,
      paidOrders,
      qrPaymentReady,
    };
    return { data, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "query_failed" };
  }
}

/**
 * สถานะการเตรียมพนักงานของสาขานี้ — เรียกเฉพาะผู้มีสิทธิ์จัดการพนักงาน (RLS ของ employee_profiles
 * ให้คนอื่นเห็นแค่แถวตัวเอง) และคืนแค่จำนวน ไม่ส่งค่าจ้างออกไป
 */
export async function getStaffSetupSnapshot(
  storeId: string,
  organizationId: string,
): Promise<{ data: StaffSetupSnapshot | null; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  const [members, profiles, checklistEnabled] = await Promise.all([
    supabase
      .from("memberships")
      .select("user_id")
      .eq("store_id", storeId)
      .eq("organization_id", organizationId)
      .in("role", ["admin", "manager", "cashier", "staff"])
      .not("joined_at", "is", null),
    supabase
      .from("employee_profiles")
      .select("user_id, pay_type, monthly_salary, daily_rate, hourly_rate")
      .eq("store_id", storeId)
      .eq("organization_id", organizationId),
    isOperationsEnabled(storeId),
  ]);
  const error = members.error ?? profiles.error;
  if (error) return { data: null, error: error.message };
  const paid = new Set((profiles.data ?? []).filter(hasPaySet).map((row) => row.user_id));
  const staffIds = [...new Set((members.data ?? []).map((row) => row.user_id))];
  return {
    data: { staff: staffIds.length, staffWithPay: staffIds.filter((id) => paid.has(id)).length, checklistEnabled },
    error: null,
  };
}

/**
 * นับบิลที่ชำระแล้วอย่างเดียว (head count 1 query) — ใช้เป็นประตูราคาถูกหน้าแดชบอร์ด
 * ร้านที่ขายจริงแล้วไม่ต้องโหลด snapshot เต็มทุกครั้งที่เปิดหน้า (ประหยัด egress)
 */
export async function countPaidOrders(storeId: string, organizationId: string): Promise<number> {
  const supabase = await createSupabaseServerClient();
  const res = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId)
    .eq("organization_id", organizationId)
    .eq("status", "paid");
  if (res.error) return 1; // อ่านไม่ได้ = ไม่รบกวนด้วยการ์ดเตรียมร้าน
  return res.count ?? 0;
}
