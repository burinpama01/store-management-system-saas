import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, TextInput, View } from 'react-native';
import type { NativeKitchenOrder, NativeKitchenQueue } from '../../../src/modules/native-pos/parity-contracts';
import { PARITY_POLL_MS, PREP_LABEL, nextPrep } from './domain/parity';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void> };

const age = (iso: string) => { const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return minutes < 1 ? 'เมื่อสักครู่' : `${minutes} นาทีที่แล้ว`; };

/** คิวครัว — ตามกระดานออเดอร์ QR บนเว็บ: ผูกสถานี = เห็นเฉพาะรายการของสถานีตัวเอง */
export function KitchenQueue({ request, busy, perform }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [queue, setQueue] = useState<NativeKitchenQueue>({ orders: [], canChangeWholeOrder: true });
  const [message, setMessage] = useState(''); const [rejecting, setRejecting] = useState<string | null>(null); const [reason, setReason] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; version.current++; }; }, []);
  async function load() {
    const generation = ++version.current;
    const result = await request<NativeKitchenQueue>('kitchen-orders');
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

  const columns: Array<{ title: string; orders: NativeKitchenOrder[] }> = [
    { title: 'รอรับ', orders: queue.orders.filter(o => o.prepStatus === 'new') },
    { title: 'กำลังทำ', orders: queue.orders.filter(o => o.prepStatus === 'preparing') },
    { title: 'พร้อมเสิร์ฟ', orders: queue.orders.filter(o => o.prepStatus === 'ready') },
  ];
  return <View style={{ gap: 14 }}>
    <View style={ui.rowBetween}><View><Text style={ui.title}>คิวครัว</Text><Text style={ui.muted}>ออเดอร์โต๊ะ/QR ที่ยังไม่เสิร์ฟ · อัปเดตทุก 15 วินาที{queue.canChangeWholeOrder ? '' : ' · เห็นเฉพาะสถานีของคุณ'}</Text></View><Btn secondary label="โหลดใหม่" disabled={busy} onPress={() => void act(load)} /></View>
    {message ? <Text accessibilityRole="alert" style={ui.error}>{message}</Text> : null}
    {!queue.orders.length && <Text style={ui.muted}>ไม่มีออเดอร์ค้างในครัว</Text>}
    {columns.map(column => column.orders.length ? <View key={column.title} style={{ gap: 10 }}>
      <Text style={ui.section}>{column.title} ({column.orders.length})</Text>
      {column.orders.map(order => {
        const next = nextPrep(order.prepStatus);
        return <View key={order.id} style={[ui.card, order.prepStatus === 'new' && { borderColor: theme.primary, borderWidth: 2 }]}>
          <View style={ui.rowBetween}>
            <Text style={ui.bold}>{order.tableLabel ? `โต๊ะ ${order.tableLabel} · ` : ''}#{order.number}</Text>
            <Text style={ui.small}>{PREP_LABEL[order.prepStatus]} · {age(order.createdAt)}</Text>
          </View>
          {order.lines.map(line => <Text key={line.id} style={[ui.text, line.voided && { textDecorationLine: 'line-through', color: theme.muted }]}>{line.quantity} × {line.name}{line.detail ? ` · ${line.detail}` : ''}{line.station ? `  [${line.station}]` : ''}</Text>)}
          {order.note ? <Text style={ui.small}>หมายเหตุ: {order.note}</Text> : null}
          {queue.canChangeWholeOrder ? <View style={ui.actions}>
            {next && <Btn label={next.label} disabled={busy} onPress={() => void act(async () => { await request('kitchen-status', { orderId: order.id, prepStatus: next.to }); await load(); })} />}
            {order.prepStatus === 'new' && rejecting !== order.id && <Btn secondary danger label="ปฏิเสธออเดอร์" disabled={busy} onPress={() => { setRejecting(order.id); setReason(''); }} />}
          </View> : <Text style={ui.small}>เปลี่ยนสถานะทั้งออเดอร์ได้เฉพาะผู้ที่ไม่ได้ผูกสถานี</Text>}
          {rejecting === order.id && <View style={{ gap: 8 }}>
            <TextInput accessibilityLabel="เหตุผลที่ปฏิเสธ" value={reason} onChangeText={setReason} placeholder="เช่น วัตถุดิบหมด" maxLength={200} style={ui.input} />
            <View style={ui.actions}>
              <Btn danger label="ยืนยันปฏิเสธ" disabled={busy || !reason.trim()} onPress={() => void act(async () => { await request('kitchen-reject', { orderId: order.id, reason: reason.trim() }); setRejecting(null); await load(); })} />
              <Btn secondary label="ไม่ปฏิเสธ" onPress={() => setRejecting(null)} />
            </View>
          </View>}
        </View>;
      })}
    </View> : null)}
  </View>;
}
