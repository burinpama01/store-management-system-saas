"use client";

import { isOutdatedSnapshot } from "@/shared/customer-display/validate";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CustomerDisplayScreen, type CustomerDisplaySource } from "@/app/pos/grocery/display/CustomerDisplayScreen";
import {
  DISPLAY_POLL_MS,
  DISPLAY_TOKEN_KEY,
  createLatestSnapshotPicker,
  fetchDisplayLink,
  idleSnapshot,
  isDisplaySnapshotMessage,
  type DisplayLinkInfo,
  type DisplaySourceMode,
} from "./display-link-client";
import { CUSTOMER_DISPLAY_CHANNEL } from "@/shared/customer-display/snapshot";

type Phase =
  | { kind: "loading" }
  | { kind: "pairing"; code: string | null; error?: string }
  | { kind: "linked"; token: string; link: DisplayLinkInfo }
  | { kind: "locked" }
  | { kind: "offline"; token: string };

function readToken(): string | null {
  try {
    return window.localStorage.getItem(DISPLAY_TOKEN_KEY);
  } catch {
    return null;
  }
}
function writeToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(DISPLAY_TOKEN_KEY, token);
    else window.localStorage.removeItem(DISPLAY_TOKEN_KEY);
  } catch {
    // โหมดส่วนตัว — จับคู่ได้แต่ต้องทำใหม่ทุกครั้งที่เปิด
  }
}

/** จอลูกค้าผ่านเครือข่าย: ขอรหัส → รอแคชเชียร์ใส่รหัสในแอป → รับบิลทาง Supabase Realtime */
export function NetworkCustomerDisplay({ mode = "network" }: { mode?: DisplaySourceMode } = {}) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });

  const connect = useCallback(async (token: string) => {
    const result = await fetchDisplayLink(token);
    if (result.kind === "ok") setPhase({ kind: "linked", token, link: result.link });
    else if (result.kind === "unpaired") {
      writeToken(null);
      setPhase({ kind: "pairing", code: null });
    } else if (result.kind === "locked") setPhase({ kind: "locked" });
    else setPhase({ kind: "offline", token });
  }, []);

  // ฟังก์ชันคงที่ — ส่งลงลูกแล้วไม่ทำให้ช่อง Realtime/รอบถามรหัสเริ่มใหม่
  const handleUnpaired = useCallback(() => {
    writeToken(null);
    setPhase({ kind: "pairing", code: null });
  }, []);
  const handlePaired = useCallback(
    (token: string) => {
      writeToken(token);
      void connect(token);
    },
    [connect],
  );

  useEffect(() => {
    // token อยู่ใน localStorage (อ่านได้หลัง mount เท่านั้น) — ตัดสินใจหลังรอบ render แรก
    void Promise.resolve().then(() => {
      const token = readToken();
      if (token) return connect(token);
      setPhase({ kind: "pairing", code: null });
    });
  }, [connect]);

  // เน็ตหลุดตอนเปิดจอ — ลองใหม่ทุก 10 วิ
  useEffect(() => {
    if (phase.kind !== "offline") return;
    const timer = window.setTimeout(() => void connect(phase.token), 10_000);
    return () => window.clearTimeout(timer);
  }, [phase, connect]);

  if (phase.kind === "linked") {
    return (
      <LinkedDisplay
        key={phase.link.topic}
        token={phase.token}
        link={phase.link}
        mode={mode}
        onUnpaired={handleUnpaired}
      />
    );
  }
  if (phase.kind === "pairing") {
    return (
      <PairingScreen onPaired={handlePaired} />
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 p-8 text-center text-white">
      <div className="max-w-xl space-y-3">
        <p className="text-3xl font-bold">
          {phase.kind === "locked" ? "แพ็กเกจของร้านยังไม่เปิดฟีเจอร์จอลูกค้า" : phase.kind === "offline" ? "กำลังเชื่อมต่อ…" : "กำลังเปิดจอลูกค้า…"}
        </p>
        {phase.kind === "offline" ? <p className="text-lg text-slate-300">ตรวจอินเทอร์เน็ตของเครื่องนี้ จอจะลองใหม่เอง</p> : null}
      </div>
    </main>
  );
}

