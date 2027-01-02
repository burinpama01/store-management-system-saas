import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { NativeOwnUse, NativeOwnUseItem, NativeOwnUsePerson, NativeOwnUseSaved, NativeStockItem } from '../../../src/modules/native-pos/stock-contracts';
import { Btn, ui } from './ParityUi';
import { ownUseDetail, ownUseDone, ownUseTitle } from './domain/own-use';
import { countedQty, qtyText, singleUnit } from './domain/stock';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Perform = (work: () => Promise<void>) => Promise<void>;
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/** ต้องแตะชื่อเองทุกครั้ง ไม่เลือกให้ล่วงหน้า: คนกดอาจไม่ใช่คนกิน */
function People({ people, value, disabled, onChange }: { people: NativeOwnUsePerson[]; value: string | null; disabled: boolean; onChange: (id: string) => void }) {
  return <View accessibilityRole="radiogroup" style={ui.actions}>{people.map(person => <Pressable key={person.userId} accessibilityRole="radio" accessibilityLabel={person.name} accessibilityState={{ checked: value === person.userId, disabled }} disabled={disabled} onPress={() => onChange(person.userId)} style={[st.person, value === person.userId && st.on]}><Text style={[st.personText, value === person.userId && { color: '#fff' }]}>{value === person.userId ? '✓ ' : ''}{person.name}{person.me ? ' (ฉัน)' : person.kind === 'owner' ? ' (เจ้าของ)' : ''}</Text></Pressable>)}</View>;
}

/** หน้าใช้เองจากบิล: เปิดจากหน้าเลือกวิธีจ่าย · ไม่สร้างออเดอร์ ไม่เข้ายอดขาย ไม่แตะเงินสด */
export function OwnUseBill({ request, busy, perform, items, requestId, onSaved }: { request: Request; busy: boolean; perform: Perform; items: NativeOwnUseItem[]; requestId: string; onSaved: (text: string) => Promise<void> }) {
  const alive = useRef(true);
  const [people, setPeople] = useState<NativeOwnUsePerson[] | null>(null); const [person, setPerson] = useState<string | null>(null);
  const [ownCup, setOwnCup] = useState(false); const [note, setNote] = useState(''); const [error, setError] = useState('');
  const load = () => request<NativeOwnUse>('own-use').then(sheet => { if (alive.current) { setPeople(sheet.people); setError(sheet.enabled ? '' : 'สาขานี้ยังไม่ได้เปิดบันทึกการใช้วัตถุดิบ'); } }, failure => { if (alive.current) setError(errorText(failure)); });
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, []);
  const name = people?.find(item => item.userId === person)?.name;
  const save = () => void perform(async () => {
    setError('');
    try { const saved = await request<NativeOwnUseSaved>('own-use-save', { requestId, consumerId: person, ownCup, note: note.trim(), items }); await onSaved(ownUseDone(saved, name ?? '')); } catch (failure) { if (alive.current) setError(errorText(failure)); }
  });
  return <View style={{ gap: 12 }}>
    <Text style={ui.text}>บันทึกว่าร้านใช้เอง ไม่รับเงินและไม่นับเป็นยอดขาย ต้นทุนขึ้นในรายงานของเสีย</Text>
    <Text style={ui.bold}>ใครกินหรือใช้</Text>
    {people ? <People people={people} value={person} disabled={busy} onChange={setPerson} /> : !error && <Text style={ui.muted}>กำลังโหลดรายชื่อ…</Text>}
    <Pressable accessibilityRole="checkbox" accessibilityLabel="ใช้แก้วส่วนตัว" accessibilityState={{ checked: ownCup, disabled: busy }} disabled={busy} onPress={() => setOwnCup(value => !value)} style={[st.person, ownCup && st.on]}><Text style={[st.personText, ownCup && { color: '#fff' }]}>{ownCup ? '✓ ' : ''}ใช้แก้วส่วนตัว (ไม่ตัดแก้ว ฝา หลอด)</Text></Pressable>
    <TextInput accessibilityLabel="หมายเหตุใช้เอง" placeholder="หมายเหตุ (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={note} onChangeText={setNote} style={ui.input} />
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {!!error && !people && <Btn outline label="ลองใหม่" disabled={busy} onPress={() => void load()} />}
    <Btn label={name ? `บันทึกใช้เองของ ${name}` : 'เลือกชื่อก่อนบันทึก'} disabled={busy || !name} onPress={save} />
  </View>;
}

