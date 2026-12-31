"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ENTRY_KIND_LABELS, shareSetForMonth, type PartnerSummary } from "@/modules/partners/ledger";
import type { LedgerEvent, Partner, PartnerEntry, ShareSet, TagCandidate } from "@/modules/partners/types";
import { compressImage } from "@/shared/services/image";
import { attachReceiptAction } from "./actions";
import { baht, MoneyDialog, monthLabel, PartnerDialog, PurchaseDialog, SharesDialog, TagDialog, VoidDialog } from "./PartnerDialogs";

interface Props {
  canEdit: boolean;
  today: string;
  partners: Partner[];
  summaries: PartnerSummary[];
  shareSets: ShareSet[];
  entries: PartnerEntry[];
  events: LedgerEvent[];
  page: number;
  totalPages: number;
  categories: Array<{ id: string; name: string }>;
  candidates: TagCandidate[];
  initialTagId: string | null;
  members: Array<{ userId: string; label: string }>;
}

type Dialog = { type: "partner"; partner: Partner | null } | { type: "shares" } | { type: "money" } | { type: "purchase" } | { type: "tag" } | { type: "void"; entry: PartnerEntry };

const SOURCE_LABELS: Record<PartnerEntry["source"], string> = { money: "เงิน", expense: "จ่ายแทนร้าน", startup: "ของชิ้นใหญ่ ตกแต่ง" };
const EVENT_LABELS: Record<string, string> = { partner_added: "เพิ่มหุ้นส่วน", partner_updated: "แก้หุ้นส่วน", shares_set: "ตั้งเปอร์เซ็นต์", entry_added: "ลงรายการ", entry_voided: "ยกเลิกรายการ" };
const percent = (value: number | null) => (value === null ? "–" : `${value.toLocaleString("th-TH", { maximumFractionDigits: 2 })}%`);

function eventText(event: LedgerEvent, names: Map<string, string>): string {
  const d = event.detail;
  const what = event.action === "partner_added" ? d.name
    : event.action === "partner_updated" ? names.get(String(d.partnerId))
    : event.action === "shares_set" ? `เริ่ม ${monthLabel(String(d.effectiveFrom))}`
    : [d.description, typeof d.total === "number" ? `${baht(d.total)} บาท` : null, d.reason].filter(Boolean).join(" · ");
  return `${EVENT_LABELS[event.action] ?? event.action}${what ? `: ${String(what)}` : ""}`;
}

