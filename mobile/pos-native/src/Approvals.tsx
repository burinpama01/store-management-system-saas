import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeAdvanceCap, NativeApprovalItem, NativeApprovals } from '../../../src/modules/native-pos/parity-contracts';
import { APPROVALS_POLL_MS, KIND_LABEL, STATE_LABEL, approveConfirmText, approveEffectText, baht } from './domain/approvals';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void>; onPending: (count: number) => void };
type Filter = 'all' | NativeApprovalItem['kind'];
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const keyOf = (item: NativeApprovalItem) => `${item.kind}:${item.id}`;
export const STATE_COLOR: Record<NativeApprovalItem['state'], string> = { pending: '#92400e', approved: '#166534', rejected: theme.danger, cancelled: theme.muted };

/** รออนุมัติ (เจ้าของ/ผู้จัดการ) — คำขอชุดเดียวกับ /approvals บนเว็บ เซิร์ฟเวอร์ตรวจสิทธิ์และกติกาทุกข้อ */
export function Approvals({ request, busy, perform, onPending }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [data, setData] = useState<NativeApprovals | null>(null);
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [filter, setFilter] = useState<Filter>('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function load() {
    const generation = ++version.current;
    const result = await request<NativeApprovals>('approvals');
    if (!alive.current || generation !== version.current) return;
    setData(result); if (!result.errors.length) onPending(result.pending.length);
  }
  useEffect(() => {
    alive.current = true;
    void load().catch(error => { if (alive.current) setMessage({ text: errorText(error, 'โหลดคำขอไม่สำเร็จ'), error: true }); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load().catch(() => undefined); }, APPROVALS_POLL_MS);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void load().catch(() => undefined); });
    return () => { alive.current = false; version.current++; clearInterval(timer); sub.remove(); };
  }, []);

  const refresh = () => perform(async () => {
    setMessage(null);
    try { await load(); } catch (error) { if (alive.current) setMessage({ text: errorText(error, 'โหลดคำขอไม่สำเร็จ'), error: true }); }
  });
  const open = openKey && data ? [...data.pending, ...data.done].find(item => keyOf(item) === openKey) ?? null : null;
  if (open) return <Detail key={openKey} item={open} request={request} busy={busy} perform={perform} onBack={() => setOpenKey(null)} onDone={text => { setOpenKey(null); setMessage({ text, error: false }); }} reload={load} />;

  const source = data ? data[tab] : [];
  const list = filter === 'all' ? source : source.filter(item => item.kind === filter);
  return <View style={{ gap: 14 }}>
    <View style={ui.rowBetween}><Text style={ui.title}>รออนุมัติ</Text><Btn secondary label="รีเฟรช" disabled={busy} onPress={() => void refresh()} /></View>
    {message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>}
    {openKey && data && <Text style={ui.muted}>คำขอที่เปิดอยู่ถูกดำเนินการหรือยกเลิกไปแล้ว</Text>}
    {data?.errors.map(text => <Text key={text} style={ui.error}>{text} กดรีเฟรชเพื่อลองใหม่</Text>)}
    <View accessibilityRole="tablist" style={st.tabs}>{(['pending', 'done'] as const).map(id => <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={[st.tab, tab === id && st.tabOn]}><Text style={[st.tabText, tab === id && { color: theme.primary }]}>{id === 'pending' ? `รอ${data ? ` (${data.pending.length})` : ''}` : 'เสร็จแล้ว'}</Text></Pressable>)}</View>
    {data && <View style={ui.actions}>{(['all', ...data.kinds] as Filter[]).map(id => <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: filter === id }} onPress={() => setFilter(id)} style={[st.filter, filter === id && st.filterOn]}><Text style={{ color: filter === id ? '#fff' : theme.primary, fontWeight: '600' }}>{id === 'all' ? 'ทั้งหมด' : KIND_LABEL[id]}</Text></Pressable>)}</View>}
    {!data ? !message && <Text style={ui.muted}>กำลังโหลด…</Text> : !list.length ? <Text style={[ui.muted, { textAlign: 'center', paddingVertical: 24 }]}>{filter !== 'all' ? `ไม่มีคำขอ${KIND_LABEL[filter]}ในแท็บนี้` : tab === 'pending' ? 'ไม่มีคำขอค้าง' : 'ยังไม่มีคำขอที่ดำเนินการแล้ว'}</Text> : list.map(item => <Pressable key={keyOf(item)} accessibilityRole="button" accessibilityLabel={`${item.title} ${item.employeeName} ${item.highlight}`} onPress={() => { setMessage(null); setOpenKey(keyOf(item)); }} style={({ pressed }) => [ui.card, st.row, pressed && { opacity: .7 }]}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={ui.bold}>{item.title}</Text><Text numberOfLines={1} style={ui.text}>{item.employeeName}</Text><Text style={ui.small}>{item.subtitle}</Text></View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}><Text style={st.highlight}>{item.highlight}</Text>{tab === 'done' && <Text style={{ color: STATE_COLOR[item.state], fontSize: 12, fontWeight: '700' }}>{STATE_LABEL[item.state]}</Text>}</View>
    </Pressable>)}
  </View>;
}

