"use client";

import { useActionState } from "react";
import { LAUNCHER_VERSION } from "@/modules/launcher/version";
import type { StorePrintMode } from "@/modules/printing/direct-print-repository";
import { savePrintModeAction, type PrintModeState } from "./print-mode-actions";

const INITIAL: PrintModeState = { error: null, saved: false };

/** การ์ด "วิธีพิมพ์ของร้าน" — พิมพ์ตรงจากแต่ละเครื่อง (ค่าเริ่มต้นตั้งแต่ R2) หรือ Print Hub เดิม */
export function PrintModeCard({ mode, canEdit }: { mode: StorePrintMode; canEdit: boolean }) {
  const [state, action, pending] = useActionState(savePrintModeAction, INITIAL);

  return (
    <section className="card mb-4">
      <h2 className="text-base font-bold text-gray-900">วิธีพิมพ์ของร้าน</h2>
      <p className="mt-1 text-sm text-gray-600">เลือกว่าใบเสร็จและตั๋วครัวจะส่งไปเครื่องพิมพ์ทางไหน</p>
      <form action={action} className="mt-3 space-y-2">
        <label className="flex cursor-pointer gap-3 rounded-lg border border-gray-200 p-3 has-[:checked]:border-[var(--tenant-primary)]">
          <input type="radio" name="printMode" value="direct" defaultChecked={mode === "direct"} disabled={!canEdit} className="mt-1" />
          <span className="text-sm">
            <b>พิมพ์ตรงจากแต่ละเครื่อง</b> (แนะนำ · เร็วและไม่ต้องผ่านอินเทอร์เน็ต)
            <br />
            เครื่องที่เปิดโปรแกรม StoreOS POS พิมพ์เข้าเครื่องพิมพ์ IP/WiFi โดยตรง · แอปมือถือพิมพ์ผ่าน Bluetooth ·
            เบราว์เซอร์พิมพ์ผ่าน Bluetooth/USB หรือหน้าพิมพ์ของเบราว์เซอร์
            <br />
            <span className="text-amber-700">ตั๋วครัวเข้าเครื่องพิมพ์ IP ต้องเปิดโปรแกรม StoreOS POS ไว้ระหว่างร้านเปิด</span>
            <br />
            <a href="/download/pos-launcher" className="font-semibold text-[var(--tenant-primary)] underline" rel="nofollow">
              ดาวน์โหลดโปรแกรม StoreOS POS สำหรับ Windows
            </a>
          </span>
        </label>
        <label className="flex cursor-pointer gap-3 rounded-lg border border-gray-200 p-3 has-[:checked]:border-[var(--tenant-primary)]">
          <input type="radio" name="printMode" value="hub" defaultChecked={mode === "hub"} disabled={!canEdit} className="mt-1" />
          <span className="text-sm">
            <b>Print Hub (แบบเดิม · กำลังจะเลิกใช้)</b>
            <br />
            งานพิมพ์ผ่านคิวบนคลาวด์ ให้ Print Hub บนเครื่องแคชเชียร์พิมพ์ — ช้ากว่าและต้องเปิด Print Hub ไว้ตลอด
          </span>
        </label>
        {canEdit ? (
          <div className="flex items-center gap-3">
            <button type="submit" disabled={pending} className="btn-primary min-h-11 px-4 text-sm">
              {pending ? "กำลังบันทึก…" : "บันทึกวิธีพิมพ์"}
            </button>
            {state.saved && <span className="text-sm text-emerald-700">บันทึกแล้ว</span>}
            {state.error && <span role="alert" className="text-sm text-red-600">{state.error}</span>}
          </div>
        ) : (
          <p className="text-xs text-gray-500">ต้องมีสิทธิ์ตั้งค่าเครื่องพิมพ์จึงจะเปลี่ยนได้</p>
        )}
      </form>
      <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-3">
        <h3 className="text-sm font-semibold text-gray-900">ตัวช่วยติดตั้งบน Windows (สำหรับระบบเดิม)</h3>
        <p className="mt-1 text-xs text-gray-600">
          สำหรับเครื่องที่ยังใช้ StoreOS Launcher หรือ Print Hub เดิม ไม่จำเป็นสำหรับร้านที่ใช้โปรแกรม StoreOS POS พิมพ์ตรง
        </p>
        <a href="/download/windows-launcher" className="mt-2 inline-flex min-h-11 items-center font-semibold text-sm text-[var(--tenant-primary)] underline" rel="nofollow">
          ดาวน์โหลดตัวช่วยติดตั้งบน Windows (v{LAUNCHER_VERSION})
        </a>
      </div>
    </section>
  );
}
