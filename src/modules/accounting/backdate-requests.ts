import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServiceClient } from '@/server/integrations/supabase/server';
import { canApproveFinanceBackdate } from './backdate-policy';
import { canViewRent } from '@/modules/costing/access-policy';
import { isRentExpense } from './rent';
import { listAccountingCategories } from './repository';
import { ingredientExpenseBlock } from '@/modules/purchasing/access';

export interface FinanceBackdateScope {
  organizationId: string; storeId: string; userId: string; role: string; canManage: boolean;
}
export interface FinanceBackdateRequest {
  id: string; requested_by: string; type: 'income' | 'expense'; category_id: string; category_name: string;
  amount: number; payment_method: 'cash' | 'transfer'; note: string | null; date: string; reason: string;
  cash_effect?: 'current' | 'historical' | null;
  status: 'pending' | 'approved' | 'rejected'; decision_note: string | null; created_at: string; requesterName?: string;
}
const fields = 'id,requested_by,type,category_id,category_name,amount,payment_method,note,date,reason,status,decision_note,cash_effect,created_at';
const db = async () => (await createSupabaseServiceClient()) as unknown as SupabaseClient;
const errorFor = (message?: string) => message?.includes('finance_cash_effect_required') ? 'กรุณาเลือกผลต่อเงินสดก่อนอนุมัติ' : message?.includes('finance_request_conflict') ? 'คำขอนี้มีอยู่แล้วด้วยข้อมูลอื่น กรุณาตรวจสอบก่อนส่งใหม่' : message?.includes('finance_forbidden') ? 'ไม่มีสิทธิ์ดำเนินการ' : 'ดำเนินการคำขอย้อนหลังไม่สำเร็จ กรุณาลองใหม่';
export async function requestFinanceBackdate(scope: FinanceBackdateScope, input: {
  id: string; type: 'income' | 'expense'; categoryId: string; amount: number; paymentMethod: 'cash' | 'transfer'; note: string; date: string; reason: string;
}): Promise<{ error: string | null; status?: FinanceBackdateRequest['status'] }> {
  const { data, error } = await (await db()).rpc('request_finance_backdate', {
    p_org: scope.organizationId,p_store: scope.storeId,p_actor: scope.userId,p_id: input.id,p_type: input.type,
    p_category: input.categoryId,p_amount: input.amount,p_payment: input.paymentMethod,p_note: input.note,p_date: input.date,p_reason: input.reason,
  });
  return error || !['pending','approved','rejected'].includes(String(data)) ? { error: errorFor(error?.message) } : { error: null, status: data as FinanceBackdateRequest['status'] };
}
export async function listFinanceBackdates(scope: FinanceBackdateScope): Promise<{ data: FinanceBackdateRequest[]; error: string | null }> {
  let q = (await db()).from('finance_backdate_requests').select(fields).eq('organization_id',scope.organizationId).eq('store_id',scope.storeId);
  if (!canApproveFinanceBackdate(scope.role,scope.canManage)) q = q.eq('requested_by',scope.userId);
  // Pending decisions must not be crowded out by history.
  const pending = await q.eq('status','pending').order('created_at',{ascending:false}).limit(100);
  let doneQuery = (await db()).from('finance_backdate_requests').select(fields).eq('organization_id',scope.organizationId).eq('store_id',scope.storeId).neq('status','pending');
  if (!canApproveFinanceBackdate(scope.role,scope.canManage)) doneQuery = doneQuery.eq('requested_by',scope.userId);
  const done = await doneQuery.order('created_at',{ascending:false}).limit(20);
  if (pending.error || done.error) return {data:[],error:'โหลดคำขอรายรับรายจ่ายย้อนหลังไม่สำเร็จ'};
  let rows=[...(pending.data ?? []),...(done.data ?? [])] as FinanceBackdateRequest[];
  // Losing owner/admin access must also hide a previously submitted own rent request.
  if (rows.length && !canViewRent(scope.role)) {
    const cats=await listAccountingCategories(scope.storeId);
    if(cats.error) return {data:[],error:'โหลดคำขอรายรับรายจ่ายย้อนหลังไม่สำเร็จ'};
    rows=rows.filter(row=>{
      if(row.type!=='expense') return true;
      const cat=cats.data?.find(c=>c.id===row.category_id);
      return !!cat&&!isRentExpense({type:row.type,categoryName:row.category_name,costType:cat.costType,note:row.note})&&!isRentExpense({type:row.type,categoryName:cat.name});
    });
  }
  if (rows.length && canApproveFinanceBackdate(scope.role,scope.canManage)) {
    const names = await (await db()).from('employee_profiles').select('user_id,display_name').eq('organization_id',scope.organizationId).eq('store_id',scope.storeId).in('user_id',[...new Set(rows.map(r=>r.requested_by))]);
    if (!names.error) for(const row of rows) row.requesterName=names.data?.find(n=>n.user_id===row.requested_by)?.display_name ?? undefined;
  }
  return {data:rows,error:null};
}
export async function decideFinanceBackdate(scope: FinanceBackdateScope, id: string, decision: 'approve'|'reject', note: string, cashEffect?: 'current'|'historical'): Promise<{error:string|null}> {
  if (!canApproveFinanceBackdate(scope.role,scope.canManage)) return {error:'อนุมัติได้เฉพาะเจ้าของร้านหรือแอดมิน'};
  if (decision === 'approve') {
    const {data,error} = await (await db()).from('finance_backdate_requests').select(fields).eq('id',id).eq('organization_id',scope.organizationId).eq('store_id',scope.storeId).maybeSingle();
    if (error || !data) return {error:'ไม่พบคำขอในร้านนี้'};
    const row = data as FinanceBackdateRequest;
    if (row.status === 'pending' && row.type === 'expense') {
      const categories = await listAccountingCategories(scope.storeId);
      const cat = categories.data?.find(c => c.id === row.category_id && c.type === row.type);
      if (!cat || categories.error) return {error:'ไม่พบหมวดหมู่เดิม กรุณาปฏิเสธและส่งคำขอใหม่'};
      const blocked = await ingredientExpenseBlock(scope,cat.name);
      if (blocked) return {error:blocked.message};
    }
  }
  const {error} = await (await db()).rpc('decide_finance_backdate',{p_org:scope.organizationId,p_store:scope.storeId,p_actor:scope.userId,p_id:id,p_decision:decision,p_note:note,p_cash_effect:cashEffect??null});
  return {error:error ? errorFor(error.message) : null};
}