function LinkedDisplay({ token, link, mode, onUnpaired }: { token: string; link: DisplayLinkInfo; mode: DisplaySourceMode; onUnpaired: () => void }) {
  const client = useMemo<SupabaseClient>(
    () => createClient(link.supabaseUrl, link.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } }),
    [link.supabaseUrl, link.publishableKey],
  );

  const source = useMemo<CustomerDisplaySource>(
    () => ({
      subscribe(onMessage) {
        // mode "latest" (โปรแกรม Windows ที่ขายเองด้วย): รวมบิลจากหน้า POS เครื่องนี้ + เครื่องที่จับคู่ โชว์อันที่อัปเดตล่าสุด
        const picker = createLatestSnapshotPicker<{ status?: unknown }>();
        let shown: unknown = null;
        const emit = (next: unknown) => {
          if (next === shown) return;
          shown = next;
          onMessage(next);
        };
        const last: Partial<Record<"local" | "network", { status: string; updatedAt?: unknown }>> = {};
        const receive = (feed: "local" | "network", payload: unknown) => {
          if (!isDisplaySnapshotMessage(payload)) return;
          const stamped: { status: string; updatedAt?: unknown } = payload;
          if (isOutdatedSnapshot(last[feed] ?? null, stamped)) return;
          last[feed] = stamped;
          emit(picker.push(feed, payload, Date.now()));
        };
        const channel = client
          .channel(link.topic, { config: { broadcast: { self: false } } })
          .on("broadcast", { event: "snapshot" }, (message: { payload?: unknown }) => receive("network", message.payload))
          .subscribe();
        let local: BroadcastChannel | null = null;
        if (mode === "latest" && typeof BroadcastChannel !== "undefined") {
          local = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
          local.onmessage = (event: MessageEvent) => receive("local", event.data);
        }
        // เครื่องขายปิดแอป/หลุดกลางบิล → จอไม่ค้างบิลเก่า
        const stale = window.setInterval(() => {
          const next = picker.expire(Date.now(), idleSnapshot());
          if (next) emit(next);
        }, 15_000);
        return () => {
          window.clearInterval(stale);
          local?.close();
          void client.removeChannel(channel);
        };
      },
      async loadSettings() {
        const result = await fetchDisplayLink(token);
        if (result.kind === "unpaired") {
          onUnpaired();
          return undefined;
        }
        return result.kind === "ok" ? result.link.settings : undefined;
      },
    }),
    [client, link.topic, token, mode, onUnpaired],
  );

  return <CustomerDisplayScreen adSettings={link.settings ?? null} source={source} />;
}