function Detail({ item, request, busy, perform, onBack, onDone, reload }: { item: NativeApprovalItem; request: Request; busy: boolean; perform: Props['perform']; onBack: () => void; onDone: (text: string) => void; reload: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false); const [note, setNote] = useState('');
  const [cap, setCap] = useState<NativeAdvanceCap | 'failed' | null>(null);
  const waiting = item.state === 'pending';
  // ปุ่มย้อนกลับ Android: ปิดรายละเอียดกลับไปรายการ ไม่ออกจากหน้ารออนุมัติ (listener ล่าสุดถูกเรียกก่อน)
  const back = useRef(onBack); back.current = onBack;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (item.kind !== 'advance' || !waiting) return;
    let active = true;
    request<NativeAdvanceCap>('approval-advance-cap', { id: item.id }).then(value => { if (active) setCap(value); }, () => { if (active) setCap('failed'); });
    return () => { active = false; };
  }, [item.id]);

  const decide = (decision: 'approve' | 'reject') => perform(async () => {
    setError(null);
    try {
      await request('approval-decide', { kind: item.kind, id: item.id, decision, ...(decision === 'reject' && note.trim() ? { note: note.trim() } : {}) });
    } catch (cause) { setError(errorText(cause, 'ทำรายการไม่สำเร็จ')); return; }
    onDone(`${decision === 'approve' ? 'อนุมัติ' : 'ปฏิเสธ'}${item.title}ของ ${item.employeeName} แล้ว`);
    await reload().catch(() => undefined);
  });
  const approve = () => {
    const confirm = approveConfirmText(item);
    if (!confirm) { void decide('approve'); return; }
    Alert.alert('ยืนยันจ่ายเงินเบิก', confirm, [{ text: 'ยกเลิก', style: 'cancel' }, { text: 'ยืนยันจ่าย', onPress: () => void decide('approve') }]);
  };
  const capText = cap === null ? 'กำลังคำนวณ…' : cap === 'failed' ? 'คำนวณไม่ได้ (ระบบจะตรวจอีกครั้งตอนยืนยัน)' : cap.availableSatang === null ? '—' : baht(cap.availableSatang);
  const overCap = cap && cap !== 'failed' && cap.availableSatang !== null && item.amountSatang !== undefined && item.amountSatang > cap.availableSatang;

  return <View style={{ gap: 14 }}>
    <View style={ui.rowBetween}><Btn secondary label="‹ กลับ" disabled={busy} onPress={onBack} /><Text style={ui.title}>{item.title}</Text></View>
    <View style={ui.card}>
      <Field label="พนักงาน" value={item.employeeName} />
      {item.fields.map(field => <Field key={field.label} {...field} />)}
      {item.kind === 'advance' && waiting && <Field label="เบิกได้สูงสุด" value={capText} />}
      {!waiting && <Field label="สถานะ" value={STATE_LABEL[item.state]} color={STATE_COLOR[item.state]} />}
      {!waiting && item.decisionNote && <Field label="หมายเหตุ" value={item.decisionNote} />}
    </View>
    {item.kind === 'leave' && item.hasImage && <LeaveImage id={item.id} request={request} />}
    {waiting && <Text style={st.effect}>{approveEffectText(item)}{overCap ? ' · ยอดเกินที่เบิกได้ตอนนี้ ยืนยันไม่ได้' : ''}{cap && cap !== 'failed' && cap.cashShort ? ' · เงินสดในลิ้นชักไม่พอ ยืนยันไม่ได้' : ''}</Text>}
    {waiting && item.isOwn && <Text style={ui.muted}>นี่เป็นคำขอของคุณเอง ให้ผู้อนุมัติคนอื่นกด</Text>}
    {error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {waiting && !item.isOwn && rejecting && <View style={{ gap: 6 }}><Text style={ui.muted}>เหตุผลที่ปฏิเสธ (ไม่บังคับ พนักงานจะเห็นข้อความนี้)</Text><TextInput accessibilityLabel="เหตุผลที่ปฏิเสธ" maxLength={200} autoFocus value={note} onChangeText={setNote} style={ui.input} /></View>}
    {waiting && !item.isOwn && <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ flex: 1 }}>{rejecting ? <Btn secondary label="ยกเลิก" disabled={busy} onPress={() => setRejecting(false)} /> : <Btn secondary danger label="ปฏิเสธ" disabled={busy} onPress={() => setRejecting(true)} />}</View>
      <View style={{ flex: 1 }}>{rejecting ? <Btn label="ยืนยันปฏิเสธ" disabled={busy} onPress={() => void decide('reject')} /> : <Btn label="ยืนยัน" disabled={busy} onPress={approve} />}</View>
    </View>}
  </View>;
}

