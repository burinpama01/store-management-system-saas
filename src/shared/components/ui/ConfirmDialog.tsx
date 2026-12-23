"use client";

import { useId, useRef } from "react";
import { Button } from "./Button";
import { useDialogLayer } from "./useDialogLayer";

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Disables the confirm button + shows a spinner while an action is running. */
  loading?: boolean;
  /** May return a Promise — the confirm button auto-blocks repeat clicks until it settles. */
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "ยืนยัน",
  cancelLabel = "ยกเลิก",
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogLayer(open, dialogRef, onCancel);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onCancel}
        aria-hidden="true"
      />

      {/* Panel */}
      <div ref={dialogRef} tabIndex={-1} className="relative bg-white rounded-lg shadow-lg w-full max-w-sm p-5">
        <h2 id={titleId} className="text-sm font-semibold text-gray-900 mb-1">
          {title}
        </h2>
        <p className="mb-5 max-h-[50vh] overflow-y-auto whitespace-pre-line text-sm text-gray-600">{message}</p>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            data-autofocus
            onClick={onCancel}
            className="btn-secondary"
          >
            {cancelLabel}
          </button>
          <Button
            loading={loading}
            onClick={onConfirm}
            variant={danger ? "danger" : "primary"}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
