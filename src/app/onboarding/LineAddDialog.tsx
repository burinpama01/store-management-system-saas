"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ModalDialog } from "@/shared/components/ui";

interface LineAddDialogProps {
  open: boolean;
  userId: string;
  addFriendUrl: string | null;
  providerReady: boolean;
}

const noSubscribe = () => () => undefined;

function wasDismissed(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** ชวนเพิ่ม LINE ครั้งเดียวหลังสมัคร — กด "ไว้ภายหลัง" แล้วไม่เด้งอีกบนเครื่องนี้ (ยังเปิดได้จากลิงก์ในหน้าเริ่มต้นใช้งาน) */
export function LineAddDialog({ open, userId, addFriendUrl, providerReady }: LineAddDialogProps) {
  const storageKey = `storeos:line-prompt-dismissed:${userId}`;
  const dismissedBefore = useSyncExternalStore(noSubscribe, () => wasDismissed(storageKey), () => true);
  const [closed, setClosed] = useState(false);

  function remember() {
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // โหมดส่วนตัวบางเครื่องเขียนไม่ได้ — ปิดเฉพาะครั้งนี้
    }
  }
  function later() {
    remember();
    setClosed(true);
  }

  return (
    <ModalDialog open={open && !dismissedBefore && !closed} title="Add LINE เพื่อรับแจ้งเตือน" onClose={later} size="sm" closeLabel="ไว้ภายหลัง">
      <p className="text-sm text-[var(--ink-2)]">
        เพิ่ม StoreOS เป็นเพื่อน แล้วไปตั้งค่าแจ้งเตือนเพื่อผูกบัญชี LINE กับร้านนี้
      </p>
      {!providerReady && (
        <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          LINE ยังไม่พร้อมใช้งาน สามารถตั้งค่าเพิ่มเติมภายหลังได้ที่หน้าตั้งค่าแจ้งเตือน
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {addFriendUrl && (
          <a className="btn-primary" href={addFriendUrl} target="_blank" rel="noreferrer">
            Add LINE
          </a>
        )}
        <Link className="btn-secondary" href="/settings/notifications?lineLink=1" onClick={remember}>
          ไปตั้งค่าแจ้งเตือน
        </Link>
        <button className="btn-secondary" type="button" onClick={later}>
          ไว้ภายหลัง
        </button>
      </div>
    </ModalDialog>
  );
}
