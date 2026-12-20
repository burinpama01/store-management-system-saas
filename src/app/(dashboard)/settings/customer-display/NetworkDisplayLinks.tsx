"use client";

import { useEffect, useState, useTransition } from "react";
import type { StoreDisplayLinkView } from "@/modules/customer-display-link/service";
import { refreshNetworkDisplayLinks, webDisplayDeviceId } from "@/modules/grocery-pos/network-display";
import { pairWebDisplayAction, revokeStoreDisplayLinkAction } from "./display-link-actions";

function when(value: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));
}

/** จอลูกค้าผ่านเครือข่าย (E3): จับคู่จอกับเว็บ POS บนเบราว์เซอร์นี้ + รายการจอทั้งหมดของสาขา (ยกเลิกได้) */
export function NetworkDisplayLinks({ links, origin }: { links: StoreDisplayLinkView[]; origin: string }) {
  const [code, setCode] = useState("");
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    // localStorage อ่านได้หลัง mount เท่านั้น
    void Promise.resolve().then(() => setDeviceId(webDisplayDeviceId()));
  }, []);
  const compact = code.toUpperCase().replace(/[^A-Z0-9]/g, "");

  const pair = () => {
    if (!deviceId || compact.length !== 6) return;
    setNote(null);
    startTransition(async () => {
      const result = await pairWebDisplayAction({ code: compact, deviceId });
      if (result.error) setNote({ error: true, text: result.error });
      else {
        setCode("");
        setNote({ error: false, text: "จับคู่แล้ว — เปิดหน้า POS บนเบราว์เซอร์นี้ จอจะแสดงบิลภายในไม่กี่วินาที" });
        refreshNetworkDisplayLinks();
      }
    });
  };
  const revoke = (id: string) => {
    setNote(null);
    startTransition(async () => {
      const result = await revokeStoreDisplayLinkAction(id);
      if (result.error) setNote({ error: true, text: result.error });
    });
  };

  return (
    <section className="section-card space-y-4">
      <div className="space-y-1">
        <p className="label-muted">จอลูกค้า</p>
        <h2 className="panel-title">จอลูกค้าผ่านเครือข่าย</h2>
        <p className="text-sm text-[var(--muted)]">
          ใช้คอมพิวเตอร์ แท็บเล็ต หรือทีวีที่มีเบราว์เซอร์เป็นจอลูกค้า: เปิด <strong>{origin.replace(/^https?:\/\//, "")}/display</strong> บนเครื่องนั้น
          แล้วพิมพ์รหัสที่ขึ้นบนจอ — ในแอป StoreOS POS (ตั้งค่า → จอลูกค้าผ่านเครือข่าย) หรือช่องด้านล่างสำหรับเว็บ POS บนเบราว์เซอร์นี้
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="รหัสจากจอลูกค้า"
          placeholder="เช่น ABC-DEF"
          value={code}
          maxLength={7}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") pair();
          }}
          className="form-input w-full font-mono text-lg uppercase tracking-widest sm:max-w-xs"
          disabled={pending}
        />
        <button type="button" className="btn-primary" disabled={pending || !deviceId || compact.length !== 6} onClick={pair}>
          จับคู่กับเว็บ POS บนเบราว์เซอร์นี้
        </button>
      </div>
      {note ? (
        <p
          role="alert"
          className={
            note.error
              ? "rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700"
              : "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700"
          }
        >
          {note.text}
        </p>
      ) : null}
      {links.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">ยังไม่มีจอที่จับคู่ในสาขานี้</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
          {links.map((link) => (
            <li key={link.id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <p className="font-semibold text-[var(--text)]">
                  {link.label ?? "จอลูกค้า"}
                  {link.senderDeviceId === deviceId ? <span className="ml-2 text-xs font-medium text-emerald-700">· รับบิลจากเบราว์เซอร์นี้</span> : null}
                </p>
                <p className="text-sm text-[var(--muted)]">
                  รับบิลจาก{link.senderKind === "web" ? "เว็บ POS" : "แอป POS"} · {link.status === "paired" ? "เชื่อมแล้ว" : "กำลังเชื่อม"} · จับคู่ {when(link.pairedAt)} · เห็นล่าสุด {when(link.lastSeenAt)}
                </p>
              </div>
              <button type="button" className="btn-secondary text-red-700" disabled={pending} onClick={() => revoke(link.id)}>
                ยกเลิกจอนี้
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-[var(--muted)]">ต้องมีอินเทอร์เน็ตทั้งสองเครื่อง · บิลส่งตรงไปที่จอ ไม่ถูกบันทึก · จอเห็นเฉพาะบิลปัจจุบันและโฆษณาของร้าน</p>
      <p className="text-xs text-[var(--muted)]">ย้ายจอไปร้าน/สาขาอื่น: กด “ยกเลิกจอนี้” ด้านบน จอจะขึ้นรหัสใหม่ แล้วให้ร้านใหม่พิมพ์รหัสนั้นในแอปหรือหน้านี้</p>
    </section>
  );
}
