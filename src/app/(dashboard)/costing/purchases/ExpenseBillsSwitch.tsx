"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setExpenseBillsEnabledAction } from "../purchase-actions";

/** สวิตช์แนบบิลในรายจ่าย (เจ้าของ/แอดมิน) — แยกจากการนับสต็อก */
export function ExpenseBillsSwitch({ enabled, stockOn, canToggle }: { enabled: boolean; stockOn: boolean; canToggle: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="min-w-0 space-y-1 text-sm text-[var(--muted)]">
        <p className="font-semibold text-[var(--ink)]">แนบบิลในรายจ่าย: {enabled ? "เปิดอยู่" : "ปิดอยู่"}</p>
        <p>เมื่อเปิด รายจ่ายวัตถุดิบต้องลงผ่านบิล เกิน 100 บาทต้องมีรูป และราคาวัตถุดิบอัปเดตเมื่ออนุมัติ</p>
        <p>{stockOn ? "สาขานี้นับสต็อกวัตถุดิบอยู่ ของจะเข้าคลังด้วย" : "สาขานี้ไม่ได้นับสต็อก บิลจะอัปเดตราคาอย่างเดียว การขายเหมือนเดิม"}</p>
        {error && <p className="text-red-700">{error}</p>}
      </div>
      {canToggle && (
        <button
          type="button"
          className={enabled ? "btn-secondary min-h-11" : "btn-primary min-h-11"}
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const result = await setExpenseBillsEnabledAction(!enabled);
              setError(result.error);
              router.refresh();
            })
          }
        >
          {enabled ? "ปิดแนบบิล" : "เปิดแนบบิล"}
        </button>
      )}
    </div>
  );
}