function PairingScreen({ onPaired }: { onPaired: (token: string) => void }) {
  const [state, setState] = useState<{ requestId: string; code: string; secret: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  // ขอรหัส (และขอใหม่เมื่อหมดอายุ)
  useEffect(() => {
    let disposed = false;
    void (async () => {
      try {
        const res = await fetch("/api/customer-display/pair/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label: displayLabel(navigator.userAgent) }),
        });
        const body = (await res.json().catch(() => ({}))) as { requestId?: string; code?: string; secret?: string; expiresAt?: string; error?: string };
        if (disposed) return;
        if (!res.ok || !body.requestId || !body.code || !body.secret || !body.expiresAt) {
          setError(body.error ?? "ขอรหัสไม่สำเร็จ จะลองใหม่อีกครั้ง");
          window.setTimeout(() => !disposed && setRound((r) => r + 1), 15_000);
          return;
        }
        setError(null);
        setState({ requestId: body.requestId, code: body.code, secret: body.secret, expiresAt: Date.parse(body.expiresAt) });
      } catch {
        if (disposed) return;
        setError("ไม่มีอินเทอร์เน็ต จะลองใหม่อีกครั้ง");
        window.setTimeout(() => !disposed && setRound((r) => r + 1), 15_000);
      }
    })();
    return () => {
      disposed = true;
    };
  }, [round]);

  // ถามทุก 3 วิว่าแคชเชียร์ใส่รหัสแล้วหรือยัง (เฉพาะตอนรอจับคู่ — จับคู่แล้วไม่ยิงอีก)
  useEffect(() => {
    if (!state) return;
    let disposed = false;
    const tick = async () => {
      if (disposed) return;
      if (Date.now() >= state.expiresAt) {
        setState(null);
        setRound((r) => r + 1);
        return;
      }
      try {
        const res = await fetch("/api/customer-display/pair/poll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: state.requestId, secret: state.secret }),
        });
        const body = (await res.json().catch(() => ({}))) as { status?: string; token?: string };
        if (disposed) return;
        if (body.status === "paired" && body.token) {
          onPaired(body.token);
          return;
        }
        if (body.status === "expired" || body.status === "gone" || res.status === 404) {
          setState(null);
          setRound((r) => r + 1);
        }
      } catch {
        // เน็ตสะดุด — รอบถัดไปลองใหม่
      }
    };
    const timer = window.setInterval(() => void tick(), DISPLAY_POLL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [state, onPaired]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-950 p-5 text-white sm:p-8">
      <div className="w-full max-w-3xl space-y-5 text-center sm:space-y-8">
        <div className="space-y-2">
          <p className="text-lg text-slate-300">StoreOS · จอลูกค้า</p>
          <h1 className="text-2xl font-bold sm:text-4xl">ใช้เครื่องนี้เป็นจอลูกค้า</h1>
        </div>
        <div className="rounded-3xl bg-white/10 px-4 py-6 sm:px-8 sm:py-10">
          <p className="text-xl text-slate-300">รหัสจับคู่</p>
          <p className="mt-2 whitespace-nowrap font-mono text-5xl font-bold tracking-[0.12em] sm:text-7xl sm:tracking-[0.2em]" aria-live="polite">
            {state?.code ?? "…"}
          </p>
          {error ? <p className="mt-4 text-lg text-amber-300">{error}</p> : null}
        </div>
        <ol className="mx-auto max-w-xl space-y-2 text-left text-base text-slate-200 sm:text-xl">
          <li>1. ที่เครื่องขาย เปิดแอป StoreOS POS หรือหน้าขายบนเว็บ (พนักงานทำได้)</li>
          <li>2. แอป: เพิ่มเติม → จับคู่จอลูกค้า · เว็บ: ปุ่ม “ลูกค้า / คูปอง / จอลูกค้า”</li>
          <li>3. พิมพ์รหัสด้านบน แล้วกด “จับคู่” — จอนี้จะแสดงบิลและโฆษณาของร้านนั้นทันที</li>
        </ol>
        <p className="text-sm text-slate-400 sm:text-base">รหัสเปลี่ยนเองทุก 10 นาที · จับคู่ครั้งเดียว เครื่องนี้จำไว้ · กด F11 เพื่อเต็มจอ</p>
        <p className="mx-auto max-w-xl text-sm text-slate-400 sm:text-base">ย้ายจอไปร้าน/สาขาอื่น: กด “ยกเลิก” จอนี้ในแอปของร้านเดิม หรือหน้าขายบนเว็บ (หลังร้าน → ตั้งค่า → จอลูกค้า ก็ได้) แล้วจอจะขึ้นรหัสใหม่ ให้ร้านใหม่พิมพ์รหัสนั้น</p>
      </div>
    </main>
  );
}

function displayLabel(userAgent: string) {
  if (/Android/i.test(userAgent)) return "เบราว์เซอร์ Android";
  if (/iPad|iPhone/i.test(userAgent)) return "เบราว์เซอร์ iPad/iPhone";
  if (/Windows/i.test(userAgent)) return "คอมพิวเตอร์ Windows";
  if (/Macintosh/i.test(userAgent)) return "คอมพิวเตอร์ Mac";
  if (/CrOS|Linux/i.test(userAgent)) return "คอมพิวเตอร์/ทีวี (เบราว์เซอร์)";
  return "จอลูกค้า";
}
