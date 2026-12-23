"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTORS = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** หน้าต่างที่เปิดซ้อนกันอยู่ (ตัวท้าย = บนสุด) — Esc/Tab มีผลกับบานบนสุดบานเดียว */
const openLayers: symbol[] = [];

/**
 * พฤติกรรมคีย์บอร์ดของหน้าต่างซ้อนทุกบาน: โฟกัสเข้าหน้าต่างตอนเปิด (ช่องที่มี data-autofocus ก่อน),
 * Tab วนอยู่ข้างใน, Esc ปิดเฉพาะบานบนสุด และคืนโฟกัสให้ปุ่มที่เปิดตอนปิด
 */
export function useDialogLayer(open: boolean, dialogRef: RefObject<HTMLElement | null>, onEscape: () => void) {
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);
  const layerRef = useRef<symbol | null>(null);

  useEffect(() => {
    if (!open) return;
    const layer = Symbol("dialog");
    layerRef.current = layer;
    openLayers.push(layer);
    lastFocusedElementRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      const target =
        dialog?.querySelector<HTMLElement>("[data-autofocus]") ?? dialog?.querySelector<HTMLElement>(FOCUSABLE_SELECTORS);
      (target ?? dialog)?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      openLayers.splice(openLayers.indexOf(layer), 1);
      lastFocusedElementRef.current?.focus();
    };
  }, [dialogRef, open]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (openLayers.at(-1) !== layerRef.current) return;
      if (event.key === "Escape") {
        // capture + stop: แผงที่อยู่ข้างหลังฟัง Esc ด้วย ต้องไม่ปิดตามไปในการกดครั้งเดียว
        event.stopPropagation();
        onEscape();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      const focusable = Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTORS) ?? []).filter(
        (element) => element.offsetParent !== null || element === document.activeElement,
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog?.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [dialogRef, onEscape, open]);
}
