import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useKeepAwake } from 'expo-keep-awake';
import { theme } from '../theme';
import { CustomerDisplayScreen } from './CustomerDisplayScreen';
import { publishDisplay, readDisplay, type DisplayAds } from './store';
import { RealtimeDisplayReceiver, type SocketLike } from './shared/realtime-receiver';
import { isOutdatedSnapshot, validateCustomerDisplayMessage } from './shared/validate';
import { keepPendingDisplayPayment } from '../domain/customer-display';
import type { CustomerDisplaySnapshot } from '../../../../src/shared/customer-display/snapshot';

/**
 * โหมด "ใช้เครื่องนี้เป็นจอลูกค้า" (E3-B) — แท็บเล็ต/มือถือ Android หรือ iPad ที่ไม่ได้ใช้ขาย
 * 1. ขอรหัสจับคู่จากเซิร์ฟเวอร์ → โชว์รหัสใหญ่ 2. แคชเชียร์พิมพ์รหัสในแอป POS / เว็บหลังร้าน
 * 3. ได้ token ครั้งเดียว (เก็บในเครื่อง) 4. รับบิลผ่าน Supabase Realtime (WebSocket) ต่อใหม่เองเมื่อเน็ตหลุด
 * ไม่ต้องล็อกอิน — จอเห็นแค่บิลปัจจุบันกับโฆษณาของร้าน
 */
export const DISPLAY_MODE_KEY = 'storeos.displayMode.v1';
const TOKEN_KEY = 'storeos.displayMode.token';
const POLL_MS = 3_000;
const LINK_REFRESH_MS = 5 * 60_000;
const STALE_MS = 75_000;
const RETRY_MS = 10_000;

type Link = { topic: string; supabaseUrl: string; publishableKey: string; storeName: string; ads: DisplayAds | null };
type Phase =
  | { kind: 'loading' }
  | { kind: 'pairing'; code: string | null; error: string | null }
  | { kind: 'linked'; link: Link }
  | { kind: 'locked' }
  | { kind: 'offline' };

function idle(): CustomerDisplaySnapshot {
  return { channel: 'storeos:grocery-pos:customer-display', status: 'idle', items: [], subtotal: 0, discount: 0, total: 0, updatedAt: new Date().toISOString() };
}

