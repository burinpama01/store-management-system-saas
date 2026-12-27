import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeMyAdvance, NativeMyAdvanceRow } from '../../../src/modules/native-pos/parity-contracts';
import { ADVANCE_STATUS, advanceAmountError, advanceBlocked, advanceMax, cashHint, parseAdvanceAmount, quickAmounts, usableMethod, type AdvancePayMethod } from './domain/advance';
import { dateTh } from './domain/attendance';
import { Btn, money, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void> };
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');
const STATUS_COLOR: Record<NativeMyAdvanceRow['status'], string> = { pending: '#8a5a00', paid: '#1f7a3d', rejected: theme.danger, cancelled: theme.muted };

/** เบิกเงินของฉัน — กติกาเดียวกับ /my-advance บนเว็บ (เซิร์ฟเวอร์ตรวจเพดานและสิทธิ์ทุกครั้ง) */
export function MyAdvance({ request, busy, perform }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [data, setData] = useState<NativeMyAdvance | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [amount, setAmount] = useState(''); const [chosen, setChosen] = useState<AdvancePayMethod | null>(null); const [reason, setReason] = useState('');

  async function load() {
    const generation = ++version.current;
    const result = await request<NativeMyAdvance>('my-advance');
    if (alive.current && generation === version.current) setData(result);
  }
  useEffect(() => {
    alive.current = true;
    void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); });
    return () => { alive.current = false; version.current++; };
  }, []);
  // โหลดยอดใหม่ทุกครั้งแม้ส่งไม่สำเร็จ: ถ้าเน็ตหลุดหลังเซิร์ฟเวอร์รับคำขอแล้ว จะเห็นคำขอในประวัติ ไม่ส่งซ้ำ
  const act = (work: () => Promise<string | void>) => perform(async () => {
    setMessage(null);
    try { const text = await work(); if (text && alive.current) setMessage({ text, error: false }); } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
    await load().catch(() => undefined);
  });

  if (!data) return <View style={{ gap: 14 }}><Text style={ui.title}>เบิกเงิน</Text>{message ? <><Text accessibilityRole="alert" style={ui.error}>{message.text}</Text><Btn secondary label="ลองใหม่" disabled={busy} onPress={() => void act(async () => { await load(); })} /></> : <Text style={ui.muted}>กำลังโหลด…</Text>}</View>;
  if (!data.enabled) return <View style={{ gap: 14 }}><Text style={ui.title}>เบิกเงิน</Text><Text style={ui.notice}>ร้านนี้ยังไม่เปิดให้เบิกเงินผ่านระบบ — ติดต่อผู้จัดการ</Text></View>;

  const method = usableMethod(data, chosen); const max = advanceMax(data, method); const blocked = advanceBlocked(data);
  const choose = (next: AdvancePayMethod) => {
    setChosen(next); const nextMax = advanceMax(data, next); const typed = parseAdvanceAmount(amount);
    if (typed !== null && typed > nextMax) setAmount(String(nextMax / 100));
  };
  const submit = () => {
    const satang = parseAdvanceAmount(amount); const invalid = advanceAmountError(satang, max);
    if (invalid) { setMessage({ text: invalid, error: true }); return; }
    void act(async () => {
      await request('advance-request', { amountSatang: satang, payMethod: method, reason: reason.trim() });
      if (alive.current) { setAmount(''); setReason(''); }
      return 'ส่งคำขอเบิกแล้ว รอผู้จัดการอนุมัติ';
    });
  };
  const cancel = (item: NativeMyAdvanceRow) => Alert.alert('ยกเลิกคำขอเบิก?', `ยอด ${money(item.requestedSatang)}`, [{ text: 'ไม่ยกเลิก', style: 'cancel' }, { text: 'ยกเลิกคำขอ', style: 'destructive', onPress: () => void act(async () => { await request('my-request-cancel', { kind: 'advance', id: item.id }); return 'ยกเลิกคำขอแล้ว'; }) }]);

  return <View style={{ gap: 14 }}>
    <Text style={ui.title}>เบิกเงิน</Text>
    <View style={ui.card}>
      <Text style={ui.small}>{data.cycle.kind === 'weekly' ? 'สัปดาห์นี้' : 'งวดนี้'} {dateTh(data.cycle.start)} ถึง {dateTh(data.cycle.end)} · ถึงวันนี้มาทำงาน {data.workedDays} วัน</Text>
      <View style={ui.rowBetween}>
        <View><Text style={ui.small}>ค่าแรงจากวันที่มาแล้ว</Text><Text style={ui.title}>{money(data.earnedSatang)}</Text></View>
        <View><Text style={ui.small}>เบิกได้อีก</Text><Text style={[ui.title, { color: theme.primary }]}>{money(data.availableSatang)}</Text></View>
      </View>
      {data.weeklyPaidSatang > 0 && <Text style={ui.small}>หักยอดรายสัปดาห์ที่รับไปแล้ว {money(data.weeklyPaidSatang)}</Text>}
      <Text style={ui.small}>เบิกได้ไม่เกินค่าแรงจากวันที่มาทำงานแล้ว · ยอดที่เบิกจะหักจากเงินเดือนรอบนี้อัตโนมัติ</Text>
    </View>
    {message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>}
    {blocked ? <Text style={ui.notice}>{blocked}</Text> : <View style={ui.card}>
      <Text style={ui.bold}>รับเงินเป็น</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>{(['cash', 'transfer'] as const).map(id => { const disabled = id === 'cash' && data.cashMaxSatang <= 0; return <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: method === id, disabled }} disabled={disabled} onPress={() => choose(id)} style={[st.method, method === id && st.on, disabled && { opacity: .4 }]}><Text style={{ color: method === id ? '#fff' : theme.primary, fontWeight: '600' }}>{id === 'cash' ? 'เงินสด' : 'โอนเข้าบัญชี'}</Text></Pressable>; })}</View>
      <Text style={ui.small}>{cashHint(data)}</Text>
      <Text style={ui.bold}>จำนวนเงินที่ต้องการเบิก (สูงสุด {money(max)})</Text>
      <TextInput accessibilityLabel="จำนวนเงินที่ต้องการเบิก" keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={theme.muted} maxLength={12} value={amount} onChangeText={setAmount} style={ui.input} />
      <View style={ui.actions}>{quickAmounts(max).map(item => <Btn key={item.label} secondary label={item.label} disabled={busy} onPress={() => setAmount(String(item.satang / 100))} />)}</View>
      <TextInput accessibilityLabel="เหตุผล" placeholder="เหตุผล (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={reason} onChangeText={setReason} style={ui.input} />
      <Btn label="ส่งคำขอเบิก" disabled={busy} onPress={submit} />
    </View>}
    <View style={ui.card}>
      <Text style={ui.section}>ประวัติการเบิก</Text>
      {!data.advances.length && <Text style={ui.muted}>ยังไม่เคยเบิก</Text>}
      {data.advances.map(item => <View key={item.id} style={st.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={ui.bold}>{money(item.approvedSatang ?? item.requestedSatang)}{item.approvedSatang !== null && item.approvedSatang !== item.requestedSatang ? ` (ขอ ${money(item.requestedSatang)})` : ''}</Text>
          <Text style={ui.small}>{dateTh(item.createdDate)}{item.paidDate ? ` · จ่าย ${dateTh(item.paidDate)} (${item.payMethod === 'transfer' ? 'โอน' : 'เงินสด'})` : ''}{item.status === 'paid' ? ` · หักแล้ว ${money(item.deductedSatang)}` : ''}</Text>
          {!!(item.reason || item.decisionNote) && <Text style={ui.small}>{[item.reason, item.decisionNote && `ผู้จัดการ: ${item.decisionNote}`].filter(Boolean).join(' · ')}</Text>}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}><Text style={{ color: STATUS_COLOR[item.status], fontSize: 12, fontWeight: '700' }}>{ADVANCE_STATUS[item.status]}</Text>{item.status === 'pending' && <Btn secondary danger label="ยกเลิก" disabled={busy} onPress={() => cancel(item)} />}</View>
      </View>)}
    </View>
  </View>;
}

const st = StyleSheet.create({
  method: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.soft }, on: { backgroundColor: theme.primary },
  row: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 },
});