/** แท็บใช้เองในหน้าสต็อก: หยิบวัตถุดิบไปใช้ (ไม่ใช่เมนู) และรายการของวันนี้พร้อมปุ่มยกเลิก */
export function OwnUseStock({ request, busy, perform, items, onChanged }: { request: Request; busy: boolean; perform: Perform; items: NativeStockItem[]; onChanged: () => Promise<void> }) {
  const alive = useRef(true); const requestId = useRef(Crypto.randomUUID());
  const [sheet, setSheet] = useState<NativeOwnUse | null>(null); const [query, setQuery] = useState(''); const [picked, setPicked] = useState<string | null>(null);
  const [full, setFull] = useState(''); const [rest, setRest] = useState(''); const [person, setPerson] = useState<string | null>(null); const [note, setNote] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const load = async () => { const result = await request<NativeOwnUse>('own-use'); if (alive.current) setSheet(result); };
  useEffect(() => { alive.current = true; void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); }); return () => { alive.current = false; }; }, []);
  const act = (work: () => Promise<string>) => void perform(async () => {
    setMessage(null);
    try { const text = await work(); if (alive.current) setMessage({ text, error: false }); } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
    await load().catch(() => undefined); await onChanged().catch(() => undefined);
  });
  const notice = message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>;
  if (!sheet) return notice || <Text style={ui.muted}>กำลังโหลด…</Text>;
  const item = items.find(value => value.ingredientId === picked); const name = sheet.people.find(value => value.userId === person)?.name;
  const qty = item ? countedQty(full, rest, item) : null; const needle = query.trim().toLowerCase();
  // แก้ตัวเลขหรือของ = คำขอใหม่ · กดซ้ำหลังเน็ตหลุด = คำขอเดิม
  const edit = (change: () => void) => { requestId.current = Crypto.randomUUID(); change(); };
  const save = () => act(async () => {
    const saved = await request<NativeOwnUseSaved>('own-use-save', { requestId: requestId.current, consumerId: person, ownCup: false, note: note.trim(), items: [{ ingredientId: item!.ingredientId, quantity: qty }] });
    const text = saved.repeated ? ownUseDone(saved, name ?? '') : `บันทึก ${item!.name} ${qtyText(qty!, item!)} ของ ${name} แล้ว`;
    if (alive.current) edit(() => { setPicked(null); setFull(''); setRest(''); setNote(''); setPerson(null); setQuery(''); });
    return text;
  });
  const cancel = (id: string, title: string) => Alert.alert('ยกเลิกรายการใช้เอง?', title, [{ text: 'ไม่ยกเลิก', style: 'cancel' }, { text: 'ยกเลิกรายการ', style: 'destructive', onPress: () => act(async () => { await request('own-use-cancel', { id }); return `ยกเลิก ${title} แล้ว`; }) }]);
  return <View style={{ gap: 14 }}>
    {notice}
    <View style={ui.card}>
      <Text style={ui.section}>หยิบวัตถุดิบไปใช้เอง</Text>
      <Text style={ui.small}>ถ้าเป็นเมนู เช่น กาแฟ 1 แก้ว ให้กดจากหน้าขาย ตรงที่เลือกวิธีจ่ายเงิน แล้วเลือกใช้เอง</Text>
      {item ? <View style={ui.rowBetween}><Text style={[ui.bold, { flexShrink: 1 }]}>{item.name}</Text><Btn outline label="เปลี่ยน" disabled={busy} onPress={() => edit(() => { setPicked(null); setFull(''); setRest(''); })} /></View> : <>
        <TextInput accessibilityLabel="ค้นหาวัตถุดิบที่ใช้เอง" placeholder="ค้นหาวัตถุดิบ…" placeholderTextColor={theme.muted} value={query} onChangeText={setQuery} style={ui.input} />
        {!!needle && <View style={ui.actions}>{items.filter(value => value.name.toLowerCase().includes(needle)).slice(0, 12).map(value => <Btn key={value.ingredientId} outline label={value.name} disabled={busy} onPress={() => edit(() => setPicked(value.ingredientId))} />)}</View>}
      </>}
      {item && <>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {!singleUnit(item) && <View style={{ flex: 1, gap: 4 }}><Text style={ui.small}>{item.purchaseUnit}</Text><TextInput accessibilityLabel={`ใช้เองกี่ ${item.purchaseUnit}`} keyboardType="decimal-pad" maxLength={13} placeholder="0" placeholderTextColor={theme.muted} value={full} onChangeText={text => edit(() => setFull(text))} style={ui.input} /></View>}
          <View style={{ flex: 1, gap: 4 }}><Text style={ui.small}>{item.usageUnit}</Text><TextInput accessibilityLabel={`ใช้เองกี่ ${item.usageUnit}`} keyboardType="decimal-pad" maxLength={13} placeholder="0" placeholderTextColor={theme.muted} value={rest} onChangeText={text => edit(() => setRest(text))} style={ui.input} /></View>
        </View>
        {qty === undefined && <Text style={{ color: theme.danger }}>ใส่เฉพาะตัวเลข เช่น 2.5</Text>}
        <Text style={ui.bold}>ใครใช้</Text>
        <People people={sheet.people} value={person} disabled={busy} onChange={setPerson} />
        <TextInput accessibilityLabel="หมายเหตุหยิบใช้เอง" placeholder="หมายเหตุ (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={note} onChangeText={setNote} style={ui.input} />
        <Btn label={name ? `บันทึกใช้เองของ ${name}` : 'เลือกชื่อก่อนบันทึก'} disabled={busy || !name || !qty} onPress={save} />
      </>}
    </View>
    <View style={ui.card}>
      <Text style={ui.section}>ใช้เองวันนี้</Text>
      {sheet.entries.length ? sheet.entries.map(entry => <View key={entry.id} style={ui.rowBetween}><View style={{ flex: 1, minWidth: 0 }}><Text style={ui.text}>{ownUseTitle(entry)}</Text><Text style={ui.small}>{ownUseDetail(entry)}</Text></View>{entry.canCancel && <Btn outline danger label="ยกเลิก" disabled={busy} onPress={() => cancel(entry.id, ownUseTitle(entry))} />}</View>) : <Text style={ui.muted}>วันนี้ยังไม่มีรายการ</Text>}
    </View>
  </View>;
}
const st = StyleSheet.create({
  person: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface, borderWidth: 2, borderColor: theme.strong }, on: { backgroundColor: theme.strong }, personText: { color: theme.strong, fontWeight: '700', fontSize: 15 },
});
