import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, Vibration, View } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { NativeOnlineOrder, NativeOnlinePending, NativeOnlineQueue, NativeQrPending } from '../../../src/modules/native-pos/parity-contracts';
import { ONLINE_ALERT_POLL_MS, acknowledgeOnlineAlert, initialOnlineAlert, onlineAlertStep, type OnlineAlertBanner } from './domain/online-alert';
import { cardOrder } from './domain/online-order-card';
import { OnlineOrderCard } from './OnlineOrderCard';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = {
  request: Request;
  /** อยู่หน้าออเดอร์ออนไลน์อยู่แล้ว = เห็นเองแล้ว ไม่ต้องเตือน */
  viewingOnline: boolean;
  onOpen: () => void;
  /** รับออเดอร์จากการ์ดแล้ว = เกิดบิล → พิมพ์ตั๋วครัว */
  onAccepted?: (orderId: string) => void;
};
type AlertKind = { operation: 'online-pending' | 'qr-pending'; title: string; pollMs: number };

// เสียงยาว ≈29 วิ ตัวเดียวกับ push ออเดอร์ออนไลน์/QR (iOS AlertNewOrder.caf / Android ช่อง storeos_long_alert / แอป JDC)
const ALERT_SOUND = require('../assets/sounds/alert_long_order.mp3');

const ONLINE: AlertKind = { operation: 'online-pending', title: 'ออเดอร์ออนไลน์รอรับ', pollMs: ONLINE_ALERT_POLL_MS };
// QR มี push เด้งทันทีอยู่แล้ว ตัวนี้เป็นทางสำรองตอนเปิดแอป → ถามห่างกว่า ลดภาระ Vercel/Supabase
export const QR_ALERT_POLL_MS = 30_000;
const QR: AlertKind = { operation: 'qr-pending', title: 'ออเดอร์ QR ใหม่', pollMs: QR_ALERT_POLL_MS };

/** แถบ + เสียง + สั่น เมื่อมีออเดอร์ออนไลน์รอรับ (ทำงานเฉพาะตอนแอปเปิดอยู่หน้าจอ) */
export function OnlineAlert(props: Props) { return <PendingOrderAlert kind={ONLINE} {...props} />; }

/** แถบ + เสียงยาว เมื่อมีออเดอร์ QR จากโต๊ะที่ครัวยังไม่รับ (ไม่รวมบุฟเฟต์) · viewingOnline = อยู่หน้าคิวครัว */
export function QrAlert(props: Props) { return <PendingOrderAlert kind={QR} {...props} />; }

