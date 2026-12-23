"use client";

import { useId, useRef, type ReactNode } from "react";
import { useDialogLayer } from "./useDialogLayer";

const SIZE_CLASS = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
};

interface ModalDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  description?: string;
  size?: keyof typeof SIZE_CLASS;
  closeLabel?: string;
  /** ปุ่มหลักที่ต้องเห็นเสมอ — อยู่นอกส่วนเลื่อน */
  footer?: ReactNode;
  /** sheet = ชิดขอบล่างบนมือถือ (กลางจอตั้งแต่ sm ขึ้นไป) */
  placement?: "center" | "sheet";
  /** false = แตะพื้นหลังแล้วไม่ปิด (กันปิดพลาดตอนเลื่อนจอบนมือถือ ในไดอาล็อกที่ต้องทำต่อให้จบ) */
  dismissOnBackdrop?: boolean;
  /** false = ปิดเองไม่ได้เลย (ไม่มีปุ่มปิด, Esc และพื้นหลังไม่ทำงาน) — ต้องมีทางออกในเนื้อหา */
  dismissible?: boolean;
}

export function ModalDialog({
  open,
  title,
  children,
  onClose,
  description,
  size = "md",
  closeLabel = "ปิดหน้าต่าง",
  footer,
  placement = "center",
  dismissOnBackdrop = true,
  dismissible = true,
}: ModalDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogLayer(open, dialogRef, () => {
    if (dismissible) onClose();
  });

  if (!open) return null;

  const sheet = placement === "sheet";
  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center ${sheet ? "items-end sm:items-center sm:p-5" : "items-center p-3 sm:p-5"}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
    >
      <div
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={dismissible && dismissOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        className={`relative flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden border border-slate-200 bg-white shadow-2xl ${
          sheet ? "rounded-t-2xl sm:rounded-lg" : "rounded-lg"
        } ${SIZE_CLASS[size]}`}
        tabIndex={-1}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-100 px-4 py-2">
          <div className="min-w-0 py-1">
            <h2 id={titleId} className="text-base font-bold text-gray-900">
              {title}
            </h2>
            {description && <p id={descriptionId} className="mt-1 text-xs text-gray-600">{description}</p>}
          </div>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-md text-xl leading-none text-gray-600 hover:bg-slate-100 hover:text-gray-900"
              aria-label={closeLabel}
            >
              ×
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-gray-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>
        )}
      </div>
    </div>
  );
}
