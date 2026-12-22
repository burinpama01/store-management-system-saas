"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, useConfirm } from "@/shared/components/ui";
import {
  APPROVAL_KIND_LABEL,
  APPROVAL_STATE_LABEL,
  formatBahtShort,
  type ApprovalItem,
  type ApprovalKind,
} from "@/modules/approvals/items";
import { decideApprovalAction, getAdvanceCapAction, getLeaveImageAction } from "./actions";

type Tab = "pending" | "done";
type Filter = "all" | ApprovalKind;

const STATE_CLASS: Record<ApprovalItem["state"], string> = {
  pending: "text-amber-700",
  approved: "text-green-700",
  rejected: "text-red-600",
  cancelled: "text-gray-500",
};

export function ApprovalCenter(props: {
  storeName: string;
  pending: ApprovalItem[];
  done: ApprovalItem[];
  errors: string[];
  kinds: ApprovalKind[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("pending");
  const [filter, setFilter] = useState<Filter>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const source = tab === "pending" ? props.pending : props.done;
  const list = filter === "all" ? source : source.filter((i) => i.kind === filter);
  const all = [...props.pending, ...props.done];
  const open = openKey ? all.find((i) => `${i.kind}:${i.id}` === openKey) ?? null : null;

  if (open) {
    return (
      <ApprovalDetail
        key={openKey}
        item={open}
        onBack={() => setOpenKey(null)}
        onDone={(msg) => {
          setOpenKey(null);
          setNotice(msg);
          router.refresh();
        }}
      />
    );
  }

  return (
    <div className="page-shell mx-auto max-w-2xl space-y-3">
      <div>
        <h1 className="text-xl font-bold text-[var(--ink)]">รออนุมัติ</h1>
        <p className="text-xs text-[var(--muted)]">{props.storeName} · {props.kinds.map((k) => APPROVAL_KIND_LABEL[k]).join(" · ")}</p>
      </div>

      {notice && (
        <p className="rounded-lg bg-green-50 px-4 py-2 text-sm text-green-700" aria-live="polite">
          {notice}
        </p>
      )}
      {props.errors.map((e) => (
        <p key={e} className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">
          {e} — ลองรีเฟรชหน้า
        </p>
      ))}

      <div role="tablist" className="grid grid-cols-2 border-b border-[var(--border)]">
        {(["pending", "done"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`min-h-11 rounded-none text-sm ${tab === t ? "font-bold text-[var(--tenant-primary)] shadow-[inset_0_-3px_0_var(--tenant-primary)]" : "text-[var(--muted)]"}`}
          >
            {t === "pending" ? `รอ (${props.pending.length})` : "เสร็จแล้ว"}
          </button>
        ))}
      </div>

      {props.kinds.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {(["all", ...props.kinds] as Filter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`min-h-9 rounded-full border px-3 text-sm ${filter === f ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] font-bold text-[var(--tenant-primary-strong)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)]"}`}
            >
              {f === "all" ? "ทั้งหมด" : APPROVAL_KIND_LABEL[f]}
            </button>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">
          {tab === "pending" ? "ไม่มีคำขอค้าง" : "ยังไม่มีคำขอที่ดำเนินการแล้ว"}
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((i) => (
            <li key={`${i.kind}:${i.id}`}>
              <button
                onClick={() => {
                  setNotice(null);
                  setOpenKey(`${i.kind}:${i.id}`);
                }}
                className="flex w-full items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left hover:border-[var(--tenant-primary)]"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-[var(--ink)]">{i.title}</span>
                  <span className="block truncate text-sm text-[var(--ink)]">{i.employeeName}</span>
                  <span className="block text-xs text-[var(--muted)]">{i.subtitle}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-bold text-[var(--tenant-primary)]">{i.highlight}</span>
                  {tab === "done" && <span className={`block text-xs font-semibold ${STATE_CLASS[i.state]}`}>{APPROVAL_STATE_LABEL[i.state]}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ApprovalDetail(props: { item: ApprovalItem; onBack: () => void; onDone: (msg: string) => void }) {
  const { item } = props;
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [cap, setCap] = useState<{ available: number | null; cashShort: boolean; failed?: boolean } | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const isPendingItem = item.state === "pending";

  useEffect(() => {
    if (item.kind !== "advance" || item.state !== "pending") return;
    let alive = true;
    getAdvanceCapAction(item.id).then((r) => {
      if (!alive) return;
      setCap(r.error ? { available: null, cashShort: false, failed: true } : { available: r.available, cashShort: r.cashShort });
    });
    return () => {
      alive = false;
    };
  }, [item.id, item.kind, item.state]);

  function decide(decision: "approve" | "reject") {
    setError(null);
    startTransition(async () => {
      const r = await decideApprovalAction(item.kind, item.id, decision, decision === "reject" ? note : undefined);
      if (r.error) setError(r.error);
      else props.onDone(`${decision === "approve" ? "อนุมัติ" : "ปฏิเสธ"}${item.title}ของ ${item.employeeName} แล้ว`);
    });
  }

  async function approve() {
    if (item.kind === "advance" && item.amount !== undefined) {
      const ok = await confirm({
        title: "ยืนยันจ่ายเงินเบิก",
        message: `จ่าย ${formatBahtShort(item.amount)} ให้ ${item.employeeName} เป็น${item.payMethod === "transfer" ? "เงินโอน" : "เงินสดจากลิ้นชัก"} และหักจากค่าแรงรอบนี้`,
        confirmLabel: "ยืนยันจ่าย",
      });
      if (!ok) return;
    }
    decide("approve");
  }

  return (
    <div className="page-shell mx-auto flex min-h-full max-w-2xl flex-col">
      {confirmDialog}
      <div className="relative flex min-h-12 items-center justify-center border-b border-[var(--border)]">
        <button onClick={props.onBack} className="absolute left-0 min-h-11 px-2 text-sm font-semibold text-[var(--tenant-primary)]" aria-label="กลับ">
          ‹ กลับ
        </button>
        <h1 className="text-base font-bold text-[var(--ink)]">{item.title}</h1>
      </div>

      <div className="flex-1 space-y-3 py-4">
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-[var(--muted)]">พนักงาน</dt>
          <dd className="font-semibold text-[var(--ink)]">{item.employeeName}</dd>
          {item.fields.map((f) => (
            <FieldRow key={f.label} label={f.label} value={f.value} />
          ))}
          {item.kind === "advance" && isPendingItem && (
            <FieldRow label="เบิกได้สูงสุด" value={cap ? (cap.failed ? "คำนวณไม่ได้ (ระบบจะตรวจอีกครั้งตอนยืนยัน)" : cap.available === null ? "—" : formatBahtShort(cap.available)) : "กำลังคำนวณ…"} />
          )}
          {!isPendingItem && (
            <>
              <dt className="text-[var(--muted)]">สถานะ</dt>
              <dd className={`font-semibold ${STATE_CLASS[item.state]}`}>{APPROVAL_STATE_LABEL[item.state]}</dd>
              {item.decisionNote && <FieldRow label="หมายเหตุ" value={item.decisionNote} />}
            </>
          )}
        </dl>

        {item.kind === "advance" && isPendingItem && (
          <p className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[#5e3d00]">
            กดยืนยันแล้วระบบบันทึกว่าจ่ายเงิน{item.payMethod === "transfer" ? "" : " ตัดเงินสดในลิ้นชัก"} และหักจากค่าแรงรอบนี้
            {cap && cap.available !== null && item.amount !== undefined && item.amount > cap.available ? " · ยอดเกินที่เบิกได้ตอนนี้ ยืนยันไม่ได้" : ""}
            {cap?.cashShort ? " · เงินสดในลิ้นชักไม่พอ ยืนยันไม่ได้" : ""}
          </p>
        )}
        {item.kind === "backdate" && isPendingItem && (
          <p className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[#5e3d00]">กดยืนยันแล้วระบบบันทึกเวลาให้ และคิดค่าแรงตามเวลานี้</p>
        )}
        {item.kind === "leave" && item.hasImage && <LeaveImage id={item.id} />}
        {item.kind === "leave" && isPendingItem && (
          <p className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[#5e3d00]">
            กดยืนยันแล้วระบบลงวันลาให้ทุกวันในช่วงนี้ ไม่นับเป็นขาดงาน
            {item.overlap ? ` · ${item.overlap}` : ""}
          </p>
        )}
        {item.isOwn && isPendingItem && (
          <p className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-600">นี่เป็นคำขอของคุณเอง ให้ผู้อนุมัติคนอื่นกด</p>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

        {rejecting && (
          <label className="block text-sm text-[var(--ink-2)]">
            เหตุผลที่ปฏิเสธ (ไม่บังคับ พนักงานจะเห็นข้อความนี้)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              autoFocus
              className="mt-1 block w-full min-h-11 rounded-lg border border-gray-300 px-3"
              style={{ fontSize: 16 }}
            />
          </label>
        )}
      </div>

      {isPendingItem && !item.isOwn && (
        <div className="sticky bottom-0 grid grid-cols-2 gap-3 border-t border-[var(--border)] bg-[var(--surface)] py-3">
          {rejecting ? (
            <>
              <Button variant="secondary" disabled={isPending} onClick={() => setRejecting(false)} className="min-h-12">
                ยกเลิก
              </Button>
              <Button variant="danger" loading={isPending} onClick={() => decide("reject")} className="min-h-12">
                ยืนยันปฏิเสธ
              </Button>
            </>
          ) : (
            <>
              <button
                disabled={isPending}
                onClick={() => setRejecting(true)}
                className="min-h-12 rounded-xl border-[1.5px] border-red-600 font-bold text-red-600 disabled:opacity-50"
              >
                ปฏิเสธ
              </button>
              <Button variant="primary" loading={isPending} onClick={approve} className="min-h-12 font-bold">
                ยืนยัน
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function LeaveImage({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getLeaveImageAction(id).then((r) => {
      if (!alive) return;
      if (r.url) setUrl(r.url);
      else setError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [id]);
  if (error) return <p className="text-sm text-red-600">รูปแนบ: {error}</p>;
  if (!url) return <p className="text-sm text-[var(--muted)]">กำลังโหลดรูปแนบ…</p>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- ลิงก์ชั่วคราวจาก bucket ส่วนตัว
    <img src={url} alt="รูปแนบคำขอลา" onError={() => setError("โหลดรูปไม่ได้ กลับแล้วเปิดคำขอใหม่")} className="max-h-[60vh] w-full rounded-lg border border-[var(--border)] object-contain" />
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-[var(--muted)]">{label}</dt>
      <dd className="whitespace-pre-wrap break-words font-semibold text-[var(--ink)]">{value}</dd>
    </>
  );
}
