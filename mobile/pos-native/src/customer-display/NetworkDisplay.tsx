import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeDisplayLink, NativeDisplayLinks } from '../../../../src/modules/native-pos/parity-contracts';
import { DisplayBroadcaster, LINKS_RETRY_MS } from './shared/network-sender';
import { readDisplay, subscribeDisplay } from './store';
import { theme } from '../theme';

const DEVICE_ID_KEY = 'storeos.deviceId';
/** รายการจอถามใหม่ทุก 5 นาที (จอที่ถูกยกเลิกจากเครื่องอื่นจะหยุดได้รับบิล) */
export const NETWORK_LINKS_REFRESH_MS = 5 * 60_000;

/** รหัสสุ่มของแอปเครื่องนี้ — ใช้ผูกจอลูกค้ากับ "เครื่องขายเครื่องนี้" (ไม่ใช่ข้อมูลส่วนตัว) */
export async function deviceId(): Promise<string> {
  const saved = await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => null);
  if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
  const next = Crypto.randomUUID();
  await AsyncStorage.setItem(DEVICE_ID_KEY, next).catch(() => undefined);
  return next;
}

type Request = <T>(operation: string, body?: unknown) => Promise<T>;

/**
 * ส่งบิลไปจอลูกค้าผ่านเครือข่ายที่ผูกกับเครื่องนี้ — ทำงานเมื่อร้านเปิดฟีเจอร์จอลูกค้า และไม่ใช่โหมดสาธิต
 * คืนรายการจอ + ฟังก์ชันโหลดใหม่ (ใช้หลังจับคู่/ยกเลิก)
 */
export function useNetworkDisplay(input: { active: boolean; supabaseUrl?: string; publishableKey?: string; request: Request; storeKey: string }) {
  const { active, supabaseUrl, publishableKey, storeKey } = input;
  const [links, setLinks] = useState<{ storeKey: string; list: NativeDisplayLink[] }>({ storeKey: '', list: [] });
  const [id, setId] = useState<string | null>(null);
  const requestRef = useRef(input.request);
  useEffect(() => { requestRef.current = input.request; });
  // สร้างครั้งเดียวต่ออายุหน้าจอ (useState initializer ไม่รันซ้ำทุก render)
  const [sender] = useState(() => new DisplayBroadcaster({
    fetch: (url, init) => fetch(url, init),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  }));

  useEffect(() => { void deviceId().then(setId); }, []);

  const refresh = useCallback(async () => {
    if (!active || !id) return;
    const result = await requestRef.current<NativeDisplayLinks>('display-links', { deviceId: id });
    setLinks({ storeKey, list: result.links });
  }, [active, id, storeKey]);

  // โหลดรายการจอเมื่อเข้าร้าน + ทุก 5 นาที (เปลี่ยนร้าน = รายการของร้านใหม่)
  useEffect(() => {
    if (!active || !id) return;
    let alive = true; let loaded = false; let tries = 0; let retry: ReturnType<typeof setTimeout> | undefined;
    const load = (): Promise<void> => requestRef.current<NativeDisplayLinks>('display-links', { deviceId: id }).then(result => { if (!alive) return; loaded = true; setLinks({ storeKey, list: result.links }); }).catch(() => {
      if (!alive || loaded || tries >= LINKS_RETRY_MS.length) return;
      clearTimeout(retry); retry = setTimeout(() => void load(), LINKS_RETRY_MS[tries++]);
    });
    void load();
    const timer = setInterval(() => void load(), NETWORK_LINKS_REFRESH_MS);
    return () => { alive = false; clearInterval(timer); clearTimeout(retry); };
  }, [active, id, storeKey]);

  // ตั้งปลายทาง + ฟังบิลจากหน้าขาย (store เดียวกับจอที่สองในเครื่อง)
  // ออกจากร้าน/ปิดฟีเจอร์ = ไม่มีจอปลายทาง (รายการเดิมไม่ใช้ต่อ)
  // จอของสาขาอื่นใช้ไม่ได้: สลับสาขาแล้วรายการใหม่ยังไม่มา/โหลดพลาด = ยังไม่ส่งไปไหน
  const visibleLinks = active && id && links.storeKey === storeKey ? links.list : [];
  const topics = visibleLinks.map(link => link.topic).join(',');
  useEffect(() => () => sender.reset(), [sender, storeKey]);
  useEffect(() => {
    if (!active || !supabaseUrl || !publishableKey || !topics) { sender.setTarget(null); return; }
    sender.setTarget({ supabaseUrl, publishableKey, topics: topics.split(',') });
    const push = () => { const display = readDisplay(); if (display.storeId === storeKey) sender.push(display.snapshot); };
    push();
    const unsubscribe = subscribeDisplay(push);
    return () => { unsubscribe(); };
  }, [active, supabaseUrl, publishableKey, topics, sender, storeKey]);

  useEffect(() => () => sender.stop(), [sender]);

  return { links: visibleLinks, refresh, deviceId: id };
}

