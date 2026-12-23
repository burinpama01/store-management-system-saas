"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, useConfirm } from "@/shared/components/ui";
import { compressImage } from "@/shared/services/image";
import { APPROVAL_STATE_LABEL, LEAVE_TYPE_LABEL, leaveDayCount, type ApprovalItem, type LeaveType } from "@/modules/approvals/items";
import { decideBackdateRequestAction } from "../attendance/actions";
import { cancelSalaryAdvanceAction } from "../my-advance/actions";
import { cancelLeaveAction, requestLeaveAction } from "./actions";

const STATE_CLASS: Record<ApprovalItem["state"], string> = {
  pending: "text-amber-700",
  approved: "text-green-700",
  rejected: "text-red-600",
  cancelled: "text-gray-500",
};

const TYPES = Object.keys(LEAVE_TYPE_LABEL) as LeaveType[];

function cancelRequest(item: ApprovalItem) {
  if (item.kind === "leave") return cancelLeaveAction(item.id);
  if (item.kind === "backdate") return decideBackdateRequestAction(item.id, "cancel");
  return cancelSalaryAdvanceAction(item.id);
}

export function MyLeaveView(props: { today: string; /** เวลาเข้างานวันนี้ เมื่อยังไม่ได้กดออกงาน */ workingSince: string | null; storeName: string; requests: ApprovalItem[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  const [type, setType] = useState<LeaveType>("sick");
  const [from, setFrom] = useState(props.today);
  const [to, setTo] = useState(props.today);
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const days = from && to && to >= from ? leaveDayCount(from, to) : null;

  function run(action: () => Promise<{ error: string | null }>, ok: string, after?: () => void) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        const r = await action();
        if (r.error) {
          setError(r.error);
          return;
        }
        setNotice(ok);
        after?.();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "ส่งไม่สำเร็จ ลองใหม่อีกครั้ง");
      }
    });
  }

  function submit() {
    run(
      async () => {
        const fd = new FormData();
        fd.set("leaveType", type);
        fd.set("dateFrom", from);
        fd.set("dateTo", to);
        fd.set("reason", reason);
        if (file) {
          const blob = await compressImage(file, { maxDim: 1600, quality: 0.85 });
          fd.set("image", new File([blob], "leave.jpg", { type: "image/jpeg" }));
        }
        return requestLeaveAction(fd);
      },
      "ส่งคำขอลาแล้ว รอผู้จัดการอนุมัติ",
      () => {
        setReason("");
        setFile(null);
        setFileKey((k) => k + 1);
      },
    );
  }

  const input = "mt-1 block w-full min-w-0 max-w-full min-h-11 appearance-none rounded-lg border border-gray-300 bg-white px-3";

  return (
    <div className="page-shell mx-auto max-w-2xl space-y-4">
      {confirmDialog}
      <div>
        <h1 className="text-xl font-bold text-[var(--ink)]">ขอลา</h1>
        <p className="text-xs text-[var(--muted)]">{props.storeName}</p>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</p>}
      {notice && <p aria-live="polite" className="rounded-lg bg-green-50 px-4 py-2 text-sm text-green-700">{notice}</p>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <fieldset>
          <legend className="text-sm text-[var(--ink-2)]">ประเภท</legend>
          <div className="mt-1 grid grid-cols-3 gap-2">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={type === t}
                onClick={() => setType(t)}
                className={`min-h-11 rounded-lg border text-sm ${type === t ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] font-bold text-[var(--tenant-primary-strong)]" : "border-gray-300 text-[var(--ink-2)]"}`}
              >
                {LEAVE_TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0 text-sm text-[var(--ink-2)]">
            ตั้งแต่วันที่
            <input
              type="date"
              required
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                if (e.target.value > to) setTo(e.target.value);
              }}
              className={input}
              style={{ fontSize: 16 }}
            />
          </label>
          <label className="min-w-0 text-sm text-[var(--ink-2)]">
            ถึงวันที่
            <input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} className={input} style={{ fontSize: 16 }} />
          </label>
        </div>
        {days !== null && <p className="text-sm font-semibold text-[var(--ink)]">รวม {days} วัน</p>}
        {props.workingSince && days !== null && from <= props.today && to >= props.today && (
          <p role="status" className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[#5e3d00]">
            วันนี้คุณเข้างานแล้ว {props.workingSince} น. และยังไม่ได้ออกงาน — ถ้าป่วยกลางวันส่งคำขอได้ แต่กดออกงานก่อนกลับ
            เวลาที่ทำไปแล้วจึงจะถูกนับ ถ้าตั้งใจลาวันอื่น ให้เปลี่ยนวันที่
          </p>
        )}
        <label className="block text-sm text-[var(--ink-2)]">
          เหตุผล (ไม่บังคับ)
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={input} style={{ fontSize: 16 }} />
        </label>
        <label className="block text-sm text-[var(--ink-2)]">
          แนบรูป เช่น ใบรับรองแพทย์ (ไม่บังคับ เห็นเฉพาะคุณกับผู้อนุมัติ)
          <input
            key={fileKey}
            type="file"
            accept="image/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-gray-300 file:bg-white file:px-3"
          />
        </label>
        <Button type="submit" variant="primary" loading={isPending} className="min-h-12 w-full font-bold">
          ส่งคำขอ
        </Button>
      </form>

      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-sm font-bold text-[var(--ink)]">คำขอของฉัน</h2>
        {props.requests.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted)]">ยังไม่มีคำขอ</p>
        ) : (
          <ul className="mt-1 divide-y divide-[var(--border)]">
            {props.requests.map((r) => (
              <li key={`${r.kind}:${r.id}`} className="flex items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">
                    {r.title} {r.highlight}
                  </p>
                  <p className="text-xs text-[var(--muted)]">{r.subtitle}</p>
                  {r.state === "rejected" && r.decisionNote && <p className="text-xs text-red-600">เหตุผล: {r.decisionNote}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-xs font-semibold ${STATE_CLASS[r.state]}`}>{APPROVAL_STATE_LABEL[r.state]}</p>
                  {r.state === "pending" && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={async () => {
                        const ok = await confirm({ title: "ยกเลิกคำขอนี้?", message: `${r.title} ${r.highlight} · ${r.subtitle}`, confirmLabel: "ยกเลิกคำขอ", cancelLabel: "ไม่ยกเลิก", danger: true });
                        if (ok) run(() => cancelRequest(r), "ยกเลิกคำขอแล้ว");
                      }}
                      className="min-h-11 px-1 text-sm text-red-600 underline disabled:opacity-50"
                    >
                      ยกเลิก
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
