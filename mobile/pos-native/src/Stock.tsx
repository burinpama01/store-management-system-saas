import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { NativeRestock, NativeCountFrequency, NativeCountReason, NativeCountSide, NativePendingCount, NativeStock, NativeStockItem } from '../../../src/modules/native-pos/stock-contracts';
import { Badge } from './Badge';
import { OwnUseStock } from './OwnUse';
import { Btn, ui } from './ParityUi';
import { Restock } from './Restock';
import { restockCount } from './domain/restock';
import { COUNT_REASONS, reasonText } from './domain/own-use';
import { FREQUENCIES, SIDE_LABEL, STOCK_POLL_MS, approvable, canConfirmSame, countTasks, countedQty, diffText, dueCount, hasSides, lowItems, lowText, movedText, movedUp, parseQty, qtyText, singleUnit, taskStatus, type CountTask } from './domain/stock';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void>; onChanged: () => void; ownUse?: boolean };
type Tab = NativeCountFrequency | 'level' | 'own' | 'restock' | 'pending' | 'setup';
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/** สต็อกวัตถุดิบ — นับตามรอบ ดูยอด อนุมัติผลนับ จัดรอบนับ (เซิร์ฟเวอร์ตรวจสิทธิ์ทุกครั้ง กรอกยอดไม่เปลี่ยนคลังจนกว่าจะอนุมัติ) */
export function Stock({ request, busy, perform, onChanged, ownUse = false }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [data, setData] = useState<NativeStock | null>(null); const [restock, setRestock] = useState<NativeRestock | null>(null);
  const [tab, setTab] = useState<Tab>('daily'); const [side, setSide] = useState<NativeCountSide | null>(null); const [query, setQuery] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function load() {
    const generation = ++version.current;
    const result = await request<NativeStock>('stock');
    if (alive.current && generation === version.current) setData(result);
  }
  useEffect(() => {
    alive.current = true;
    void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); });
    const quiet = () => { if (AppState.currentState === 'active') void load().catch(() => undefined); };
    const timer = setInterval(quiet, STOCK_POLL_MS); const sub = AppState.addEventListener('change', quiet);
    return () => { alive.current = false; version.current++; clearInterval(timer); sub.remove(); };
  }, []);
  // คืน true เมื่อเซิร์ฟเวอร์รับแล้ว · โหลดใหม่ทุกครั้งแม้ไม่สำเร็จ เพราะเน็ตอาจหลุดหลังเซิร์ฟเวอร์บันทึกไปแล้ว
  const act = async (work: () => Promise<string>): Promise<boolean> => {
    let done = false;
    await perform(async () => {
      setMessage(null);
      try { const text = await work(); done = true; if (alive.current && text) setMessage({ text, error: false }); } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
      await load().catch(() => undefined); onChanged();
    });
    return done;
  };

  const head = <View style={ui.rowBetween}><Text style={ui.title}>สต็อกวัตถุดิบ</Text><Btn secondary label="รีเฟรช" disabled={busy} onPress={() => void act(async () => '')} /></View>;
  const notice = message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>;
  if (!data) return <View style={{ gap: 14 }}>{head}{notice || <Text style={ui.muted}>กำลังโหลด…</Text>}</View>;
  if (!data.enabled && !data.canManage) return <View style={{ gap: 14 }}>{head}{notice}<Text style={ui.notice}>ร้านนี้ยังไม่เปิดคลังวัตถุดิบ — ติดต่อเจ้าของร้าน</Text></View>;

  const current: Tab = !data.enabled ? 'setup' : tab;
  const low = lowItems(data.items);
  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    ...(data.enabled ? FREQUENCIES.map(({ id, label }) => ({ id, label, count: dueCount(data.items, id) })) : []),
    ...(data.enabled ? [{ id: 'level' as const, label: 'ยอดคงเหลือ', count: 0 }] : []),
    ...(data.enabled && ownUse ? [{ id: 'own' as const, label: 'ใช้เอง', count: 0 }] : []),
    ...(data.enabled && data.canManage ? [{ id: 'restock' as const, label: 'ต้องสั่ง', count: restockCount(restock) }] : []),
    ...(data.enabled && data.canManage ? [{ id: 'pending' as const, label: 'รออนุมัติ', count: data.pending.length }] : []),
    ...(data.canManage ? [{ id: 'setup' as const, label: 'จัดรอบนับ', count: 0 }] : []),
  ];
  const match = (item: { name: string }) => item.name.toLowerCase().includes(query.trim().toLowerCase());
  const frequency = FREQUENCIES.find(value => value.id === current);
  return <View style={{ gap: 14 }}>
    {head}{notice}
    {!data.enabled && <Text style={ui.notice}>ยังไม่เปิดคลังวัตถุดิบของสาขานี้ — จัดรอบนับและขั้นต่ำไว้ก่อนได้ พนักงานจะเริ่มนับได้เมื่อเจ้าของหรือแอดมินเปิดคลังบนเว็บ</Text>}
    {data.enabled && low.length > 0 && <View accessibilityRole="alert" style={st.low}><Text style={st.lowTitle}>ใกล้หมด {low.length} รายการ</Text>{low.slice(0, 5).map(item => <Text key={item.ingredientId} style={st.lowText}>{item.name}: {lowText(item)}</Text>)}{low.length > 5 && <Text style={st.lowText}>ดูที่เหลือในแท็บยอดคงเหลือ</Text>}</View>}
    <View accessibilityRole="tablist" style={ui.actions}>{tabs.map(value => <Pressable key={value.id} accessibilityRole="tab" accessibilityState={{ selected: current === value.id }} onPress={() => { setTab(value.id); setMessage(null); }} style={[st.chip, current === value.id && st.chipOn]}><Text style={[st.chipText, current === value.id && { color: '#fff' }]}>{value.label}</Text><Badge count={value.count} label={value.id === 'pending' ? 'รออนุมัติ' : value.id === 'restock' ? 'ต้องสั่งหรือเลยกำหนด' : 'ยังไม่นับ'} /></Pressable>)}</View>
    {current !== 'pending' && current !== 'own' && current !== 'restock' && <TextInput accessibilityLabel="ค้นหาวัตถุดิบ" placeholder="ค้นหาวัตถุดิบ…" placeholderTextColor={theme.muted} value={query} onChangeText={setQuery} style={ui.input} />}
    {frequency && <>
      {hasSides(data.items) && <View style={ui.actions}>{([null, 'bar', 'kitchen'] as const).map(value => <Pressable key={String(value)} accessibilityRole="radio" accessibilityState={{ checked: side === value }} onPress={() => setSide(value)} style={[st.side, side === value && st.sideOn]}><Text style={{ color: theme.primary, fontWeight: '600' }}>{value ? SIDE_LABEL[value] : 'ทุกฝั่ง'}</Text></Pressable>)}</View>}
      {movedUp(data.items, frequency.id) > 0 && <Text style={ui.small}>{movedUp(data.items, frequency.id)} รายการใกล้หมดหรือหมดเร็ว ขึ้นไปอยู่แท็บรายวันแล้ว</Text>}
      <CountList tasks={countTasks(data.items, frequency.id, side).filter(task => match(task.item))} round={frequency.round} canManage={data.canManage} busy={busy} save={(task, qty, note, requestId, reason) => act(async () => {
        const { status } = await request<{ status: string }>('stock-count', { requestId, ingredientId: task.item.ingredientId, side: task.side, qty, note, ...(reason ? { reason } : {}) });
        return `บันทึก ${task.item.name} แล้ว${status === 'matched' ? ' ตรงกับระบบ' : status === 'pending' ? ' รออนุมัติ' : ' รออีกฝั่งนับ'}`;
      })} />
    </>}
    {current === 'own' && <OwnUseStock request={request} busy={busy} perform={perform} items={data.items} onChanged={async () => { await load(); onChanged(); }} />}
    {current === 'restock' && <Restock request={request} busy={busy} perform={perform} onLoaded={setRestock} />}
    {current === 'level' && <Levels items={data.items.filter(match)} />}
    {current === 'pending' && <Pending list={data.pending} busy={busy} decide={(counts, decision) => void act(async () => {
      const result = await request<{ done: number; failed: Array<{ error: string }> }>('stock-decide', { decision, note: '', counts: counts.map(count => ({ countId: count.countId, expectedQty: count.countedQty })) });
      return `${decision === 'approve' ? 'อนุมัติ' : 'ให้นับใหม่'} ${result.done} รายการแล้ว${result.failed.length ? ` · ไม่สำเร็จ ${result.failed.length} รายการ: ${result.failed[0]!.error}` : ''}`;
    })} />}
    {current === 'setup' && <Setup items={data.items} match={match} busy={busy} save={items => act(async () => { await request('stock-configure', { items }); return `บันทึก ${items.length} รายการแล้ว`; })} />}
  </View>;
}