/** การ์ด "จอลูกค้าผ่านเครือข่าย" ในหน้าตั้งค่า — ใส่รหัสจากจอ /display + รายการจอที่จับคู่ */
export function NetworkDisplaySettings({ featureOn, base, links, deviceId: id, request, onChanged }: {
  featureOn: boolean | null;
  base: string;
  links: NativeDisplayLink[];
  deviceId: string | null;
  request: Request;
  onChanged: () => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  if (featureOn === false) {
    return <View style={st.card}><Text style={st.title}>จอลูกค้าผ่านเครือข่าย</Text><Text style={st.muted}>แพ็กเกจของร้านยังไม่เปิดฟีเจอร์จอลูกค้า</Text></View>;
  }
  const compact = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pair = async () => {
    if (!id || compact.length !== 6) return;
    setBusy(true); setNote(null);
    try {
      await request('display-pair', { code: compact, deviceId: id });
      setCode('');
      setNote({ error: false, text: 'จับคู่แล้ว — จอจะแสดงบิลของเครื่องนี้ภายในไม่กี่วินาที' });
      await onChanged().catch(() => undefined);
    } catch (error) {
      setNote({ error: true, text: error instanceof Error ? error.message : 'จับคู่ไม่สำเร็จ' });
    } finally { setBusy(false); }
  };
  const unlink = async (link: NativeDisplayLink) => {
    setBusy(true); setNote(null);
    try {
      await request('display-unlink', { id: link.id });
      await onChanged().catch(() => undefined);
    } catch (error) {
      setNote({ error: true, text: error instanceof Error ? error.message : 'ยกเลิกไม่สำเร็จ' });
    } finally { setBusy(false); }
  };
  return <View style={st.card}>
    <Text style={st.title}>จอลูกค้าผ่านเครือข่าย</Text>
    <Text style={st.muted}>ใช้คอมพิวเตอร์ แท็บเล็ต หรือทีวีที่มีเบราว์เซอร์เป็นจอลูกค้า: เปิด {base.replace(/^https?:\/\//, '')}/display บนเครื่องนั้น แล้วพิมพ์รหัส 6 ตัวที่ขึ้นบนจอลงช่องด้านล่าง กด “จับคู่” — จอจะแสดงบิลจากเครื่องนี้และโฆษณาของร้าน</Text>
    <View style={st.row}>
      <TextInput accessibilityLabel="รหัสจากจอลูกค้า" placeholder="เช่น ABC-DEF" autoCapitalize="characters" autoCorrect={false} maxLength={7} value={code} onChangeText={setCode} editable={!busy} style={st.input} onSubmitEditing={() => void pair()} returnKeyType="done" />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || compact.length !== 6 || !id }} disabled={busy || compact.length !== 6 || !id} onPress={() => void pair()} style={[st.button, (busy || compact.length !== 6 || !id) && { opacity: 0.5 }]}><Text style={st.buttonText}>จับคู่</Text></Pressable>
    </View>
    {note ? <Text accessibilityRole="alert" style={note.error ? st.error : st.ok}>{note.text}</Text> : null}
    {links.map(link => <View key={link.id} style={st.linkRow}>
      <View style={{ flex: 1 }}>
        <Text style={st.linkName}>{link.label ?? 'จอลูกค้า'}</Text>
        <Text style={st.muted}>{link.status === 'paired' ? 'เชื่อมแล้ว' : 'กำลังเชื่อม…'}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`ยกเลิกจอ ${link.label ?? ''}`} disabled={busy} onPress={() => void unlink(link)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={st.danger}>ยกเลิก</Text></Pressable>
    </View>)}
    <Text style={st.small}>ต้องมีอินเทอร์เน็ตทั้งสองเครื่อง · บิลส่งตรงไปที่จอ ไม่ผ่านการบันทึก · จับคู่ได้ไม่เกิน 5 จอต่อเครื่อง</Text>
    <Text style={st.small}>ย้ายจอไปร้าน/สาขาอื่น: กด “ยกเลิก” ที่จอนั้นด้านบน จอจะขึ้นรหัสใหม่ แล้วให้เครื่องของร้านใหม่พิมพ์รหัสนั้น</Text>
  </View>;
}

const st = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 16, gap: 8, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: theme.text, fontWeight: '700', fontSize: 16 },
  muted: { color: theme.muted },
  small: { color: theme.muted, fontSize: 12 },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, fontSize: 20, letterSpacing: 2, color: theme.text },
  button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, backgroundColor: theme.primary, justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '700' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 },
  linkName: { color: theme.text, fontWeight: '700' },
  error: { color: theme.danger },
  ok: { color: theme.primary },
  danger: { color: theme.danger, fontWeight: '700' },
});
