"use client";

import { useCallback, useRef, useState } from "react";
import { ModalDialog } from "./ModalDialog";

export interface ReasonPromptAction {
  key: string;
  label: string;
}

export interface ReasonPromptOptions {
  title: string;
  message?: string;
  /** ปุ่มเหตุผลให้แตะ ("อื่นๆ" เติมให้เอง) */
  reasons: readonly string[];
  /** true = ไม่เลือกเหตุผลจะยืนยันไม่ได้ */
  required: boolean;
  /** ปุ่มยืนยัน — มากกว่าหนึ่งปุ่มได้ (เช่น ลบอย่างเดียว / ลบและเคลียร์โต๊ะ) */
  actions: readonly ReasonPromptAction[];
  cancelLabel?: string;
}

export interface ReasonPromptResult {
  action: string;
  reason: string | null;
}

const OTHER = "อื่นๆ";

/**
 * ถามเหตุผลแบบแตะปุ่มเดียวก่อนทำสิ่งที่ย้อนไม่ได้ — คืน null เมื่อปิด/ไม่ทำต่อ
 * ใช้คู่กับ `reasonDialog` ที่ต้องวางไว้ในต้นไม้ของหน้า (แบบเดียวกับ useConfirm)
 */
export function useReasonPrompt() {
  const [options, setOptions] = useState<ReasonPromptOptions | null>(null);
  const [round, setRound] = useState(0);
  const resolverRef = useRef<((result: ReasonPromptResult | null) => void) | null>(null);

  const askReason = useCallback((next: ReasonPromptOptions) => {
    resolverRef.current?.(null);
    setOptions(next);
    setRound((value) => value + 1);
    return new Promise<ReasonPromptResult | null>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const settle = useCallback((result: ReasonPromptResult | null) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(result);
  }, []);

  // key = รอบที่ถาม: เปิดใหม่แล้วเหตุผลของบิลก่อนต้องไม่ค้าง
  const reasonDialog = options ? <ReasonDialog key={round} options={options} onSettle={settle} /> : null;
  return { askReason, reasonDialog };
}

function ReasonDialog({ options, onSettle }: { options: ReasonPromptOptions; onSettle: (result: ReasonPromptResult | null) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const reason = picked === OTHER ? other.trim() || null : picked;
  const blocked = (options.required && !reason) || (picked === OTHER && !reason);

  return (
    <ModalDialog open title={options.title} onClose={() => onSettle(null)} size="sm" dismissOnBackdrop={false}>
      <div className="space-y-4">
        {options.message && <p className="whitespace-pre-line text-sm text-gray-600">{options.message}</p>}
        <div>
          <p id="reason-prompt-label" className="mb-2 text-sm font-semibold text-gray-900">
            {options.required ? "แตะเลือกเหตุผล" : "เหตุผล (ไม่บังคับ)"}
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="reason-prompt-label">
            {[...options.reasons, OTHER].map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={picked === item}
                onClick={() => setPicked((current) => (current === item ? null : item))}
                className={`min-h-12 rounded-full border px-4 text-sm font-semibold ${
                  picked === item ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          {picked === OTHER && (
            <input
              autoFocus
              value={other}
              maxLength={200}
              onChange={(event) => setOther(event.target.value)}
              placeholder="พิมพ์เหตุผลสั้น ๆ"
              aria-label="เหตุผลอื่น"
              style={{ fontSize: 16 }}
              className="mt-3 min-h-12 w-full rounded-xl border border-gray-300 px-3 text-gray-900"
            />
          )}
        </div>
        <div className="flex flex-col gap-2">
          {options.actions.map((action) => (
            <button
              key={action.key}
              type="button"
              disabled={blocked}
              onClick={() => onSettle({ action: action.key, reason })}
              className="min-h-12 w-full rounded-xl bg-red-600 px-4 text-base font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {action.label}
            </button>
          ))}
          <button type="button" onClick={() => onSettle(null)} className="min-h-12 w-full rounded-xl border border-gray-300 px-4 text-sm font-semibold text-gray-700">
            {options.cancelLabel ?? "ไม่ทำ"}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