type Draft = { full: string; rest: string; note: string; reason?: NativeCountReason; requestId: string };
function CountList({ tasks, round, canManage, busy, save }: { tasks: CountTask[]; round: string; canManage: boolean; busy: boolean; save: (task: CountTask, qty: number, note: string, requestId: string, reason?: NativeCountReason) => Promise<boolean> }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}); const [again, setAgain] = useState<string | null>(null);
  if (!tasks.length) return <Text style={ui.muted}>ไม่มีรายการในรอบนี้{canManage ? ' — เพิ่มได้ที่แท็บจัดรอบนับ' : ''}</Text>;
  const left = tasks.filter(task => !task.done).length;
  // รหัสคำขอเปลี่ยนเมื่อแก้ตัวเลขเท่านั้น: กดซ้ำหลังเน็ตหลุดจึงเป็นคำขอเดิม
  const edit = (key: string, patch: Partial<Draft>) => setDrafts(value => ({ ...value, [key]: { ...(value[key] ?? { full: '', rest: '', note: '' }), ...patch, requestId: Crypto.randomUUID() } }));
  const send = async (task: CountTask, qty: number, draft: Draft | undefined) => {
    const requestId = draft?.requestId ?? Crypto.randomUUID();
    const short = task.item.onHand !== null && task.item.sides.length === 1 && qty < task.item.onHand;
    if (await save(task, qty, draft?.note.trim() ?? '', requestId, short ? draft?.reason : undefined)) { setDrafts(value => Object.fromEntries(Object.entries(value).filter(([key]) => key !== task.key))); setAgain(null); }
  };
  return <View style={{ gap: 10 }}>
    <Text style={left ? ui.bold : ui.notice}>{left ? `${round}เหลือ ${left} รายการ` : `${round}นับครบแล้ว`}</Text>
    {tasks.map(task => {
      const { item } = task; const draft = drafts[task.key]; const open = !task.done || again === task.key;
      const qty = countedQty(draft?.full ?? '', draft?.rest ?? '', item); const one = singleUnit(item);
      return <View key={task.key} style={[ui.card, { gap: 8 }, task.done && { backgroundColor: theme.background }]}>
        <View style={ui.rowBetween}><Text style={[ui.bold, { flexShrink: 1 }]}>{item.name}{task.side === 'all' ? '' : ` (${SIDE_LABEL[task.side]})`}</Text>{!open && <Btn secondary label="นับใหม่" disabled={busy} onPress={() => setAgain(task.key)} />}</View>
        {movedText(item) && <Text style={st.moved}>{movedText(item)}</Text>}
        <Text style={[ui.small, item.status === 'rejected' && !task.done && { color: theme.danger }]}>{taskStatus(task)}{item.onHand !== null ? ` · ในระบบ${item.sides.length > 1 ? 'รวมทั้งร้าน' : ''} ${qtyText(item.onHand, item)}` : ''}</Text>
        {open && <>
          <View style={st.fields}>
            {!one && <Field label={item.purchaseUnit} value={draft?.full ?? ''} name={item.name} onChange={full => edit(task.key, { full })} />}
            <Field label={one ? item.usageUnit : `เศษ (${item.usageUnit})`} value={draft?.rest ?? ''} name={item.name} onChange={rest => edit(task.key, { rest })} />
          </View>
          {qty === undefined ? <Text style={{ color: theme.danger }}>ใส่เฉพาะตัวเลข เช่น 2.5</Text> : qty !== null && <>
            {!one && <Text style={ui.small}>รวม {qtyText(qty, item)}</Text>}
            {item.onHand !== null && item.sides.length === 1 && qty < item.onHand && <><Text style={ui.small}>ขาด {qtyText(item.onHand - qty, item)} เพราะอะไร (ไม่บังคับ)</Text><View style={ui.actions}>{COUNT_REASONS.map(reason => <Pressable key={reason.id} accessibilityRole="radio" accessibilityLabel={`${item.name} ${reason.label}`} accessibilityState={{ checked: draft?.reason === reason.id }} onPress={() => edit(task.key, { reason: draft?.reason === reason.id ? undefined : reason.id })} style={[st.side, draft?.reason === reason.id && st.sideOn]}><Text style={{ color: theme.primary, fontWeight: '600' }}>{draft?.reason === reason.id ? '✓ ' : ''}{reason.label}</Text></Pressable>)}</View></>}
            {item.onHand !== null && item.sides.length === 1 && qty !== item.onHand && <TextInput accessibilityLabel={`เหตุผล ${item.name}`} placeholder="เหตุผลที่ยอดต่าง (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={draft?.note ?? ''} onChangeText={note => edit(task.key, { note })} style={ui.input} />}
          </>}
          <View style={ui.actions}>
            <Btn label="บันทึกยอดนับ" disabled={busy || qty === null || qty === undefined} onPress={() => { if (typeof qty === 'number') void send(task, qty, draft); }} />
            {canConfirmSame(item) && <Btn outline label={`ตรง ${qtyText(item.onHand, item)}`} disabled={busy} onPress={() => void send(task, item.onHand!, undefined)} />}
          </View>
        </>}
      </View>;
    })}
  </View>;
}
function Field({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (text: string) => void }) {
  return <View style={{ flex: 1, minWidth: 110, gap: 4 }}><Text style={ui.small}>{label}</Text><TextInput accessibilityLabel={`${name} ${label}`} keyboardType="decimal-pad" maxLength={13} placeholder="0" placeholderTextColor={theme.muted} value={value} onChangeText={onChange} style={ui.input} /></View>;
}

