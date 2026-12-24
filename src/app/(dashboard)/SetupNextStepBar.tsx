"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SetupNextStep } from "@/modules/onboarding/next-step";
import { getSetupNextStepAction } from "./setup-step-actions";

/** แถบ "ขั้นต่อไป" ของร้านใหม่ — อยู่ทุกหน้าจนขายบิลแรก (หน้าแดชบอร์ดมีการ์ดของตัวเองแล้ว) */
export function SetupNextStepBar({ step: serverStep }: { step: SetupNextStep }) {
  const pathname = usePathname();
  const [latest, setLatest] = useState<{ base: SetupNextStep; step: SetupNextStep | null } | null>(null);
  const [hidden, setHidden] = useState(false);
  const lastPath = useRef(pathname);
  // ค่าที่ถามเองใช้ได้จนกว่า server จะส่งค่าใหม่มา (เช่นหลังบันทึกในหน้านั้น)
  const step = latest && latest.base === serverStep ? latest.step : serverStep;

  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    let alive = true;
    getSetupNextStepAction()
      .then((next) => {
        if (alive) setLatest({ base: serverStep, step: next });
      })
      .catch(() => undefined); // เน็ตหลุด = คงค่าเดิม
    return () => {
      alive = false;
    };
  }, [pathname, serverStep]);

  if (hidden || !step || pathname === "/dashboard") return null;
  const onStepPage = pathname === step.href || pathname.startsWith(`${step.href}/`);

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] px-4 py-2 text-sm"
    >
      <p className="min-w-0 flex-1 text-[var(--ink)]">
        <strong>
          ขั้นที่ {step.position}/{step.total}: {step.title}
        </strong>
        <span className="hidden text-[var(--ink-2)] sm:inline"> · {onStepPage ? `ทำในหน้านี้ — ${step.desc}` : step.desc}</span>
      </p>
      {onStepPage ? (
        <Link href="/onboarding" className="btn-secondary inline-flex min-h-11 items-center px-3">
          ดูทุกขั้น
        </Link>
      ) : (
        <Link href={step.href} className="btn-primary inline-flex min-h-11 items-center px-3">
          ไปขั้นต่อไป
        </Link>
      )}
      <button type="button" onClick={() => setHidden(true)} className="min-h-11 min-w-11 text-[var(--ink-2)]" aria-label="ซ่อนแถบขั้นต่อไป">
        ✕
      </button>
    </div>
  );
}