export function isHttpsUrl(value: string): boolean {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

async function fetchLink(base: string, token: string): Promise<{ kind: 'ok'; link: Link } | { kind: 'unpaired' | 'locked' | 'offline' }> {
  try {
    const res = await fetch(`${base}/api/customer-display/link`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 401) return { kind: 'unpaired' };
    if (res.status === 403) return { kind: 'locked' };
    if (!res.ok) return { kind: 'offline' };
    const body = await res.json() as { topic?: unknown; supabaseUrl?: unknown; publishableKey?: unknown; storeName?: unknown; ads?: DisplayAds | null };
    if (typeof body.topic !== 'string' || typeof body.supabaseUrl !== 'string' || typeof body.publishableKey !== 'string') return { kind: 'offline' };
    // กันเซิร์ฟเวอร์ส่งที่อยู่ Realtime แปลก ๆ มา: ต้องเป็น https เท่านั้น (Supabase ใช้ https เสมอ)
    if (!isHttpsUrl(body.supabaseUrl)) return { kind: 'offline' };
    return { kind: 'ok', link: { topic: body.topic, supabaseUrl: body.supabaseUrl, publishableKey: body.publishableKey, storeName: typeof body.storeName === 'string' ? body.storeName : '', ads: body.ads ?? null } };
  } catch {
    return { kind: 'offline' };
  }
}

export function ReceiverMode({ base, onExit }: { base: string; onExit: () => void }) {
  useKeepAwake();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [connected, setConnected] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);

  const connect = useCallback(async () => {
    const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
    if (!token) { setPhase({ kind: 'pairing', code: null, error: null }); return; }
    const result = await fetchLink(base, token);
    if (result.kind === 'ok') setPhase({ kind: 'linked', link: result.link });
    else if (result.kind === 'unpaired') { await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined); setPhase({ kind: 'pairing', code: null, error: null }); }
    else setPhase({ kind: result.kind });
  }, [base]);

  useEffect(() => { void Promise.resolve().then(connect); }, [connect]);

  // ออฟไลน์ → ลองใหม่ทุก 10 วิ
  useEffect(() => {
    if (phase.kind !== 'offline') return;
    const timer = setTimeout(() => void connect(), RETRY_MS);
    return () => clearTimeout(timer);
  }, [phase.kind, connect]);

  // ขั้นจับคู่: ขอรหัส → poll จนได้ token / หมดอายุแล้วขอใหม่
  const pairing = phase.kind === 'pairing';
  useEffect(() => {
    if (!pairing) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = (fn: () => void, ms: number) => { if (!cancelled) timer = setTimeout(fn, ms); };
    const start = async () => {
      try {
        const res = await fetch(`${base}/api/customer-display/pair/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'แอป StoreOS (จอลูกค้า)' }), signal: AbortSignal.timeout(15_000) });
        if (cancelled) return;
        if (!res.ok) { setPhase({ kind: 'pairing', code: null, error: res.status === 429 ? 'ขอรหัสบ่อยเกินไป รอสักครู่' : 'ขอรหัสไม่สำเร็จ กำลังลองใหม่' }); later(() => void start(), 15_000); return; }
        const body = await res.json() as { requestId: string; code: string; secret: string; expiresAt: string };
        setPhase({ kind: 'pairing', code: body.code, error: null });
        const poll = async () => {
          if (cancelled) return;
          if (Date.parse(body.expiresAt) <= Date.now()) { void start(); return; }
          try {
            const pollRes = await fetch(`${base}/api/customer-display/pair/poll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: body.requestId, secret: body.secret }), signal: AbortSignal.timeout(15_000) });
            if (cancelled) return;
            if (pollRes.status === 404) { void start(); return; }
            const result = await pollRes.json() as { status?: string; token?: string };
            if (result.status === 'paired' && typeof result.token === 'string') {
              await AsyncStorage.setItem(TOKEN_KEY, result.token);
              if (!cancelled) void connect();
              return;
            }
            if (result.status === 'expired') { void start(); return; }
          } catch { /* เน็ตสะดุด — รอบถัดไปลองใหม่ */ }
          later(() => void poll(), POLL_MS);
        };
        later(() => void poll(), POLL_MS);
      } catch {
        if (cancelled) return;
        setPhase({ kind: 'pairing', code: null, error: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่' });
        later(() => void start(), 15_000);
      }
    };
    void start();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [pairing, base, connect]);

  // จับคู่แล้ว: รับบิลผ่าน Realtime + ถามลิงก์ใหม่ทุก 5 นาที (โฆษณาใหม่ / ถูกยกเลิก)
  const link = phase.kind === 'linked' ? phase.link : null;
  const topic = link?.topic ?? null;
  const linkRef = useRef<Link | null>(null);
  useEffect(() => { linkRef.current = link; }, [link]);
  useEffect(() => {
    const current = linkRef.current;
    if (!topic || !current) return;
    let snapshot: CustomerDisplaySnapshot = idle();
    let lastPayload: CustomerDisplaySnapshot | null = null;
    let receivedAt = Date.now();
    const render = () => { const l = linkRef.current ?? current; publishDisplay({ snapshot, storeName: l.storeName, demo: false, ads: l.ads }); };
    render();
    const receiver = new RealtimeDisplayReceiver({
      supabaseUrl: current.supabaseUrl,
      publishableKey: current.publishableKey,
      topic,
      onSnapshot: (payload) => { if (!validateCustomerDisplayMessage(payload) || isOutdatedSnapshot(lastPayload, payload)) return; lastPayload = payload; snapshot = keepPendingDisplayPayment(snapshot, payload); receivedAt = Date.now(); render(); },
      onStatus: (status) => setConnected(status === 'connected'),
    }, {
      createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
    });
    receiver.start();
    // ผู้ส่งหาย (ปิดแอป/เน็ตขาด) เกิน 75 วิ → กลับหน้าโฆษณา ไม่ค้างบิลเก่า
    const stale = setInterval(() => { if (snapshot.status !== 'idle' && Date.now() - receivedAt > STALE_MS) { snapshot = idle(); render(); } }, 15_000);
    return () => { receiver.stop(); clearInterval(stale); setConnected(false); publishDisplay({ snapshot: null, storeName: '', demo: false, ads: null }); };
  }, [topic]);

  useEffect(() => {
    if (!topic) return;
    const timer = setInterval(async () => {
      const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
      if (!token) return;
      const result = await fetchLink(base, token);
      if (result.kind === 'ok') {
        if (result.link.topic !== topic) setPhase({ kind: 'linked', link: result.link });
        else { linkRef.current = result.link; publishDisplay({ ...readDisplay(), storeName: result.link.storeName, ads: result.link.ads }); }
      } else if (result.kind === 'unpaired') { await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined); setPhase({ kind: 'pairing', code: null, error: null }); }
      else if (result.kind === 'locked') setPhase({ kind: 'locked' });
    }, LINK_REFRESH_MS);
    return () => clearInterval(timer);
  }, [topic, base]);

  const exit = async (unpair: boolean) => {
    if (unpair) await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined);
    await AsyncStorage.removeItem(DISPLAY_MODE_KEY).catch(() => undefined);
    onExit();
  };

  const exitButton = <Pressable accessibilityRole="button" accessibilityLabel="ออกจากโหมดจอลูกค้า" onLongPress={() => setConfirmExit(true)} delayLongPress={1500} style={s.corner}><Text style={s.cornerText}>{connected || phase.kind !== 'linked' ? '·' : '⚠'}</Text></Pressable>;

  return <View style={s.fill}>
    <StatusBar hidden />
    {phase.kind === 'linked' ? <>
      <CustomerDisplayScreen />
      {!connected && <View pointerEvents="none" style={s.banner}><Text style={s.bannerText}>กำลังเชื่อมต่อใหม่…</Text></View>}
    </> : <View style={[s.fill, s.center]}>
      <Text style={s.brand}>StoreOS · จอลูกค้า</Text>
      {phase.kind === 'loading' && <ActivityIndicator color={theme.primary} size="large" />}
      {phase.kind === 'pairing' && <>
        <Text style={s.label}>รหัสจับคู่</Text>
        {phase.code ? <Text accessibilityLabel={`รหัส ${phase.code.split('').join(' ')}`} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={s.code}>{phase.code}</Text> : <ActivityIndicator color={theme.primary} size="large" />}
        <Text style={s.help}>ในแอป StoreOS POS เครื่องที่ใช้ขาย: เพิ่มเติม → จับคู่จอลูกค้า แล้วพิมพ์รหัสนี้</Text>
        <Text style={s.hint}>หรือหน้าขายบนเว็บ: ปุ่ม “ลูกค้า / คูปอง / จอลูกค้า” · รหัสเปลี่ยนเองทุก 10 นาที</Text>
        <Text style={s.hint}>ย้ายจอไปร้าน/สาขาอื่น: ให้ร้านเดิมกด “ยกเลิก” จอนี้ จอจะกลับมาขึ้นรหัสใหม่ แล้วให้ร้านใหม่พิมพ์รหัสนั้น</Text>
        {phase.error && <Text accessibilityRole="alert" style={s.error}>{phase.error}</Text>}
      </>}
      {phase.kind === 'locked' && <Text style={s.help}>แพ็กเกจของร้านยังไม่เปิดจอลูกค้า ติดต่อเจ้าของร้าน</Text>}
      {phase.kind === 'offline' && <><ActivityIndicator color={theme.primary} /><Text style={s.help}>ไม่มีอินเทอร์เน็ต กำลังลองเชื่อมต่อใหม่…</Text></>}
      <Pressable accessibilityRole="button" style={s.secondary} onPress={() => void exit(false)}><Text style={s.secondaryText}>กลับไปหน้าเข้าสู่ระบบ</Text></Pressable>
    </View>}
    {phase.kind === 'linked' && exitButton}
    {confirmExit && <View style={[StyleSheet.absoluteFill, s.center, s.dim]}>
      <View style={s.card}>
        <Text style={s.cardTitle}>ออกจากโหมดจอลูกค้า?</Text>
        <Pressable accessibilityRole="button" style={s.secondary} onPress={() => void exit(false)}><Text style={s.secondaryText}>ออก (จำการจับคู่ไว้)</Text></Pressable>
        <Pressable accessibilityRole="button" style={s.secondary} onPress={() => void exit(true)}><Text style={[s.secondaryText, { color: '#b42318' }]}>ออกและลืมการจับคู่</Text></Pressable>
        <Pressable accessibilityRole="button" style={s.secondary} onPress={() => setConfirmExit(false)}><Text style={s.secondaryText}>อยู่ต่อ</Text></Pressable>
      </View>
    </View>}
  </View>;
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#fff' },
  center: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 18 },
  brand: { fontSize: 22, fontWeight: '700', color: theme.primary },
  label: { fontSize: 18, color: '#475467' },
  code: { alignSelf: 'stretch', textAlign: 'center', fontSize: 88, fontWeight: '800', letterSpacing: 6, color: '#101828', fontVariant: ['tabular-nums'] },
  help: { fontSize: 18, color: '#344054', textAlign: 'center', maxWidth: 620 },
  hint: { fontSize: 15, color: '#667085', textAlign: 'center', maxWidth: 620 },
  error: { fontSize: 16, color: '#b42318' },
  secondary: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: '#d0d5dd', minWidth: 240, alignItems: 'center' },
  secondaryText: { fontSize: 16, color: '#344054', fontWeight: '600' },
  corner: { position: 'absolute', right: 0, bottom: 0, width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  cornerText: { fontSize: 18, color: '#98a2b3' },
  banner: { position: 'absolute', top: 12, alignSelf: 'center', backgroundColor: '#fef0c7', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 },
  bannerText: { color: '#93370d', fontWeight: '600' },
  dim: { backgroundColor: 'rgba(16,24,40,0.55)' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 24, gap: 12, alignItems: 'center' },
  cardTitle: { fontSize: 20, fontWeight: '700', color: '#101828' },
});
