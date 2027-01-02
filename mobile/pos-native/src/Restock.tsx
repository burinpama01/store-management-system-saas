import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { NativeRestock, NativeRestockItem, NativeRestockOrder, NativeRestockUnits } from '../../../src/modules/native-pos/stock-contracts';
import { buyLine, dayText, fieldUnit, fromField, moveDay, orderLine, shortLine, toField } from './domain/restock';
import { qtyText } from './domain/stock';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void>; onLoaded: (data: NativeRestock) => void };
type Editor = { key: string; requestId: string; unit: NativeRestockUnits; qty: string; day: string } & (
  | { mode: 'order'; ingredientId: string; name: string; source: 'supplier' | 'nearby' }
  | { mode: 'receive' | 'move'; orderId: string; name: string });
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/** แท็บ "ต้องสั่ง" (ผู้จัดการขึ้นไป): กดสั่งแล้ว รับแล้ว เลื่อนวัน · ยอดสต็อกเพิ่มตอนอนุมัติบิลซื้อเท่านั้น */
export function Restock({ request, busy, perform, onLoaded }: Props) {
  const alive = useRef(true);
  const [data, setData] = useState<NativeRestock | null>(null); const [editor, setEditor] = useState<Editor | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  async function load() { const next = await request<NativeRestock>('restock'); if (alive.current) { setData(next); onLoaded(next); } }
  useEffect(() => { alive.current = true; void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); }); return () => { alive.current = false; }; }, []);
  const act = (work: () => Promise<string>) => void perform(async () => {
    setMessage(null);
    try { const text = await work(); if (alive.current) { setEditor(null); setMessage({ text, error: false }); } } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
    await load().catch(() => undefined);
  });
  const notice = message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>;
  if (!data) return notice || <Text style={ui.muted}>กำลังโหลด…</Text>;
  const { today } = data;
  const order = (item: Pick<NativeRestockItem, 'ingredientId' | 'name' | 'source' | 'expectedOn'> & NativeRestockUnits, qty: number) => { setMessage(null); setEditor({ mode: 'order', key: `buy:${item.ingredientId}`, requestId: Crypto.randomUUID(), unit: item, qty: toField(qty, item), day: item.expectedOn, ingredientId: item.ingredientId, name: item.name, source: item.source }); };
  const change = (mode: 'receive' | 'move', item: NativeRestockOrder) => { setMessage(null); setEditor({ mode, key: `order:${item.orderId}`, requestId: Crypto.randomUUID(), unit: item, qty: toField(Math.max(item.qty - item.receivedQty, 0), item), day: moveDay(item.expectedOn, 0, today), orderId: item.orderId, name: item.name }); };
  const submit = (value: Editor) => {
    const qty = value.mode === 'move' ? 0 : fromField(value.qty, value.unit);
    if (qty === null) { setMessage({ text: 'ใส่จำนวนให้ถูกต้อง', error: true }); return; }
    act(async () => {
      if (value.mode === 'order') { await request('restock-order', { requestId: value.requestId, ingredientId: value.ingredientId, qty, expectedOn: value.day, source: value.source, note: '' }); return `บันทึกว่าสั่ง ${value.name} แล้ว`; }
      if (value.mode === 'receive') { await request('restock-receive', { requestId: value.requestId, orderId: value.orderId, qty }); return `รับ ${value.name} แล้ว อย่าลืมลงบิลซื้อ ยอดสต็อกเพิ่มเมื่อบิลผ่าน`; }
      await request('restock-change', { orderId: value.orderId, action: 'reschedule', expectedOn: value.day }); return `เลื่อนวันของ ${value.name} แล้ว`;
    });
  };
  const stop = (item: NativeRestockOrder) => Alert.alert(item.receivedQty > 0 ? 'ปิดยอดที่เหลือ?' : 'ยกเลิกรายการที่สั่ง?', item.receivedQty > 0 ? `รับ ${item.name} มาแล้ว ${qtyText(item.receivedQty, item)} ที่เหลือจะไม่รออีก` : `${item.name} จะกลับไปอยู่กลุ่มต้องสั่งถ้ายังไม่พอ`, [
    { text: 'กลับ', style: 'cancel' }, { text: item.receivedQty > 0 ? 'ปิดยอด' : 'ยกเลิกรายการ', style: 'destructive', onPress: () => act(async () => { await request('restock-change', { orderId: item.orderId, action: 'stop', expectedOn: null }); return `หยุดรอ ${item.name} แล้ว`; }) },
  ]);
  const form = (key: string) => editor?.key === key && <View style={st.form}>
    {editor.mode !== 'move' && <View style={{ gap: 4 }}><Text style={ui.small}>{editor.mode === 'receive' ? 'ได้จริง' : 'จำนวน'} ({fieldUnit(editor.unit)})</Text><TextInput accessibilityLabel={`จำนวน ${editor.name}`} keyboardType="decimal-pad" maxLength={13} value={editor.qty} onChangeText={qty => setEditor({ ...editor, qty })} style={ui.input} /></View>}
    {editor.mode !== 'receive' && <View style={{ gap: 6 }}><Text style={ui.text}>ของจะถึง {dayText(editor.day)}</Text><View style={ui.actions}>{([-1, 1, 7] as const).map(days => <Btn key={days} outline label={days < 0 ? 'ก่อนหน้า 1 วัน' : `ถัดไป ${days} วัน`} disabled={busy || moveDay(editor.day, days, today) === editor.day} onPress={() => setEditor({ ...editor, day: moveDay(editor.day, days, today) })} />)}</View></View>}
    <View style={ui.actions}><Btn label="บันทึก" disabled={busy} onPress={() => submit(editor)} /><Btn outline label="ยกเลิก" disabled={busy} onPress={() => setEditor(null)} /></View>
  </View>;
  const group = (title: string, rows: React.ReactNode[]) => rows.length > 0 && <View style={ui.card}><Text accessibilityRole="header" style={ui.section}>{title} ({rows.length})</Text>{rows}</View>;
  const buyRow = (item: NativeRestockItem) => <View key={item.ingredientId} style={st.row}>
    <View style={ui.rowBetween}><View style={{ flex: 1, minWidth: 180 }}><Text style={ui.bold}>{item.name} {qtyText(item.buyQty, item)}</Text><Text style={[ui.small, item.out && { color: theme.danger }]}>{buyLine(item)}</Text></View>{data.canEdit && <Btn label="สั่งแล้ว" disabled={busy} onPress={() => order(item, item.buyQty)} />}</View>
    {form(`buy:${item.ingredientId}`)}
  </View>;
  return <View style={{ gap: 10 }}>
    {notice}
    {!data.buy.length && !data.short.length && !data.orders.length && !data.count.length && <Text style={ui.muted}>ตอนนี้ไม่มีอะไรต้องสั่ง</Text>}
    {group('สั่งร้านส่ง', data.buy.filter(item => item.source === 'supplier').map(buyRow))}
    {group('ซื้อใกล้ร้าน', data.buy.filter(item => item.source === 'nearby').map(buyRow))}
    {group('จะหมดก่อนของมา', data.short.map(item => <View key={item.ingredientId} style={st.row}><View style={ui.rowBetween}><View style={{ flex: 1, minWidth: 180 }}><Text style={ui.bold}>{item.name}</Text><Text style={ui.small}>{shortLine(item)}</Text></View>{data.canEdit && item.backup && <Btn label="ซื้อเสริม" disabled={busy} onPress={() => order({ ...item, source: 'nearby', expectedOn: today }, item.qty)} />}</View>{form(`buy:${item.ingredientId}`)}</View>))}
    {group('สั่งแล้ว รอของเข้า', data.orders.map(item => <View key={item.orderId} style={st.row}>
      <Text style={ui.bold}>{item.name} {qtyText(item.qty, item)}</Text>{item.overdueDays > 0 && <Text style={[ui.small, { color: theme.danger, fontWeight: '700' }]}>เลยกำหนด {item.overdueDays} วัน</Text>}<Text style={ui.small}>{orderLine(item)}</Text>
      {data.canEdit && editor?.key !== `order:${item.orderId}` && <View style={ui.actions}><Btn label="รับแล้ว" disabled={busy} onPress={() => change('receive', item)} /><Btn outline label="เลื่อนวัน" disabled={busy} onPress={() => change('move', item)} /><Btn outline danger label={item.receivedQty > 0 ? 'ปิดยอดที่เหลือ' : 'ยกเลิก'} disabled={busy} onPress={() => stop(item)} /></View>}
      {form(`order:${item.orderId}`)}
    </View>))}
    {data.count.length > 0 && <View style={ui.card}><Text accessibilityRole="header" style={ui.section}>ต้องนับก่อน ({data.count.length})</Text><Text style={ui.small}>ยอดเก่าเกินรอบนับ จึงยังไม่บอกจำนวนที่ต้องซื้อ</Text><Text style={ui.text}>{data.count.join(', ')}</Text></View>}
  </View>;
}

const st = StyleSheet.create({
  row: { gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.border },
  form: { gap: 10, padding: 12, borderRadius: 12, backgroundColor: theme.background },
});