function Field({ label, value, color }: { label: string; value: string; color?: string }) {
  return <View style={st.field}><Text style={[ui.muted, { width: 104 }]}>{label}</Text><Text style={[ui.text, { flex: 1, fontWeight: '600' }, color ? { color } : null]}>{value}</Text></View>;
}

/** รูปแนบส่วนตัว — ขอลิงก์ชั่วคราว 5 นาทีตอนเปิดดู ไม่เก็บลิงก์ไว้ในเครื่อง */
function LeaveImage({ id, request }: { id: string; request: Request }) {
  const [url, setUrl] = useState<string | null>(null); const [failed, setFailed] = useState(false); const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setFailed(false); setUrl(null);
    request<{ url: string }>('approval-leave-image', { id }).then(result => { if (active) setUrl(result.url); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, attempt]);
  if (failed) return <View style={ui.rowBetween}><Text style={ui.error}>โหลดรูปแนบไม่ได้</Text><Btn secondary label="ลองใหม่" onPress={() => setAttempt(value => value + 1)} /></View>;
  if (!url) return <Text style={ui.muted}>กำลังโหลดรูปแนบ…</Text>;
  return <Image accessibilityLabel="รูปแนบคำขอลา" source={{ uri: url }} resizeMode="contain" onError={() => setFailed(true)} style={st.image} />;
}

const st = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: theme.border },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: theme.primary }, tabText: { color: theme.muted, fontSize: 15, fontWeight: '700' },
  filter: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: theme.soft }, filterOn: { backgroundColor: theme.primary },
  row: { flexDirection: 'row', alignItems: 'flex-start' }, highlight: { color: theme.primary, fontSize: 15, fontWeight: '700' },
  field: { flexDirection: 'row', gap: 10 }, effect: { backgroundColor: '#fef3c7', color: '#5e3d00', padding: 12, borderRadius: 10, lineHeight: 22 },
  image: { width: '100%', height: 380, borderRadius: 12, backgroundColor: '#f1ece4' },
});
