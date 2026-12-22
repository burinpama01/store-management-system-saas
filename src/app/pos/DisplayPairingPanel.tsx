"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pairWebDisplayAction, unpairWebDisplayAction } from "@/app/(dashboard)/settings/customer-display/display-link-actions";
import { refreshNetworkDisplayLinks, webDisplayDeviceId } from "@/modules/grocery-pos/network-display";

interface PairedDisplay {
  id: string;
  label: string | null;
  status: "approved" | "paired";
}

/** จอที่จับคู่กับเบราว์เซอร์นี้ · null = โหลดไม่สำเร็จ */
async function loadPairedDisplays(deviceId: string): Promise<PairedDisplay[] | null> {
  try {
    const res = await fetch(`/api/pos/customer-display/links?deviceId=${encodeURIComponent(deviceId)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { displays?: PairedDisplay[] };
    return Array.isArray(body.displays) ? body.displays : [];
  } catch {
    return null;
  }
}

/**
 * จับคู่จอลูกค้าผ่านเครือข่ายจากหน้าขาย — ทุกคนที่ขายได้ (pos.use) ทำได้ ไม่ต้องเป็นผู้จัดการ/เจ้าของ
 * เห็นและยกเลิกได้เฉพาะจอที่รับบิลจากเบราว์เซอร์นี้ · จอทั้งสาขาจัดการที่หลังร้าน ตั้งค่า → จอลูกค้า
 */
export function DisplayPairingPanel() {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [displays, setDisplays] = useState<PairedDisplay[] | null>([]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const compact = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const ready = !busy && !!deviceId && compact.length === 6;

  const reload = useCallback(async (id: string) => setDisplays(await loadPairedDisplays(id)), []);

  useEffect(() => {
    // localStorage อ่านได้หลัง mount เท่านั้น
    let alive = true;
    void Promise.resolve().then(async () => {
      const id = webDisplayDeviceId();
      if (!alive) return;
      setDeviceId(id);
      if (!id) {
        setNote({ error: true, text: "เบราว์เซอร์นี้ไม่ให้เก็บข้อมูลเครื่อง จึงจับคู่จอไม่ได้ — ลองปิดโหมดส่วนตัว" });
        return;
      }
      const list = await loadPairedDisplays(id);
      if (alive) setDisplays(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const run = async (work: (id: string) => Promise<{ error: string | null }>, success: string, fallback: string) => {
    if (!deviceId || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const result = await work(deviceId);
      if (result.error) {
        setNote({ error: true, text: result.error });
        return;
      }
      setCode("");
      setNote({ error: false, text: success });
      refreshNetworkDisplayLinks();
      await reload(deviceId);
    } catch {
      setNote({ error: true, text: fallback });
    } finally {
      setBusy(false);
    }
  };
  const pair = () => {
    if (!ready) return;
    void run((id) => pairWebDisplayAction({ code: compact, deviceId: id }), "จับคู่แล้ว — จอจะแสดงบิลของเครื่องนี้ภายในไม่กี่วินาที", "จับคู่ไม่สำเร็จ ลองใหม่อีกครั้ง");
  };

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 text-left">
      <h3 className="text-base font-semibold text-slate-900">🖥️ จับคู่จอลูกค้า (คอมพิวเตอร์ / แท็บเล็ตเครื่องอื่น)</h3>
      <p className="text-sm text-slate-600">
        ดูรหัส 6 ตัวบนจอลูกค้า แล้วพิมพ์ที่นี่ — โปรแกรม StoreOS POS บน Windows: กด ▾ ข้างปุ่มจอลูกค้า เลือก “iPad” · เครื่องอื่น: เปิด /display
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") pair();
          }}
          disabled={busy}
          maxLength={7}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="เช่น ABC-DEF"
          aria-label="รหัสจากจอลูกค้า"
          style={{ fontSize: 16 }}
          className="min-h-12 rounded-xl border border-slate-300 bg-white px-3 font-mono text-base uppercase tracking-widest text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 disabled:bg-slate-100"
        />
        <button
          type="button"
          disabled={!ready}
          onClick={pair}
          className="min-h-12 rounded-xl bg-green-600 px-5 text-base font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "กำลังทำ…" : "จับคู่"}
        </button>
      </div>
      {note ? (
        <p role="alert" className={`text-sm font-medium ${note.error ? "text-red-700" : "text-green-700"}`}>
          {note.text}
        </p>
      ) : null}
      {displays === null ? <p className="text-sm text-slate-500">โหลดรายการจอไม่สำเร็จ</p> : null}
      {displays && displays.length > 0 ? (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {displays.map((display) => (
            <li key={display.id} className="flex items-center justify-between gap-3 px-3 py-1">
              <span className="min-w-0 text-sm">
                <span className="block truncate font-semibold text-slate-900">{display.label ?? "จอลูกค้า"}</span>
                <span className="text-slate-500">{display.status === "paired" ? "เชื่อมแล้ว" : "กำลังเชื่อม…"}</span>
              </span>
              <button
                type="button"
                disabled={busy}
                aria-label={`ยกเลิกจอ ${display.label ?? "จอลูกค้า"}`}
                onClick={() => void run((id) => unpairWebDisplayAction({ linkId: display.id, deviceId: id }), "ยกเลิกจอแล้ว", "ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง")}
                className="min-h-11 shrink-0 px-2 text-sm font-semibold text-red-600 disabled:opacity-40"
              >
                ยกเลิก
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** ปุ่ม + หน้าต่างจับคู่ สำหรับหน้าขายที่ไม่มีแผงเครื่องมือลูกค้า (POS ร้านชำ) */
export function DisplayPairingButton({ className }: { className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        จับคู่จอลูกค้า
      </button>
      <dialog ref={dialog} aria-label="จับคู่จอลูกค้า" onClose={() => setOpen(false)} className="m-auto w-[min(92vw,34rem)] rounded-2xl p-4 backdrop:bg-black/50">
        {open ? <DisplayPairingPanel /> : null}
        <button type="button" onClick={() => dialog.current?.close()} className="mt-3 min-h-12 w-full rounded-xl bg-slate-900 px-6 text-base font-semibold text-white">
          ปิด
        </button>
      </dialog>
    </>
  );
}
