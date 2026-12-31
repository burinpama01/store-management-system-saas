/**
 * สมุดบัญชีกลางของหุ้นส่วน — Supabase queries
 * อ่านด้วย client ของผู้ใช้ (RLS: เจ้าของร้าน + หุ้นส่วนที่ผูกบัญชี) · เขียนผ่าน RPC ที่ตรวจว่าเป็นเจ้าของร้านในฐานข้อมูล
 */
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { partnerErrorMessage } from "./ledger";
import type { LedgerEvent, Partner, PartnerEntry, PartnerEntryKind, PartnerTotals, PayerInput, ShareSet, ShopSide, TagCandidate } from "./types";

// ตาราง/RPC ใหม่ยังไม่อยู่ใน database.types
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = any;
const client = async (): Promise<LooseClient> => await createSupabaseServerClient();
const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));

export const ENTRIES_PAGE_SIZE = 50;
/** รายจ่ายโอนย้อนหลังที่ให้เลือกระบุคนจ่าย */
const TAG_LOOKBACK_ROWS = 200;

/** อ่านไม่ได้ (เช่น ยังไม่ติดตั้งตาราง) = ถือว่าไม่ใช่หุ้นส่วน */
export async function isLinkedPartner(storeId: string, userId: string): Promise<boolean> {
  const { data, error } = await (await client()).from("store_partners").select("id").eq("store_id", storeId).eq("user_id", userId).eq("is_active", true).limit(1);
  return !error && (data ?? []).length > 0;
}

/** มีสมุดที่ผู้ใช้คนนี้ดูได้หรือยัง (RLS กรองให้) — ใช้ตัดสินว่าจะโชว์เมนูหรือไม่ */
export async function hasPartnerBook(storeId: string): Promise<boolean> {
  const { data, error } = await (await client()).from("store_partners").select("id").eq("store_id", storeId).limit(1);
  return !error && (data ?? []).length > 0;
}

export interface PartnerBook {
  partners: Partner[];
  shareSets: ShareSet[];
  totals: PartnerTotals[];
  entries: PartnerEntry[];
  entryCount: number;
  events: LedgerEvent[];
}