function Levels({ items }: { items: NativeStockItem[] }) {
  const rows = [...lowItems(items), ...items.filter(item => !item.low)];
  if (!rows.length) return <Text style={ui.muted}>ไม่พบวัตถุดิบ</Text>;
  return <View style={ui.card}>{rows.map(item => <View key={item.ingredientId} style={st.row}>
    <View style={{ flex: 1, minWidth: 0 }}><Text style={ui.text}>{item.name}</Text>{item.minQty !== null && <Text style={ui.small}>ขั้นต่ำ {qtyText(item.minQty, item)}</Text>}</View>
    <View style={{ alignItems: 'flex-end' }}><Text style={[ui.bold, !!item.low && { color: theme.danger }]}>{item.level === null ? 'ยังไม่เคยนับ' : qtyText(item.level, item)}</Text>{item.low ? <Text style={[ui.small, { color: theme.danger }]}>{item.low === 'out' ? 'หมด' : 'ใกล้หมด'}</Text> : item.level !== item.onHand && <Text style={ui.small}>รออนุมัติ</Text>}</View>
  </View>)}</View>;
}

function Pending({ list, busy, decide }: { list: NativePendingCount[]; busy: boolean; decide: (counts: NativePendingCount[], decision: 'approve' | 'reject') => void }) {
  if (!list.length) return <Text style={ui.muted}>ไม่มีผลนับรออนุมัติ</Text>;
  const ready = approvable(list);
  const all = () => Alert.alert('อนุมัติทั้งหมด?', `ปรับยอดคลัง ${ready.length} รายการตามที่นับ`, [{ text: 'ยกเลิก', style: 'cancel' }, { text: 'อนุมัติทั้งหมด', onPress: () => decide(ready, 'approve') }]);
  return <View style={{ gap: 10 }}>
    {ready.length > 1 && <Btn label={`อนุมัติทั้งหมด ${ready.length} รายการ`} disabled={busy} onPress={all} />}
    {list.map(count => <View key={count.countId} style={[ui.card, { gap: 6 }]}>
      <View style={ui.rowBetween}><Text style={[ui.bold, { flexShrink: 1 }]}>{count.name}</Text><Text style={ui.bold}>{qtyText(count.countedQty, count)}</Text></View>
      <Text style={ui.small}>{diffText(count)}</Text>
      {count.entries.map(entry => <Text key={entry.side} style={ui.small}>{entry.side === 'all' ? '' : `${SIDE_LABEL[entry.side]} ${qtyText(entry.qty, count)} · `}นับโดย {entry.countedByName}{entry.reason ? ` · ${reasonText(entry.reason)}` : ''}{entry.note ? ` · ${entry.note}` : ''}</Text>)}
      {count.isOwn ? <Text style={ui.small}>เป็นผลนับของคุณ ให้เจ้าของหรือผู้จัดการอีกคนอนุมัติ</Text> : <View style={ui.actions}><Btn label="อนุมัติ" disabled={busy} onPress={() => decide([count], 'approve')} /><Btn outline danger label="ให้นับใหม่" disabled={busy} onPress={() => decide([count], 'reject')} /></View>}
    </View>)}
  </View>;
}

