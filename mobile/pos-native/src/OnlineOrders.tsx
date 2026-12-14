import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Text, TextInput, View } from 'react-native';
import type { NativeOnlineOrder, NativeOnlineQueue, NativeOnlineStatus, NativeRider } from '../../../src/modules/native-pos/parity-contracts';
import { ONLINE_ACTION_LABEL, PARITY_POLL_MS, onlineActionNeeds } from './domain/parity';
import { Btn, money, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = {
  request: Request; busy: boolean;
  perform: (work: () => Promise<void>) => Promise<void>;
  /** รับออเดอร์แล้ว = เกิดบิลในระบบ → พิมพ์ตั๋วครัวของบิลนั้น */
  onAccepted: (orderId: string) => void;
};
type Pending = { order: NativeOnlineOrder; to: NativeOnlineStatus; need: 'rider' | 'cod' | 'reason' };

/** ออเดอร์ออนไลน์จากหน้าเว็บร้าน/หน้าสมาชิก — ใช้กติกาเดียวกับหน้า เว็บไซต์ › ออเดอร์ */
export function OnlineOrders({ request, busy, perform, onAccepted }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [queue, setQueue] = useState<NativeOnlineQueue>({ orders: [], cashHeld: [] });
  const [riders, setRiders] = useState<NativeRider[]>([]); const [pending, setPending] = useState<Pending | null>(null);
  const [rider, setRider] = useState<string | null>(null); const [reason, setReason] = useState(''); const [codMethod, setCodMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [message, setMessage] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; version.current++; }; }, []);
  async function load() {
    const generation = ++version.current;
    const result = await request<NativeOnlineQueue>('online-orders');
    if (alive.current && generation === version.current) setQueue(result);
  }
  const act = (work: () => Promise<void>) => perform(async () => { setMessage(''); try { await work(); } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ'); } });
  useEffect(() => { void act(load); }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (!timer) timer = setInterval(() => { void load().catch(() => undefined); }, PARITY_POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', state => state === 'active' ? start() : stop());
    return () => { stop(); sub.remove(); };
  }, []);

  function press(order: NativeOnlineOrder, to: NativeOnlineStatus) {
    if (to === 'accepted') {
      void act(async () => {
        const result = await request<{ orderId: string | null; orderNumber: string | null }>('online-accept', { id: order.id });
        setMessage(`รับออเดอร์ ${order.code} แล้ว${result.orderNumber ? ` · บิล #${result.orderNumber}` : ''}`);
        if (result.orderId) onAccepted(result.orderId);
        await load();
      });
      return;
    }
    const need = onlineActionNeeds(order, to);
    if (!need) { void act(async () => { await request('online-status', { id: order.id, to }); await load(); }); return; }
    setPending({ order, to, need }); setReason(''); setRider(null); setCodMethod('cash');
    if (need === 'rider') void act(async () => { const result = await request<{ riders: NativeRider[] }>('online-riders'); setRiders(result.riders); });
  }
  function confirm() {
    if (!pending) return;
    const { order, to, need } = pending;
    void act(async () => {
      await request('online-status', { id: order.id, to, ...(need === 'reason' ? { reason: reason.trim() } : {}), ...(need === 'rider' && rider ? { riderUserId: rider } : {}), ...(need === 'cod' ? { codMethod } : {}) });
      setPending(null); await load();
    });
  }
  const held = queue.cashHeld;
  const heldByRider = Object.values(held.reduce<Record<string, { anchorId: string; name: string; total: number; count: number }>>((map, item) => {
    const key = item.riderUserId ?? `order:${item.id}`;
    const entry = map[key] ?? { anchorId: item.id, name: item.riderName ?? 'ไม่ระบุคนส่ง', total: 0, count: 0 };
    entry.total += item.amountSatang; entry.count++; map[key] = entry; return map;
  }, {}));

  return <View style={{ gap: 14 }}>
    <View style={ui.rowBetween}><View><Text style={ui.title}>ออเดอร์ออนไลน์</Text><Text style={ui.muted}>สั่งจากหน้าเว็บร้าน/หน้าสมาชิก · อัปเดตทุก 15 วินาที</Text></View><Btn secondary label="โหลดใหม่" disabled={busy} onPress={() => void act(load)} /></View>
    {message ? <Text accessibilityRole="alert" style={message.startsWith('รับออเดอร์') ? ui.notice : ui.error}>{message}</Text> : null}
    {heldByRider.length > 0 && <View style={[ui.card, { borderColor: theme.warning }]}>
      <Text style={ui.section}>เงินปลายทางที่ยังอยู่กับคนส่ง</Text>
      {heldByRider.map(entry => <View key={entry.anchorId} style={ui.rowBetween}>
        <Text style={ui.text}>{entry.name} · {entry.count} ออเดอร์ · {money(entry.total)}</Text>
        <Btn label="รับเงินคืนทั้งหมด" disabled={busy} onPress={() => void act(async () => { const result = await request<{ settledCount: number; settledSatang: number; failed: number }>('cod-settle-rider', { anchorId: entry.anchorId }); setMessage(`รับเงินคืนแล้ว ${result.settledCount} ออเดอร์ ${money(result.settledSatang)}${result.failed ? ` · ไม่สำเร็จ ${result.failed}` : ''}`); await load(); })} />
      </View>)}
      <Text style={ui.small}>ปิดรอบเงินสดได้เมื่อรับเงินปลายทางคืนครบ (กติกาเดียวกับหน้าเว็บ)</Text>
    </View>}
    {!queue.orders.length && <Text style={ui.muted}>ยังไม่มีออเดอร์ออนไลน์ที่ต้องจัดการ</Text>}
    {queue.orders.map(order => <View key={order.id} style={[ui.card, ['paid', 'cod_pending'].includes(order.status) && { borderColor: theme.primary, borderWidth: 2 }]}>
      <View style={ui.rowBetween}>
        <Text style={ui.bold}>{order.code} · {order.fulfillment === 'delivery' ? 'ส่งถึงบ้าน' : 'รับที่ร้าน'}</Text>
        <Text style={ui.chip}>{order.statusLabel}</Text>
      </View>
      <Text style={ui.text}>{order.customerName} · {order.customerPhone}{order.paymentMethod === 'cod' ? ' · เก็บเงินปลายทาง' : ' · จ่ายออนไลน์แล้ว'}</Text>
      {order.address ? <Text style={ui.small}>{order.address}{order.addressNote ? ` (${order.addressNote})` : ''}</Text> : null}
      {order.mapUrl ? <Pressable accessibilityRole="link" accessibilityLabel={`เปิดแผนที่ ${order.code}`} onPress={() => void Linking.openURL(order.mapUrl!)}><Text style={{ color: theme.primary, fontWeight: '600', paddingVertical: 6 }}>เปิดแผนที่</Text></Pressable> : null}
      {order.pickupAt ? <Text style={ui.small}>นัดรับ {new Date(order.pickupAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}</Text> : null}
      {order.items.map((item, index) => <Text key={index} style={ui.text}>{item.quantity} × {item.name}{item.detail ? ` · ${item.detail}` : ''}  {money(item.totalSatang)}</Text>)}
      {order.note ? <Text style={ui.small}>หมายเหตุ: {order.note}</Text> : null}
      <View style={ui.rowBetween}><Text style={ui.section}>รวม {money(order.totalSatang)}</Text>{order.riderName ? <Text style={ui.small}>คนส่ง: {order.riderName}</Text> : null}</View>
      {order.codCashPendingSatang ? <View style={ui.rowBetween}><Text style={{ color: theme.warning, fontWeight: '600' }}>เงินสดค้างกับคนส่ง {money(order.codCashPendingSatang)}</Text><Btn secondary label="รับเงินแล้ว" disabled={busy} onPress={() => void act(async () => { await request('cod-settle', { id: order.id }); await load(); })} /></View> : null}
      <View style={ui.actions}>{order.next.map(to => <Btn key={to} label={ONLINE_ACTION_LABEL[to] ?? to} secondary={to === 'refund_pending' || to === 'delivery_failed'} danger={to === 'refund_pending' || to === 'delivery_failed'} disabled={busy} onPress={() => press(order, to)} />)}</View>
      {pending?.order.id === order.id && <View style={{ gap: 10, borderTopWidth: 1, borderColor: theme.border, paddingTop: 10 }}>
        {pending.need === 'rider' && <>
          <Text style={ui.text}>เลือกคนส่ง (ไม่บังคับ)</Text>
          <View style={ui.actions}>{riders.map(r => <Btn key={r.userId} secondary={rider !== r.userId} label={`${r.name}${r.onShift ? '' : ' (ไม่ได้ลงเวลา)'}`} onPress={() => setRider(rider === r.userId ? null : r.userId)} />)}</View>
        </>}
        {pending.need === 'cod' && <>
          <Text style={ui.text}>ลูกค้าจ่าย {money(order.totalSatang)} ด้วย</Text>
          <View style={ui.actions}><Btn secondary={codMethod !== 'cash'} label="เงินสด (คนส่งถือไว้)" onPress={() => setCodMethod('cash')} /><Btn secondary={codMethod !== 'bank_transfer'} label="โอนเข้าบัญชีร้าน" onPress={() => setCodMethod('bank_transfer')} /></View>
        </>}
        {pending.need === 'reason' && <TextInput accessibilityLabel="เหตุผล" value={reason} onChangeText={setReason} placeholder="เหตุผล (แจ้งลูกค้า)" maxLength={200} style={ui.input} />}
        <View style={ui.actions}>
          <Btn label={`ยืนยัน: ${ONLINE_ACTION_LABEL[pending.to] ?? pending.to}`} disabled={busy || (pending.need === 'reason' && !reason.trim())} onPress={confirm} />
          <Btn secondary label="ยกเลิก" onPress={() => setPending(null)} />
        </View>
      </View>}
    </View>)}
  </View>;
}
