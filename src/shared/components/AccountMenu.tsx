"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/(dashboard)/actions";
import { SubmitButton } from "@/shared/components/ui";
import { roleLabel } from "@/shared/labels/roles";

/** ข้อมูลบัญชี + ลบบัญชี + ออกจากระบบ — ใช้ทั้งเมนูโปรไฟล์และ "เพิ่มเติม" บนมือถือ */
export function AccountLinks({ email, role }: { email: string; role: string }) {
  return (
    <div className="space-y-1">
      <div className="min-w-0 px-3 py-1">
        <p className="truncate text-sm font-bold text-[var(--ink)]">{email}</p>
        <p className="text-xs text-[var(--muted)]">{roleLabel(role)}</p>
      </div>
      <Link
        href="/account-deletion"
        className="flex min-h-11 items-center rounded-md px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--surface-muted)]"
      >
        บัญชีและการลบข้อมูล
      </Link>
      <form action={signOut}>
        <SubmitButton variant="secondary" className="w-full text-sm">
          ออกจากระบบ
        </SubmitButton>
      </form>
    </div>
  );
}

/** ปุ่มโปรไฟล์ท้ายแถบข้าง (คอมพิวเตอร์/แท็บเล็ต) */
export function AccountMenu({ email, role }: { email: string; role: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative border-t border-[var(--border)] p-2">
      {open && (
        <div
          id="account-menu"
          className="absolute bottom-full left-2 z-40 mb-1 w-60 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl"
        >
          <AccountLinks email={email} role={role} />
        </div>
      )}
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "account-menu" : undefined}
        aria-label={`เมนูบัญชี ${email}`}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-[var(--radius-md)] p-1 text-left hover:bg-[var(--surface-muted)] max-xl:justify-center"
      >
        <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--tenant-primary-soft)] text-sm font-extrabold text-[var(--tenant-primary-strong)]">
          {email.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 max-xl:hidden">
          <span className="block truncate text-sm font-bold text-[var(--ink)]">{email}</span>
          <span className="block text-xs text-[var(--muted)]">{roleLabel(role)}</span>
        </span>
      </button>
    </div>
  );
}