type Change = { frequency?: NativeCountFrequency | null; min?: string; autoDaily?: boolean };
type Saved = { ingredientId: string; frequency?: NativeCountFrequency | null; minQty?: number | null; autoDaily?: boolean };
function Setup({ items, match, busy, save }: { items: NativeStockItem[]; match: (item: NativeStockItem) => boolean; busy: boolean; save: (items: Saved[]) => Promise<boolean> }) {
  const [changes, setChanges] = useState<Record<string, Change>>({}); const [onlyNew, setOnlyNew] = useState(false);
  const unit = (item: NativeStockItem) => (singleUnit(item) ? 1 : item.usagePerPurchase);
  const ids = Object.keys(changes);
  const invalid = ids.some(id => Number.isNaN(parseQty(changes[id]!.min ?? '')));
  const shown = items.filter(item => match(item) && (!onlyNew || item.frequency === null));
  const set = (id: string, patch: Change) => setChanges(value => ({ ...value, [id]: { ...value[id], ...patch } }));
  const submit = async () => {
    const byId = new Map(items.map(item => [item.ingredientId, item]));
    const payload = ids.flatMap((id): Saved[] => {
      const item = byId.get(id); if (!item) return [];
      const { frequency, min, autoDaily } = changes[id]!; const typed = min === undefined ? undefined : parseQty(min);
      return [{ ingredientId: id, ...(frequency === undefined ? {} : { frequency }), ...(typed === undefined ? {} : { minQty: typed === null ? null : Math.round(typed * unit(item) * 10_000) / 10_000 }), ...(autoDaily === undefined ? {} : { autoDaily }) }];
    });
    if (payload.length && await save(payload)) setChanges(value => Object.fromEntries(Object.entries(value).filter(([id]) => !payload.some(item => item.ingredientId === id))));
  };
  return <View style={{ gap: 10 }}>
    <View style={ui.rowBetween}><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: onlyNew }} onPress={() => setOnlyNew(value => !value)} style={[st.side, onlyNew && st.sideOn]}><Text style={{ color: theme.primary, fontWeight: '600' }}>เฉพาะที่ยังไม่จัด ({items.filter(item => item.frequency === null).length})</Text></Pressable><Btn label={ids.length ? `บันทึก ${ids.length} รายการ` : 'บันทึก'} disabled={busy || !ids.length || invalid} onPress={() => void submit()} /></View>
    {shown.map(item => {
      const change = changes[item.ingredientId]; const frequency = change?.frequency === undefined ? item.frequency : change.frequency;
      const auto = change?.autoDaily ?? item.autoDaily;
      const min = change?.min ?? (item.minQty === null ? '' : String(Math.round(item.minQty / unit(item) * 10_000) / 10_000));
      return <View key={item.ingredientId} style={[ui.card, { gap: 8 }]}>
        <Text style={ui.bold}>{item.name}</Text>
        <View style={ui.actions}>{FREQUENCIES.map(value => <Pressable key={value.id} accessibilityRole="radio" accessibilityState={{ checked: frequency === value.id }} accessibilityLabel={`${item.name} ${value.label}`} onPress={() => set(item.ingredientId, { frequency: frequency === value.id ? null : value.id })} style={[st.side, frequency === value.id && st.chipOn]}><Text style={{ color: frequency === value.id ? '#fff' : theme.primary, fontWeight: '600' }}>{value.label}</Text></Pressable>)}</View>
        {(frequency === 'weekly' || frequency === 'monthly') && <Pressable accessibilityRole="switch" accessibilityState={{ checked: auto }} accessibilityLabel={`${item.name} ใกล้หมดหรือหมดเร็ว ขึ้นรายวันเอง`} onPress={() => set(item.ingredientId, { autoDaily: !auto })} style={[st.side, auto && st.sideOn]}><Text style={{ color: theme.primary, fontWeight: '600' }}>ใกล้หมดหรือหมดเร็ว ขึ้นรายวันเอง: {auto ? 'เปิด' : 'ปิด'}</Text></Pressable>}
        {movedText(item) && <Text style={ui.small}>ตอนนี้: {movedText(item)}</Text>}
        <Field label={`เตือนเมื่อเหลือไม่เกิน (${singleUnit(item) ? item.usageUnit : item.purchaseUnit})`} name={item.name} value={min} onChange={text => set(item.ingredientId, { min: text })} />
      </View>;
    })}
    {!shown.length && <Text style={ui.muted}>ไม่มีรายการตรงเงื่อนไข</Text>}
  </View>;
}

