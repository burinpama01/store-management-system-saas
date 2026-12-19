import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, Vibration, View } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { NativeOnlinePending } from '../../../src/modules/native-pos/parity-contracts';
import { ONLINE_ALERT_POLL_MS, acknowledgeOnlineAlert, initialOnlineAlert, onlineAlertStep, type OnlineAlertBanner } from './domain/online-alert';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = {
  request: Request;
  /** อยู่หน้าออเดอร์ออนไลน์อยู่แล้ว = เห็นเองแล้ว ไม่ต้องเตือน */
  viewingOnline: boolean;
  onOpen: () => void;
};

// เสียงเดียวกับ push ออเดอร์ใหม่ (Android ช่อง storeos_long_alert / แอป JDC / หน้าเว็บ)
const ALERT_SOUND = require('../assets/sounds/alert_new_order.mp3');

/** แถบ + เสียง + สั่น เมื่อมีออเดอร์ออนไลน์รอรับ (ทำงานเฉพาะตอนแอปเปิดอยู่หน้าจอ) */
export function OnlineAlert({ request, viewingOnline, onOpen }: Props) {
  const requestRef = useRef(request); requestRef.current = request;
  const viewingRef = useRef(viewingOnline); viewingRef.current = viewingOnline;
  const state = useRef(initialOnlineAlert());
  const player = useRef<AudioPlayer | null>(null);
  /** กดปิดเสียงระหว่าง seekTo ยังไม่เสร็จ → ห้ามเล่นต่อ */
  const playing = useRef(0);
  const [banner, setBanner] = useState<OnlineAlertBanner | null>(null);

  useEffect(() => {
    // เล่นได้แม้เปิดโหมดเงียบ (iPad ไม่มีระบบสั่น) · ไม่หยุดเพลงร้านที่เปิดจากแอปอื่น
    void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => undefined);
    try { player.current = createAudioPlayer(ALERT_SOUND); } catch { player.current = null; }
    return () => { player.current?.remove(); player.current = null; };
  }, []);

  function chime() {
    Vibration.vibrate([0, 400, 200, 400]);
    const sound = player.current;
    if (!sound) return;
    const attempt = ++playing.current;
    const play = () => { if (attempt === playing.current) sound.play(); };
    void sound.seekTo(0).then(play, play);
  }

  useEffect(() => {
    let cancelled = false; let busy = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const poll = async () => {
      // อยู่หน้าออนไลน์ = หน้านั้นโหลดรายการเองทุก 15 วิ ไม่ต้องยิงซ้ำ
      if (busy || viewingRef.current) return; busy = true;
      try {
        const pending = await requestRef.current<NativeOnlinePending>('online-pending');
        if (cancelled) return;
        const result = onlineAlertStep(state.current, { waiting: pending.waiting, codes: pending.codes }, Date.now(), viewingRef.current);
        state.current = result.state;
        setBanner(result.banner);
        if (result.chime) chime();
      } catch { /* เน็ตหลุด/ไม่มีสิทธิ์: รอรอบถัดไป ไม่รบกวนหน้าขาย */ } finally { busy = false; }
    };
    const start = () => { if (!timer) { void poll(); timer = setInterval(() => void poll(), ONLINE_ALERT_POLL_MS); } };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', next => next === 'active' ? start() : stop());
    return () => { cancelled = true; stop(); sub.remove(); };
  }, []);

  useEffect(() => {
    if (!viewingOnline) return;
    state.current = acknowledgeOnlineAlert(state.current);
    setBanner(null);
  }, [viewingOnline]);

  function acknowledge() { state.current = acknowledgeOnlineAlert(state.current); setBanner(null); playing.current++; player.current?.pause(); }

  if (!banner || viewingOnline) return null;
  return <View accessibilityRole="alert" style={[ui.card, { borderColor: theme.warning, borderWidth: 2, backgroundColor: '#fff7ea', marginHorizontal: 18, marginBottom: 12 }]}>
    <Text style={[ui.section, { color: theme.warning }]}>🔔 ออเดอร์ออนไลน์รอรับ {banner.waiting} รายการ</Text>
    {banner.codes.length > 0 && <Text style={ui.text}>ล่าสุด {banner.codes.map(code => `#${code}`).join(' · ')}</Text>}
    <View style={ui.actions}>
      <Btn label="เปิดดูออเดอร์" onPress={() => { acknowledge(); onOpen(); }} />
      <Btn secondary label="ปิดเสียง" onPress={acknowledge} />
    </View>
  </View>;
}
