import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import type { NativeApprovalItem, NativeMyRequests } from '../../../src/modules/native-pos/parity-contracts';
import { LEAVE_TYPES, MAX_LEAVE_IMAGE_BASE64, STATE_LABEL, canPickLeaveDate, canShowMonth, leaveDays, monthTh, pickLeaveDate, shiftMonth, workingTodayWarning, type LeaveRange, type LeaveType } from './domain/approvals';
import { WEEKDAYS_TH, dateTh, monthGrid } from './domain/attendance';
import { STATE_COLOR } from './Approvals';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void> };
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/** ขอลา + คำขอของฉัน — กติกาเดียวกับ /my-leave บนเว็บ (เซิร์ฟเวอร์ตรวจวันทับ/งวดปิด/สิทธิ์ทุกข้อ) */
export function MyLeave({ request, busy, perform }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [data, setData] = useState<NativeMyRequests | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [type, setType] = useState<LeaveType>('sick');
  const [range, setRange] = useState<LeaveRange | null>(null); const [month, setMonth] = useState<string | null>(null);
  const [reason, setReason] = useState(''); const [image, setImage] = useState<{ uri: string; base64: string } | null>(null);

  async function load() {
    const generation = ++version.current;
    const result = await request<NativeMyRequests>('my-requests');
    if (!alive.current || generation !== version.current) return;
    setData(result); setRange(previous => previous ?? { from: result.today, to: result.today, open: false }); setMonth(previous => previous ?? result.today.slice(0, 7));
  }
  useEffect(() => {
    alive.current = true;
    void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); });
    return () => { alive.current = false; version.current++; };
  }, []);
  const act = (work: () => Promise<string | void>) => perform(async () => {
    setMessage(null);
    try { const text = await work(); if (text && alive.current) setMessage({ text, error: false }); } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
    await load().catch(() => undefined);
  });

  if (!data || !range || !month) return <View style={{ gap: 14 }}><Text style={ui.title}>ขอลา</Text>{message ? <><Text accessibilityRole="alert" style={ui.error}>{message.text}</Text><Btn secondary label="ลองใหม่" disabled={busy} onPress={() => void act(async () => { await load(); })} /></> : <Text style={ui.muted}>กำลังโหลด…</Text>}</View>;

  const days = leaveDays(range.from, range.to);
  const working = workingTodayWarning(range, data.today, data.workingSince);
  const attach = async () => {
    setMessage(null);
    try {
      // เลือกจากคลังรูปของระบบเท่านั้น (ไม่ขอสิทธิ์อ่านรูปทั้งเครื่อง); เซิร์ฟเวอร์เข้ารหัสใหม่และตัดพิกัดออก
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5, base64: true, exif: false });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset || !alive.current) return;
      if (!asset.base64) throw new Error('อ่านรูปไม่ได้ ลองเลือกรูปอื่น');
      if (asset.base64.length > MAX_LEAVE_IMAGE_BASE64) throw new Error('รูปใหญ่เกินไป ลองครอปหรือเลือกรูปที่เล็กลง');
      setImage({ uri: asset.uri, base64: asset.base64 });
    } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
  };
  const submit = () => act(async () => {
    await request('leave-request', { leaveType: type, dateFrom: range.from, dateTo: range.to, reason: reason.trim(), imageBase64: image?.base64 ?? null });
    if (alive.current) { setReason(''); setImage(null); setRange({ from: data.today, to: data.today, open: false }); setMonth(data.today.slice(0, 7)); }
    return 'ส่งคำขอลาแล้ว รอผู้จัดการอนุมัติ';
  });
  const cancel = (item: NativeApprovalItem) => Alert.alert('ยกเลิกคำขอนี้?', `${item.title} ${item.highlight} · ${item.subtitle}`, [{ text: 'ไม่ยกเลิก', style: 'cancel' }, { text: 'ยกเลิกคำขอ', style: 'destructive', onPress: () => void act(async () => { await request('my-request-cancel', { kind: item.kind, id: item.id }); return 'ยกเลิกคำขอแล้ว'; }) }]);
  const previousMonth = shiftMonth(month, -1); const nextMonth = shiftMonth(month, 1);

  return <View style={{ gap: 14 }}>
    <Text style={ui.title}>ขอลา</Text>
    {message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>}
    <View style={ui.card}>
      <View style={{ flexDirection: 'row', gap: 8 }}>{LEAVE_TYPES.map(({ id, label }) => <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: type === id }} onPress={() => setType(id)} style={[st.type, type === id && st.on]}><Text style={{ color: type === id ? '#fff' : theme.primary, fontWeight: '600' }}>{label}</Text></Pressable>)}</View>
      <View style={ui.rowBetween}>
        <Btn secondary label="‹" disabled={!canShowMonth(previousMonth, data.today)} onPress={() => setMonth(previousMonth)} /><Text style={ui.section}>{monthTh(month)}</Text><Btn secondary label="›" disabled={!canShowMonth(nextMonth, data.today)} onPress={() => setMonth(nextMonth)} />
      </View>
      <View style={st.week}>{WEEKDAYS_TH.map(day => <Text key={day} style={[st.cell, st.head]}>{day}</Text>)}</View>
      {monthGrid(month).map((week, w) => <View key={w} style={st.week}>{week.map((date, d) => {
        if (!date) return <View key={d} style={st.cell} />;
        const allowed = canPickLeaveDate(date, data.today); const selected = date >= range.from && date <= range.to;
        return <Pressable key={d} disabled={!allowed} accessibilityRole="button" accessibilityLabel={dateTh(date)} accessibilityState={{ selected, disabled: !allowed }} onPress={() => setRange(pickLeaveDate(range, date))} style={[st.cell, st.day, selected && st.on, date === data.today && st.today, !allowed && { opacity: .35 }]}><Text style={{ color: selected ? '#fff' : theme.text, fontWeight: '600' }}>{Number(date.slice(8))}</Text></Pressable>;
      })}</View>)}
      <Text style={ui.bold}>{range.from === range.to ? dateTh(range.from) : `${dateTh(range.from)} – ${dateTh(range.to)}`} รวม {days} วัน</Text>
      <Text style={ui.small}>{range.open ? 'ลาหลายวัน แตะวันสุดท้ายต่อได้เลย' : 'แตะวันแรก แล้วแตะวันสุดท้าย (ไม่เกิน 31 วัน)'}</Text>
      {working && <Text accessibilityLiveRegion="polite" style={st.warning}>{working}</Text>}
      <TextInput accessibilityLabel="เหตุผล" placeholder="เหตุผล (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={reason} onChangeText={setReason} style={ui.input} />
      {image ? <View style={ui.rowBetween}><Image accessibilityLabel="รูปที่แนบ" source={{ uri: image.uri }} style={st.thumb} /><Btn secondary danger label="เอารูปออก" disabled={busy} onPress={() => setImage(null)} /></View> : <Btn secondary label="แนบรูป เช่น ใบรับรองแพทย์" disabled={busy} onPress={() => void attach()} />}
      <Text style={ui.small}>รูปไม่บังคับ เห็นเฉพาะคุณกับผู้อนุมัติ</Text>
      <Btn label="ส่งคำขอ" disabled={busy} onPress={() => void submit()} />
    </View>
    <View style={ui.card}>
      <Text style={ui.section}>คำขอของฉัน</Text>
      {!data.requests.length && <Text style={ui.muted}>ยังไม่มีคำขอ</Text>}
      {data.requests.map(item => <View key={`${item.kind}:${item.id}`} style={st.request}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={ui.bold}>{item.title} {item.highlight}</Text><Text style={ui.small}>{item.subtitle}</Text>{item.state === 'rejected' && item.decisionNote && <Text style={[ui.small, { color: theme.danger }]}>เหตุผล: {item.decisionNote}</Text>}</View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}><Text style={{ color: STATE_COLOR[item.state], fontSize: 12, fontWeight: '700' }}>{STATE_LABEL[item.state]}</Text>{item.state === 'pending' && <Btn secondary danger label="ยกเลิก" disabled={busy} onPress={() => cancel(item)} />}</View>
      </View>)}
    </View>
  </View>;
}

const st = StyleSheet.create({
  type: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.soft }, on: { backgroundColor: theme.primary },
  week: { flexDirection: 'row', gap: 4 }, cell: { flex: 1, alignItems: 'center', justifyContent: 'center' }, head: { color: theme.muted, fontSize: 12, textAlign: 'center' },
  day: { minHeight: 44, borderRadius: 10, backgroundColor: '#f8f4ee' }, today: { borderWidth: 2, borderColor: theme.primary },
  warning: { color: '#5e3d00', backgroundColor: '#fff3d6', padding: 12, borderRadius: 10, lineHeight: 22 },
  thumb: { width: 72, height: 72, borderRadius: 10 }, request: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 },
});