/** แถบเตือนของใกล้หมดบนหน้าขาย — ปิดได้ กลับมาขึ้นเมื่อรายการเปลี่ยน */
export function StockLowBar({ text, onOpen }: { text: string | null; onOpen: () => void }) {
  const [hidden, setHidden] = useState<string | null>(null);
  if (!text || hidden === text) return null;
  return <View accessibilityRole="alert" style={st.bar}><Pressable accessibilityRole="button" accessibilityLabel={`${text} เปิดหน้าสต็อก`} onPress={onOpen} style={{ flex: 1, minHeight: 40, justifyContent: 'center' }}><Text numberOfLines={1} style={st.lowText}>{text}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="ปิดแถบเตือนของใกล้หมด" onPress={() => setHidden(text)} style={{ minWidth: 44, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}><Text style={st.lowTitle}>✕</Text></Pressable></View>;
}

const st = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5, borderColor: theme.strong, backgroundColor: theme.surface },
  chipOn: { backgroundColor: theme.strong, borderColor: theme.strong }, chipText: { color: theme.strong, fontWeight: '700', fontSize: 14 },
  side: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface }, sideOn: { backgroundColor: theme.soft, borderColor: theme.primary },
  fields: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.border },
  moved: { color: '#78350f', fontWeight: '600', fontSize: 14, lineHeight: 21 },
  low: { backgroundColor: '#fef3c7', borderRadius: 12, padding: 12, gap: 2 }, lowTitle: { color: '#78350f', fontWeight: '700', fontSize: 15 }, lowText: { color: '#78350f', fontSize: 14, lineHeight: 21 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fef3c7', paddingLeft: 16, marginBottom: 6 },
});
