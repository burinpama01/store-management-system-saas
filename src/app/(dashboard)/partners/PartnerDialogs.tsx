"use client";

import { useState, type ReactNode } from "react";
import { addMonths, checkShares, checkSplit, shareMonthOptions } from "@/modules/partners/ledger";
import type { Partner, PartnerEntry, PartnerEntryKind, PayerInput, ShareSet, ShopSide, TagCandidate } from "@/modules/partners/types";
import { Button } from "@/shared/components/ui";
import { ModalDialog } from "@/shared/components/ui/ModalDialog";
import { recordMoneyAction, recordPurchaseAction, savePartnerAction, setSharesAction, tagExistingAction, voidEntryAction } from "./actions";

export const baht = (value: number) => value.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const monthLabel = (date: string) => new Date(`${date.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });

type Option = { id: string; name: string };
interface DialogProps {
  onClose: () => void;
  onSaved: () => void;
}

const amountOf = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[var(--muted)]">{hint}</span>}
    </label>
  );
}

function SaveBar({ error, blocked, label = "บันทึก", onSave, onClose }: { error: string | null; blocked?: string | null; label?: string; onSave: () => Promise<void>; onClose: () => void }) {
  return (
    <div className="space-y-2">
      {blocked && <p className="text-sm text-[var(--muted)]">{blocked}</p>}
      {error && <p role="alert" className="alert-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>ปิด</Button>
        <Button variant="primary" disabled={!!blocked} onClick={onSave} loadingText="กำลังบันทึก...">{label}</Button>
      </div>
    </div>
  );
}

/** รหัสคำขอคงที่ตลอดที่เปิดหน้าต่าง: เน็ตหลุดแล้วกดซ้ำไม่ลงสองครั้ง */
function useSave(onSaved: () => void) {
  const [id] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const save = async (run: (id: string) => Promise<{ error: string | null }>) => {
    setError(null);
    const result = await run(id).catch(() => ({ error: "เชื่อมต่อไม่สำเร็จ กดบันทึกอีกครั้งได้ รายการจะไม่ซ้ำ" }));
    if (result.error) setError(result.error);
    else onSaved();
  };
  return { error, save };
}

// ---------- หุ้นส่วน ----------
export function PartnerDialog({ partner, members, onClose, onSaved }: DialogProps & { partner: Partner | null; members: Array<{ userId: string; label: string }> }) {
  const { error, save } = useSave(onSaved);
  const [name, setName] = useState(partner?.name ?? "");
  const [userId, setUserId] = useState(partner?.userId ?? "");
  const [note, setNote] = useState(partner?.note ?? "");
  const [isActive, setActive] = useState(partner?.isActive ?? true);
  return (
    <ModalDialog open title={partner ? "แก้หุ้นส่วน" : "เพิ่มหุ้นส่วน"} onClose={onClose} dismissOnBackdrop={false}>
      <Field label="ชื่อหุ้นส่วน"><input className="form-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="บัญชีในร้าน (ไม่บังคับ)" hint="ผูกแล้วคนนี้จะเห็นสมุดหุ้นส่วน เงินของทุกคน และเปอร์เซ็นต์ของทุกคน แต่แก้ไม่ได้">
        <select className="form-input" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">ไม่ผูกบัญชี</option>
          {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="หมายเหตุ (ไม่บังคับ)"><input className="form-input" value={note} maxLength={200} placeholder="เช่น ลงแรงเป็นหลัก" onChange={(e) => setNote(e.target.value)} /></Field>
      {partner && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={isActive} onChange={(e) => setActive(e.target.checked)} /> ยังเป็นหุ้นส่วนอยู่
        </label>
      )}
      <SaveBar error={error} blocked={name.trim() ? null : "ใส่ชื่อก่อน"} onClose={onClose} onSave={() => save((id) => savePartnerAction({ id: partner?.id ?? id, name, userId: userId || null, note, isActive }))} />
    </ModalDialog>
  );
}

// ---------- เปอร์เซ็นต์ ----------
export function SharesDialog({ partners, current, shareSets, thisMonth, onClose, onSaved }: DialogProps & { partners: Partner[]; current: ShareSet | null; shareSets: ShareSet[]; thisMonth: string }) {
  const { error, save } = useSave(onSaved);
  const hasSets = shareSets.length > 0;
  const [months] = useState(() => shareMonthOptions(shareSets, thisMonth, Date.now()));
  const [month, setMonth] = useState(hasSets ? addMonths(thisMonth, 1) : thisMonth);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries((current?.items ?? []).map((i) => [i.partnerId, String(i.percent)])));
  const items = partners.filter((p) => p.isActive && (values[p.id] ?? "").trim() !== "").map((p) => ({ partnerId: p.id, percent: amountOf(values[p.id]) }));
  return (
    <ModalDialog open title="ตั้งเปอร์เซ็นต์ที่ตกลงกัน" description="รวมกันต้องได้ 100% พอดี" onClose={onClose} dismissOnBackdrop={false}>
      <Field label="เริ่มใช้เดือน" hint={hasSets ? "เดือนที่ผ่านมาแล้วใช้เปอร์เซ็นต์เดิม ไม่เปลี่ยนตาม" : "ชุดแรกเลือกเดือนที่เริ่มหุ้นกันได้"}>
        <select className="form-input" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </Field>
      {partners.filter((p) => p.isActive).map((p) => (
        <Field key={p.id} label={`${p.name} (%)`}>
          <input type="number" inputMode="decimal" min="0" max="100" step="0.01" className="form-input" value={values[p.id] ?? ""} onChange={(e) => setValues({ ...values, [p.id]: e.target.value })} />
        </Field>
      ))}
      <SaveBar error={error} blocked={checkShares(items)} onClose={onClose} onSave={() => save((id) => setSharesAction({ id, month, items, note: "" }))} />
    </ModalDialog>
  );
}

// ---------- เงินเข้า ถอน จ่ายคืน ----------
const MONEY_OPTIONS: Array<{ kind: PartnerEntryKind; label: string; hint: string }> = [
  { kind: "investment", label: "เอาเงินมาลงทุน", hint: "นับเป็นเงินลงทุนของคนนี้ ไม่นับเป็นรายรับของร้าน" },
  { kind: "loan", label: "ให้ร้านยืม", hint: "ร้านต้องคืน ไม่นับเป็นเงินลงทุน" },
  { kind: "repayment", label: "ร้านจ่ายคืน", hint: "คืนเงินที่ยืมหรือเงินที่ออกแทนร้าน ไม่นับเป็นรายจ่ายอีกรอบ" },
  { kind: "withdrawal", label: "ถอนเงินออก", hint: "หักจากเงินของคนนี้ ไม่นับเป็นรายจ่ายของร้าน" },
];

export function MoneyDialog({ partners, owed, today, onClose, onSaved }: DialogProps & { partners: Partner[]; owed: Record<string, number>; today: string }) {
  const { error, save } = useSave(onSaved);
  const [kind, setKind] = useState<PartnerEntryKind>("investment");
  const [partnerId, setPartnerId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [throughDrawer, setThroughDrawer] = useState(false);
  const [description, setDescription] = useState("");
  const out = kind === "repayment" || kind === "withdrawal";
  const drawer = throughDrawer && date === today;
  const blocked = !partnerId ? "เลือกหุ้นส่วน" : !(amountOf(amount) > 0) ? "ใส่จำนวนเงิน" : null;
  return (
    <ModalDialog open title="บันทึกเงินของหุ้นส่วน" onClose={onClose} dismissOnBackdrop={false}>
      <Field label="รายการ" hint={MONEY_OPTIONS.find((o) => o.kind === kind)?.hint}>
        <select className="form-input" value={kind} onChange={(e) => setKind(e.target.value as PartnerEntryKind)}>
          {MONEY_OPTIONS.map((o) => <option key={o.kind} value={o.kind}>{o.label}</option>)}
        </select>
      </Field>
      <Field label="หุ้นส่วน" hint={kind === "repayment" && partnerId ? `ร้านค้างคนนี้อยู่ ${baht(owed[partnerId] ?? 0)} บาท` : undefined}>
        <select className="form-input" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
          <option value="">เลือกหุ้นส่วน</option>
          {partners.filter((p) => p.isActive || out).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="จำนวนเงิน (บาท)"><input type="number" inputMode="decimal" min="0.01" step="0.01" className="form-input" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Field label="วันที่"><input type="date" className="form-input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={drawer} disabled={date !== today} onChange={(e) => setThroughDrawer(e.target.checked)} />
        <span>
          {out ? "หยิบเงินสดออกจากลิ้นชัก" : "ใส่เงินสดลงลิ้นชัก"}
          <span className="block text-xs text-[var(--muted)]">{date === today ? "ระบบปรับยอดลิ้นชักให้ ต้องเปิดรอบเงินสดอยู่ ถ้าโอนไม่ต้องเลือก" : "เลือกได้เฉพาะรายการของวันนี้"}</span>
        </span>
      </label>
      <Field label="คำอธิบาย (ไม่บังคับ)"><input className="form-input" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} /></Field>
      <SaveBar error={error} blocked={blocked} onClose={onClose} onSave={() => save((id) => recordMoneyAction({ id, partnerId, kind, amount: amountOf(amount), date, throughDrawer: drawer, description }))} />
    </ModalDialog>
  );
}

// ---------- ใครจ่าย ----------
type PayerRow = { partnerId: string; amount: string; refund: boolean };

/** แบ่งยอดบิลว่าใครจ่าย · จ่ายคนเดียวไม่ต้องใส่ยอด */
function usePayers(total: number) {
  const [rows, setRows] = useState<PayerRow[]>([{ partnerId: "", amount: "", refund: false }]);
  const [shop, setShop] = useState("");
  const single = rows.length === 1 && shop.trim() === "";
  const shopAmount = shop.trim() === "" ? 0 : amountOf(shop);
  const payers: PayerInput[] = rows.map((r) => ({ partnerId: r.partnerId, amount: single ? total : amountOf(r.amount), refund: r.refund }));
  const blocked = !(total > 0) ? "ใส่ยอดบิล" : rows.some((r) => !r.partnerId) ? "เลือกคนที่จ่าย" : checkSplit(total, shopAmount, payers);
  return { rows, setRows, shop, setShop, single, shopAmount, payers, blocked };
}

function PayerFields({ partners, state }: { partners: Partner[]; state: ReturnType<typeof usePayers> }) {
  const { rows, setRows, shop, setShop, single } = state;
  const update = (index: number, patch: Partial<PayerRow>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const active = partners.filter((p) => p.isActive);
  return (
    <fieldset className="space-y-3 rounded-lg border border-[var(--border)] p-3">
      <legend className="px-1 text-sm font-semibold text-[var(--ink)]">ใครจ่าย</legend>
      {rows.map((row, index) => (
        <div key={index} className="space-y-2 border-b border-[var(--border)] pb-3 last:border-0">
          <div className="flex gap-2">
            <select aria-label={`คนจ่ายที่ ${index + 1}`} className="form-input" value={row.partnerId} onChange={(e) => update(index, { partnerId: e.target.value })}>
              <option value="">เลือกหุ้นส่วน</option>
              {active.filter((p) => p.id === row.partnerId || !rows.some((r) => r.partnerId === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {!single && <input aria-label={`ยอดที่คนที่ ${index + 1} จ่าย`} type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="บาท" className="form-input" value={row.amount} onChange={(e) => update(index, { amount: e.target.value })} />}
            {rows.length > 1 && <button type="button" className="btn-secondary min-h-11 shrink-0" onClick={() => setRows(rows.filter((_, i) => i !== index))}>เอาออก</button>}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={row.refund} onChange={(e) => update(index, { refund: e.target.checked })} /> ให้ร้านคืนเงินทีหลัง (ไม่นับเป็นเงินลงทุน)
          </label>
        </div>
      ))}
      {rows.length < active.length && <button type="button" className="btn-secondary min-h-11" onClick={() => setRows([...rows, { partnerId: "", amount: "", refund: false }])}>มีคนอื่นช่วยจ่าย</button>}
      <Field label="ร้านจ่ายเองด้วย (บาท ไม่บังคับ)" hint="เฉพาะเงินโอนจากบัญชีร้าน ส่วนที่หยิบจากลิ้นชักให้ลงเป็นรายจ่ายเงินสดแยกที่หน้าบัญชี">
        <input type="number" inputMode="decimal" min="0" step="0.01" className="form-input" value={shop} onChange={(e) => setShop(e.target.value)} />
      </Field>
    </fieldset>
  );
}

export function PurchaseDialog({ partners, categories, today, onClose, onSaved }: DialogProps & { partners: Partner[]; categories: Option[]; today: string }) {
  const { error, save } = useSave(onSaved);
  const [side, setSide] = useState<ShopSide>("expense");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [total, setTotal] = useState("");
  const [date, setDate] = useState(today);
  const [life, setLife] = useState("");
  const state = usePayers(amountOf(total));
  const blocked = !description.trim() ? "ใส่ว่าซื้ออะไรหรือจ่ายอะไร" : side === "expense" && !categoryId ? "เลือกหมวดรายจ่าย" : state.blocked;
  return (
    <ModalDialog open title="หุ้นส่วนจ่ายให้ร้าน" description="ลงที่นี่ครั้งเดียว ระบบลงฝั่งร้านให้ด้วย เงินสดในลิ้นชักไม่ลด" onClose={onClose} dismissOnBackdrop={false}>
      <Field label="ซื้ออะไร หรือจ่ายอะไร"><input className="form-input" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="เป็นของแบบไหน" hint={side === "expense" ? "นับเป็นรายจ่ายของร้านตามวันที่ซื้อ" : "ลงเป็นเงินลงทุนเริ่มต้นในหน้าจุดคุ้มทุน ไม่หักเป็นรายจ่ายของเดือนนี้"}>
        <select className="form-input" value={side} onChange={(e) => setSide(e.target.value as ShopSide)}>
          <option value="expense">ของใช้หรือค่าใช้จ่ายทั่วไป</option>
          <option value="startup">ตกแต่งร้าน เครื่องใหญ่ อุปกรณ์</option>
        </select>
      </Field>
      {side === "expense" ? (
        <>
        <Field label="หมวดรายจ่าย">
          <select className="form-input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">เลือกหมวด</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {/* ร้านเปิดใหม่ยังไม่มีหมวด ถ้าไม่บอกทางจะบันทึกไม่ได้โดยไม่รู้สาเหตุ */}
        {categories.length === 0 && (
          <p className="text-xs text-amber-800">
            ร้านยังไม่มีหมวดรายจ่าย <a href="/accounting" className="font-bold underline">เพิ่มหมวดหมู่ที่หน้าบัญชี</a> ก่อน แล้วกลับมาลงรายการนี้
          </p>
        )}
        </>
      ) : (
        <Field label="ใช้ได้กี่เดือน (ไม่บังคับ)"><input type="number" inputMode="numeric" min="1" max="600" step="1" className="form-input" value={life} onChange={(e) => setLife(e.target.value)} /></Field>
      )}
      <Field label="ยอดบิลทั้งหมด (บาท)"><input type="number" inputMode="decimal" min="0.01" step="0.01" className="form-input" value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
      <Field label="วันที่"><input type="date" className="form-input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      <PayerFields partners={partners} state={state} />
      <SaveBar
        error={error}
        blocked={blocked}
        onClose={onClose}
        onSave={() => save((id) => recordPurchaseAction({ id, side, categoryId: categoryId || null, description, total: amountOf(total), shopAmount: state.shopAmount, date, lifeMonths: life.trim() ? Number(life) : null, payers: state.payers }))}
      />
    </ModalDialog>
  );
}

export function TagDialog({ partners, candidates, initialId, onClose, onSaved }: DialogProps & { partners: Partner[]; candidates: TagCandidate[]; initialId: string | null }) {
  const { error, save } = useSave(onSaved);
  const [targetId, setTargetId] = useState(initialId ?? "");
  const target = candidates.find((c) => c.id === targetId) ?? null;
  const state = usePayers(target?.amount ?? Number.NaN);
  return (
    <ModalDialog open title="ระบุว่าใครจ่าย" description="รายจ่ายแบบโอน บิลซื้อที่จ่ายแบบโอน และเงินลงทุนเริ่มต้นที่ลงไว้แล้ว รายจ่ายของร้านไม่เพิ่ม" onClose={onClose} dismissOnBackdrop={false}>
      <Field label="รายการ">
        <select className="form-input" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          <option value="">เลือกรายการ</option>
          {candidates.map((c) => <option key={c.id} value={c.id}>{`${c.date ?? "เงินลงทุนเริ่มต้น"} · ${c.label} · ${baht(c.amount)}`}</option>)}
        </select>
      </Field>
      {target && <PayerFields partners={partners} state={state} />}
      <SaveBar error={error} blocked={target ? state.blocked : "เลือกรายการก่อน"} onClose={onClose} onSave={() => save((id) => tagExistingAction({ id, side: target!.side, targetId, total: target!.amount, shopAmount: state.shopAmount, payers: state.payers }))} />
    </ModalDialog>
  );
}

// ---------- ยกเลิก ----------
export function VoidDialog({ entry, groupSize, onClose, onSaved }: DialogProps & { entry: PartnerEntry; groupSize: number }) {
  const { error, save } = useSave(onSaved);
  const [reason, setReason] = useState("");
  const [removeShopSide, setRemove] = useState(entry.createdShopSide);
  return (
    <ModalDialog open title="ยกเลิกรายการ" size="sm" onClose={onClose} dismissOnBackdrop={false}>
      <p className="text-sm text-[var(--ink)]">{entry.description} · {baht(entry.amount)} บาท</p>
      {groupSize > 1 && <p className="text-sm text-amber-800">บิลนี้มี {groupSize} คนจ่าย จะยกเลิกของทุกคนพร้อมกัน</p>}
      {entry.throughDrawer && <p className="text-sm text-[var(--muted)]">ถ้ายังอยู่ในรอบเงินสดเดิม ระบบจะปรับยอดลิ้นชักกลับให้</p>}
      {entry.createdShopSide && (
        <fieldset className="space-y-1 text-sm">
          <label className="flex min-h-11 items-center gap-2"><input type="radio" name="void-side" checked={removeShopSide} onChange={() => setRemove(true)} /> ลงผิดทั้งรายการ ลบออกจากฝั่งร้านด้วย</label>
          <label className="flex min-h-11 items-center gap-2"><input type="radio" name="void-side" checked={!removeShopSide} onChange={() => setRemove(false)} /> ผิดแค่คนจ่าย เก็บรายการฝั่งร้านไว้</label>
        </fieldset>
      )}
      <Field label="เหตุผล" hint="รายการยังอยู่ในประวัติ ไม่ถูกลบหาย"><input className="form-input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
      <SaveBar error={error} label="ยกเลิกรายการนี้" blocked={reason.trim() ? null : "ใส่เหตุผลก่อน"} onClose={onClose} onSave={() => save(() => voidEntryAction({ groupId: entry.groupId, reason, removeShopSide: entry.createdShopSide && removeShopSide }))} />
    </ModalDialog>
  );
}