export async function loadPartnerBook(storeId: string, page: number): Promise<{ data: PartnerBook; error: null } | { data: null; error: string }> {
  const db = await client();
  const from = (page - 1) * ENTRIES_PAGE_SIZE;
  const [partners, sets, totals, entries, events] = await Promise.all([
    db.from("store_partners").select("id, display_name, user_id, note, is_active").eq("store_id", storeId).order("is_active", { ascending: false }).order("created_at"),
    db.from("partner_share_sets").select("id, effective_from, created_at, partner_share_items(partner_id, percent)").eq("store_id", storeId).is("replaced_at", null).order("effective_from", { ascending: false }).limit(60),
    db.rpc("partner_totals", { p_store: storeId }),
    db.from("partner_entries").select("*", { count: "exact" }).eq("store_id", storeId).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(from, from + ENTRIES_PAGE_SIZE - 1),
    db.from("partner_ledger_events").select("id, actor_id, action, detail, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(30),
  ]);
  // หน้าเกินจำนวนที่มี (PGRST103) ไม่ใช่ข้อมูลเสีย
  const failed = [partners.error, sets.error, totals.error, entries.error?.code === "PGRST103" ? null : entries.error, events.error].find(Boolean);
  if (failed) return { data: null, error: "โหลดสมุดหุ้นส่วนไม่สำเร็จ ลองใหม่อีกครั้ง" };
  return {
    error: null,
    data: {
      partners: (partners.data ?? []).map((row: Record<string, unknown>): Partner => ({
        id: String(row.id), name: String(row.display_name), userId: (row.user_id as string | null) ?? null, note: (row.note as string | null) ?? null, isActive: row.is_active === true,
      })),
      shareSets: (sets.data ?? []).map((row: { id: string; effective_from: string; created_at: string; partner_share_items: Array<{ partner_id: string; percent: unknown }> }): ShareSet => ({
        id: row.id, effectiveFrom: row.effective_from, createdAt: row.created_at, items: (row.partner_share_items ?? []).map((i) => ({ partnerId: i.partner_id, percent: num(i.percent) })),
      })),
      totals: (totals.data ?? []).map((row: Record<string, unknown>): PartnerTotals => ({
        partnerId: String(row.partner_id), invested: num(row.invested), withdrawn: num(row.withdrawn), lent: num(row.lent), repaid: num(row.repaid),
      })),
      entries: (entries.data ?? []).map((row: Record<string, unknown>): PartnerEntry => ({
        id: String(row.id), groupId: String(row.group_id), partnerId: String(row.partner_id), kind: row.kind as PartnerEntryKind, source: row.source as PartnerEntry["source"],
        amount: num(row.amount), date: String(row.entry_date), description: String(row.description),
        transactionId: (row.transaction_id as string | null) ?? null, budgetId: (row.budget_id as string | null) ?? null,
        createdShopSide: row.created_shop_side === true, throughDrawer: row.drawer_ledger_id !== null,
        voidedAt: (row.voided_at as string | null) ?? null, voidReason: (row.void_reason as string | null) ?? null,
      })),
      entryCount: entries.count ?? 0,
      events: (events.data ?? []).map((row: Record<string, unknown>): LedgerEvent => ({
        id: String(row.id), actorId: (row.actor_id as string | null) ?? null, action: String(row.action), detail: (row.detail as Record<string, unknown>) ?? {}, createdAt: String(row.created_at),
      })),
    },
  };
}

/** รายจ่ายแบบโอน (รวมที่มาจากบิลซื้อ) และเงินลงทุนเริ่มต้นเดิม ที่ยังไม่ได้ระบุว่าใครจ่าย — ใช้กับเจ้าของร้าน
 *  alsoId = รายการที่กดมาจากหน้าบัญชี (อาจเก่ากว่าช่วงที่ดึง) */
export async function listTagCandidates(storeId: string, alsoId: string | null): Promise<TagCandidate[]> {
  const db = await client();
  const transfers = () => db.from("transactions").select("id, amount, date, category_name, note").eq("store_id", storeId).eq("type", "expense").eq("payment_method", "transfer");
  const [tx, asked, budgets, linked] = await Promise.all([
    transfers().order("date", { ascending: false }).order("created_at", { ascending: false }).limit(TAG_LOOKBACK_ROWS),
    alsoId ? transfers().eq("id", alsoId).limit(1) : { data: [], error: null },
    db.from("store_cost_budgets").select("id, name, amount").eq("store_id", storeId).eq("kind", "startup").gt("amount", 0).order("created_at").limit(TAG_LOOKBACK_ROWS),
    db.from("partner_entries").select("transaction_id, budget_id").eq("store_id", storeId).is("voided_at", null).neq("source", "money").order("created_at", { ascending: false }).limit(1000),
  ]);
  if (tx.error || budgets.error || linked.error) return [];
  const used = new Set((linked.data ?? []).flatMap((row: { transaction_id: string | null; budget_id: string | null }) => [row.transaction_id, row.budget_id]).filter(Boolean));
  return [
    ...(budgets.data ?? []).map((row: Record<string, unknown>): TagCandidate => ({ id: String(row.id), side: "startup", label: String(row.name), amount: num(row.amount), date: null })),
    ...[...(asked.data ?? []).filter((a: { id: string }) => !(tx.data ?? []).some((t: { id: string }) => t.id === a.id)), ...(tx.data ?? [])].map((row: Record<string, unknown>): TagCandidate => ({
      id: String(row.id), side: "expense", label: [row.category_name, row.note].filter(Boolean).join(" · "), amount: num(row.amount), date: String(row.date),
    })),
  ].filter((candidate) => !used.has(candidate.id));
}

/** ชื่อหุ้นส่วนที่จ่ายรายการบัญชีเหล่านี้ (RLS: คนที่ดูสมุดไม่ได้ได้ค่าว่าง) */
export async function listPayersByTransaction(transactionIds: string[]): Promise<Record<string, string[]>> {
  if (transactionIds.length === 0) return {};
  const { data, error } = await (await client()).from("partner_entries").select("transaction_id, store_partners(display_name)").in("transaction_id", transactionIds).is("voided_at", null);
  if (error) return {};
  const result: Record<string, string[]> = {};
  for (const row of data ?? []) {
    const name = row.store_partners?.display_name;
    if (row.transaction_id && name) (result[row.transaction_id] ??= []).push(String(name));
  }
  return result;
}

async function call(fn: string, args: Record<string, unknown>): Promise<{ error: string | null }> {
  const { error } = await (await client()).rpc(fn, args);
  return { error: error ? partnerErrorMessage(error.message) : null };
}

const payersJson = (payers: PayerInput[]) => payers.map((p) => ({ partnerId: p.partnerId, amount: p.amount, refund: p.refund }));

export const savePartner = (storeId: string, input: { id: string; name: string; userId: string | null; note: string; isActive: boolean }) =>
  call("partner_save", { p_store: storeId, p_id: input.id, p_name: input.name, p_user: input.userId, p_note: input.note, p_active: input.isActive });

export const setShares = (storeId: string, input: { id: string; month: string; items: ShareSet["items"]; note: string }) =>
  call("partner_set_shares", { p_store: storeId, p_id: input.id, p_month: `${input.month}-01`, p_items: input.items, p_note: input.note });

export const recordMoney = (storeId: string, input: { id: string; partnerId: string; kind: PartnerEntryKind; amount: number; date: string; throughDrawer: boolean; description: string }) =>
  call("partner_record_money", {
    p_store: storeId, p_id: input.id, p_partner: input.partnerId, p_kind: input.kind, p_amount: input.amount, p_date: input.date, p_through_drawer: input.throughDrawer, p_description: input.description,
  });

export const recordPurchase = (
  storeId: string,
  input: { id: string; side: ShopSide; categoryId: string | null; description: string; total: number; shopAmount: number; date: string; lifeMonths: number | null; payers: PayerInput[] },
) =>
  call("partner_record_purchase", {
    p_store: storeId, p_id: input.id, p_side: input.side, p_category: input.categoryId, p_description: input.description, p_total: input.total,
    p_shop_amount: input.shopAmount, p_date: input.date, p_life_months: input.lifeMonths, p_payers: payersJson(input.payers),
  });

export const tagExisting = (storeId: string, input: { id: string; side: ShopSide; targetId: string; shopAmount: number; payers: PayerInput[] }) =>
  call("partner_tag_existing", { p_store: storeId, p_id: input.id, p_side: input.side, p_target: input.targetId, p_shop_amount: input.shopAmount, p_payers: payersJson(input.payers) });

export const voidEntryGroup = (storeId: string, input: { groupId: string; reason: string; removeShopSide: boolean }) =>
  call("partner_void", { p_store: storeId, p_group: input.groupId, p_reason: input.reason, p_remove_shop_side: input.removeShopSide });

/** รายจ่ายของชุดนี้ที่หน้าหุ้นส่วนสร้างเอง (ใช้ลบรูปใบเสร็จตาม) */
export async function createdTransactionOf(storeId: string, groupId: string): Promise<string | null> {
  const { data } = await (await client()).from("partner_entries").select("transaction_id").eq("store_id", storeId).eq("group_id", groupId).eq("created_shop_side", true).limit(1);
  return data?.[0]?.transaction_id ?? null;
}

export async function isPartnerTransaction(storeId: string, transactionId: string): Promise<boolean> {
  const { data, error } = await (await client()).from("partner_entries").select("id").eq("store_id", storeId).eq("transaction_id", transactionId).is("voided_at", null).limit(1);
  return !error && (data ?? []).length > 0;
}