function PendingOrderAlert({ kind, request, viewingOnline, onOpen, onAccepted }: Props & { kind: AlertKind }) {
  const requestRef = useRef(request); requestRef.current = request;
  const viewingRef = useRef(viewingOnline); viewingRef.current = viewingOnline;
  const state = useRef(initialOnlineAlert());
  const player = useRef<AudioPlayer | null>(null);
  /** กดปิดเสียงระหว่าง seekTo ยังไม่เสร็จ → ห้ามเล่นต่อ */
  const playing = useRef(0);
  /** มีเสียงของแถบนี้ค้างอยู่ — ไม่มีก็ไม่ต้องสั่งหยุด (กันไปตัดการสั่นของแถบอีกชนิด) */
  const ringing = useRef(false);
  const [banner, setBanner] = useState<OnlineAlertBanner | null>(null);

  const [orders, setOrders] = useState<NativeOnlineOrder[]>([]);
  const [accepting, setAccepting] = useState(false); const acceptLock = useRef(false);
  const [cardError, setCardError] = useState<string | null>(null);
  /** แถบล่าสุดที่วาด — ระหว่างรอผลรับออเดอร์ รอบถามอาจเพิ่ม/ลดรหัสไปแล้ว */
  const latest = useRef(banner); latest.current = banner;
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    // เล่นได้แม้เปิดโหมดเงียบ (iPad ไม่มีระบบสั่น) · ไม่หยุดเพลงร้านที่เปิดจากแอปอื่น
    void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => undefined);
    try { player.current = createAudioPlayer(ALERT_SOUND); } catch { player.current = null; }
    return () => { player.current?.remove(); player.current = null; };
  }, []);

  function chime() {
    ringing.current = true;
    Vibration.vibrate([0, 400, 200, 400]);
    const sound = player.current;
    if (!sound) return;
    const attempt = ++playing.current;
    const play = () => { if (attempt === playing.current) sound.play(); };
    void sound.seekTo(0).then(play, play);
  }

  /** หยุดเสียงยาวที่กำลังเล่น (รวมที่ seekTo ยังไม่เสร็จ) */
  function silence() { if (!ringing.current) return; ringing.current = false; playing.current++; player.current?.pause(); Vibration.cancel(); }

  useEffect(() => {
    let cancelled = false; let busy = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const poll = async () => {
      // อยู่หน้าออนไลน์ = หน้านั้นโหลดรายการเองทุก 15 วิ ไม่ต้องยิงซ้ำ
      if (busy || viewingRef.current) return; busy = true;
      try {
        const pending = await requestRef.current<NativeOnlinePending | NativeQrPending>(kind.operation);
        if (cancelled) return;
        const result = onlineAlertStep(state.current, { waiting: pending.waiting, codes: pending.codes }, Date.now(), viewingRef.current);
        state.current = result.state;
        setBanner(result.banner);
        // เครื่องอื่นรับ/ยกเลิกครบแล้ว → ตัดเสียงทันที ไม่ปล่อยไฟล์ ≈29 วิ เล่นจนจบ · ยังมีใบที่รอ = ร้องต่อ
        if (result.chime) chime(); else if (!result.banner) silence();
      } catch { /* เน็ตหลุด/ไม่มีสิทธิ์: รอรอบถัดไป ไม่รบกวนหน้าขาย */ } finally { busy = false; }
    };
    const start = () => { if (!timer) { void poll(); timer = setInterval(() => void poll(), kind.pollMs); } };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', next => next === 'active' ? start() : stop());
    return () => { cancelled = true; stop(); sub.remove(); };
  }, []);

  useEffect(() => {
    if (!viewingOnline) return;
    state.current = acknowledgeOnlineAlert(state.current);
    setBanner(null);
    silence();
  }, [viewingOnline]);

  // รายละเอียดออเดอร์สำหรับการ์ด: โหลดครั้งเดียวเมื่อมีรหัสใหม่ ไม่เพิ่มรอบถาม · โหลดไม่ได้ = ใช้แถบเตือนเดิม
  const codeKey = kind.operation === 'online-pending' && banner ? banner.codes.join('|') : '';
  useEffect(() => {
    if (!codeKey || codeKey.split('|').every(code => orders.some(order => order.code === code))) return;
    let live = true; let timer: ReturnType<typeof setTimeout> | null = null;
    // เน็ตหลุดตอนออเดอร์เข้า: ลองใหม่ตามจังหวะรอบถาม จนกว่าจะได้รายละเอียดหรือออเดอร์ถูกรับ
    requestRef.current<NativeOnlineQueue>('online-orders').then(queue => { if (live) setOrders(queue.orders); }, () => { if (live) timer = setTimeout(() => setRetry(n => n + 1), kind.pollMs); });
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [codeKey, retry]);

  async function accept(order: NativeOnlineOrder) {
    if (acceptLock.current) return; acceptLock.current = true; setAccepting(true); setCardError(null);
    try {
      const result = await requestRef.current<{ orderId: string | null }>('online-accept', { id: order.id });
      const now = latest.current; const left = now?.codes.filter(code => code !== order.code) ?? [];
      setOrders(all => all.filter(item => item.id !== order.id));
      if (left.length) setBanner({ waiting: Math.max(left.length, (now?.waiting ?? 1) - (now?.codes.includes(order.code) ? 1 : 0)), codes: left }); else acknowledge();
      if (result.orderId) onAccepted?.(result.orderId);
    } catch (error) { setCardError(error instanceof Error ? error.message : 'รับออเดอร์ไม่สำเร็จ'); }
    finally { acceptLock.current = false; setAccepting(false); }
  }

  function acknowledge() { state.current = acknowledgeOnlineAlert(state.current); setBanner(null); silence(); }

  if (!banner || viewingOnline) return null;
  const order = codeKey ? cardOrder(banner.codes, orders) : null;
  if (order) return <OnlineOrderCard order={order} waiting={banner.waiting} busy={accepting} error={cardError} onAccept={() => void accept(order)} onOpen={() => { acknowledge(); onOpen(); }} onLater={() => { setCardError(null); acknowledge(); }} />;
  return <View accessibilityRole="alert" style={[ui.card, { borderColor: theme.warning, borderWidth: 2, backgroundColor: '#fff7ea', marginHorizontal: 18, marginBottom: 12 }]}>
    <Text style={[ui.section, { color: theme.warning }]}>🔔 {kind.title} {banner.waiting} รายการ</Text>
    {banner.codes.length > 0 && <Text style={ui.text}>ล่าสุด {banner.codes.map(code => `#${code}`).join(' · ')}</Text>}
    <View style={ui.actions}>
      <Btn label="เปิดดูออเดอร์" onPress={() => { acknowledge(); onOpen(); }} />
      <Btn secondary label="ปิดเสียง" onPress={acknowledge} />
    </View>
  </View>;
}