export function PartnerBookView(props: Props) {
  const { canEdit, today, partners, summaries, shareSets, entries, events, page, totalPages, categories, candidates, members } = props;
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(props.initialTagId && canEdit ? { type: "tag" } : null);
  const names = new Map(partners.map((p) => [p.id, p.name]));
  const hasActive = partners.some((p) => p.isActive);
  const month = today.slice(0, 7);
  const upcoming = shareSets.filter((s) => s.effectiveFrom.slice(0, 7) > month);
  const total = (key: "invested" | "withdrawn" | "net" | "owed") => summaries.reduce((sum, s) => sum + Math.round(s[key] * 100), 0) / 100;
  const close = () => setDialog(null);
  const saved = () => {
    setDialog(null);
    router.refresh();
  };
  const dialogProps = { onClose: close, onSaved: saved };

  return (
    <section className="page-shell max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--ink)]">สมุดหุ้นส่วน</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">ใครออกเงินให้ร้านเท่าไร ร้านค้างใคร และเปอร์เซ็นต์ที่ตกลงกัน เห็นเฉพาะเจ้าของร้านและหุ้นส่วน</p>
      </header>

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {hasActive && <button type="button" className="btn-primary min-h-11" onClick={() => setDialog({ type: "purchase" })}>หุ้นส่วนจ่ายให้ร้าน</button>}
          {partners.length > 0 && <button type="button" className="btn-secondary min-h-11" onClick={() => setDialog({ type: "money" })}>เงินเข้า ถอน จ่ายคืน</button>}
          {hasActive && candidates.length > 0 && <button type="button" className="btn-secondary min-h-11" onClick={() => setDialog({ type: "tag" })}>ระบุคนจ่ายให้รายการเดิม</button>}
          {hasActive && <button type="button" className="btn-secondary min-h-11" onClick={() => setDialog({ type: "shares" })}>ตั้งเปอร์เซ็นต์</button>}
          <button type="button" className={`${partners.length ? "btn-secondary" : "btn-primary"} min-h-11`} onClick={() => setDialog({ type: "partner", partner: null })}>เพิ่มหุ้นส่วน</button>
        </div>
      )}

      {partners.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">ยังไม่มีหุ้นส่วน เพิ่มชื่อทุกคนก่อน รวมตัวคุณเองด้วย</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full text-sm">
            <thead className="text-xs text-[var(--muted)]">
              <tr className="border-b border-[var(--border)]">
                <th className="px-3 py-2 text-left">หุ้นส่วน</th>
                <th className="px-3 py-2 text-right">ลงทุนแล้ว</th>
                <th className="px-3 py-2 text-right">ถอนแล้ว</th>
                <th className="px-3 py-2 text-right">คงเหลือ</th>
                <th className="px-3 py-2 text-right">ร้านค้างคืน</th>
                <th className="px-3 py-2 text-right">% ตามเงินจริง</th>
                <th className="px-3 py-2 text-right">% ที่ตกลง</th>
                {canEdit && <th className="px-3 py-2"><span className="sr-only">แก้</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] tabular-nums">
              {summaries.map((s) => (
                <tr key={s.partner.id}>
                  <td className="px-3 py-2">
                    <span className="font-semibold text-[var(--ink)]">{s.partner.name}</span>
                    {!s.partner.isActive && <span className="ml-2 text-xs text-[var(--muted)]">ออกแล้ว</span>}
                    {s.partner.note && <span className="block text-xs text-[var(--muted)]">{s.partner.note}</span>}
                  </td>
                  <td className="px-3 py-2 text-right">{baht(s.invested)}</td>
                  <td className="px-3 py-2 text-right">{baht(s.withdrawn)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{baht(s.net)}</td>
                  <td className="px-3 py-2 text-right">{s.owed < 0 ? `คืนเกิน ${baht(-s.owed)}` : baht(s.owed)}</td>
                  <td className="px-3 py-2 text-right">{percent(s.realPercent)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{percent(s.agreedPercent)}</td>
                  {canEdit && <td className="px-3 py-2 text-right"><button type="button" className="min-h-11 px-2 text-sm underline" onClick={() => setDialog({ type: "partner", partner: s.partner })}>แก้</button></td>}
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-3 py-2">รวม</td>
                <td className="px-3 py-2 text-right">{baht(total("invested"))}</td>
                <td className="px-3 py-2 text-right">{baht(total("withdrawn"))}</td>
                <td className="px-3 py-2 text-right">{baht(total("net"))}</td>
                <td className="px-3 py-2 text-right">{baht(total("owed"))}</td>
                <td colSpan={canEdit ? 3 : 2} />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {partners.length > 0 && <p className="text-sm text-[var(--muted)]">% ตามเงินจริงมีไว้เทียบเท่านั้น ลงเงินเพิ่มแล้ว % ที่ตกลงไม่เปลี่ยนเอง</p>}
      {upcoming.map((set) => (
        <p key={set.id} className="text-sm text-[var(--ink)]">เริ่ม {monthLabel(set.effectiveFrom)}: {set.items.map((i) => `${names.get(i.partnerId) ?? "?"} ${percent(i.percent)}`).join(" · ")}</p>
      ))}

      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-[var(--ink)]">รายการ</h2>
        {entries.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">ยังไม่มีรายการ</p>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {entries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className={`min-w-0 ${entry.voidedAt ? "text-[var(--muted)] line-through" : ""}`}>
                  <p className="font-semibold">{names.get(entry.partnerId) ?? "?"} · {ENTRY_KIND_LABELS[entry.kind]} · {entry.description}</p>
                  <p className="text-xs text-[var(--muted)]">{entry.date} · {SOURCE_LABELS[entry.source]}{entry.throughDrawer ? " · ผ่านลิ้นชัก" : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`font-semibold tabular-nums ${entry.voidedAt ? "text-[var(--muted)] line-through" : ""}`}>{entry.kind === "withdrawal" || entry.kind === "repayment" ? "−" : "+"}{baht(entry.amount)}</span>
                  {entry.voidedAt ? (
                    <span className="text-xs text-[var(--muted)]">ยกเลิก: {entry.voidReason}</span>
                  ) : canEdit && (
                    <>
                      {entry.transactionId && <ReceiptButton transactionId={entry.transactionId} />}
                      <button type="button" className="min-h-11 px-2 text-sm text-red-700 underline" onClick={() => setDialog({ type: "void", entry })}>ยกเลิก</button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {totalPages > 1 && (
          <nav aria-label="หน้ารายการ" className="flex items-center justify-between text-sm">
            {page > 1 ? <Link className="btn-secondary" href={`/partners?page=${page - 1}`}>ก่อนหน้า</Link> : <span />}
            <span>หน้า {page} จาก {totalPages}</span>
            {page < totalPages ? <Link className="btn-secondary" href={`/partners?page=${page + 1}`}>ถัดไป</Link> : <span />}
          </nav>
        )}
      </div>

      <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
        <summary className="min-h-11 cursor-pointer font-semibold">ประวัติการแก้ และเปอร์เซ็นต์ที่เคยใช้</summary>
        <ul className="mt-2 space-y-1">
          {shareSets.map((set) => (
            <li key={set.id}>ตั้งแต่ {monthLabel(set.effectiveFrom)}: {set.items.map((i) => `${names.get(i.partnerId) ?? "?"} ${percent(i.percent)}`).join(" · ")}</li>
          ))}
        </ul>
        <ul className="mt-3 space-y-1 text-[var(--muted)]">
          {events.map((event) => (
            <li key={event.id}>{new Date(event.createdAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" })} · {eventText(event, names)}</li>
          ))}
        </ul>
      </details>

      {dialog?.type === "partner" && <PartnerDialog {...dialogProps} partner={dialog.partner} members={members} />}
      {dialog?.type === "shares" && <SharesDialog {...dialogProps} partners={partners} current={shareSetForMonth(shareSets, "9999-12")} shareSets={shareSets} thisMonth={month} />}
      {dialog?.type === "money" && <MoneyDialog {...dialogProps} partners={partners} owed={Object.fromEntries(summaries.map((s) => [s.partner.id, s.owed]))} today={today} />}
      {dialog?.type === "purchase" && <PurchaseDialog {...dialogProps} partners={partners} categories={categories} today={today} />}
      {dialog?.type === "tag" && <TagDialog {...dialogProps} partners={partners} candidates={candidates} initialId={props.initialTagId} />}
      {dialog?.type === "void" && <VoidDialog {...dialogProps} entry={dialog.entry} groupSize={entries.filter((e) => e.groupId === dialog.entry.groupId && !e.voidedAt).length} />}
    </section>
  );
}

/** แนบรูปใบเสร็จทีละรูป รูปไปอยู่กับรายจ่ายในหน้าบัญชี */
function ReceiptButton({ transactionId }: { transactionId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setState("busy");
    setError(null);
    const result = await (async () => {
      const blob = await compressImage(file, { maxDim: 2000, quality: 0.9 });
      const form = new FormData();
      form.append("imageId", crypto.randomUUID());
      form.append("file", new File([blob], "receipt.jpg", { type: "image/jpeg" }));
      return attachReceiptAction(transactionId, form);
    })().catch((e: unknown) => ({ error: e instanceof Error ? e.message : "แนบรูปไม่สำเร็จ" }));
    setError(result.error);
    setState(result.error ? "idle" : "done");
  };
  return (
    <>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="min-h-11 px-2 text-sm underline" disabled={state === "busy"} onClick={() => input.current?.click()}>
        {state === "busy" ? "กำลังแนบ..." : state === "done" ? "แนบแล้ว เพิ่มอีก" : "แนบใบเสร็จ"}
      </button>
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </>
  );
}
