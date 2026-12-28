import React, { useEffect, useRef, useState } from 'react';
import { AppState, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Btn, money } from './ParityUi';
import { CashReceived } from './CashReceived';
import type { NativeKitchenQueue, NativePromptPayQr, NativeTable, NativeTableBill, NativeTableOpen, NativeTableSettleResult } from '../../../src/modules/native-pos/parity-contracts';
import { PARITY_POLL_MS, PREP_LABEL, parseBaht } from './domain/parity';
import { theme } from './theme';
import { TableQuickPrint } from './printers/TableQuickPrint';
import { copyableTableOrders } from './domain/table-quick-print';
import { NativeFloorPlanView } from './FloorPlanView';
import type { PublishedFloorPlanSnapshot } from '../../../src/modules/floor-plan/types';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = {
  request: Request; busy: boolean; promptpay: boolean; quickPrint?: boolean; floorPlan?:boolean;
  /** มีสิทธิ์จัดการออเดอร์ QR/คิวครัว */
  kitchen: boolean;
  perform: (work: () => Promise<void>) => Promise<void>;
  /** เข้าโหมด "สั่งเข้าโต๊ะ" ที่หน้าขาย */
  onAddItems: (table: { id: string; label: string }) => void;
};

export function Tables({ request, busy, promptpay, kitchen, quickPrint = false, floorPlan = false, perform, onAddItems }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [tables, setTables] = useState<NativeTable[]>([]); const [bills, setBills] = useState<NativeTableBill[]>([]);
  const [selected, setSelected] = useState<string | null>(null); const [opened, setOpened] = useState<NativeTableOpen | null>(null);
  const [method, setMethod] = useState<'cash' | 'qr_promptpay'>('cash'); const [received, setReceived] = useState('');
  const [qr, setQr] = useState<NativePromptPayQr | null>(null); const [confirmVoid, setConfirmVoid] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [layout,setLayout]=useState<PublishedFloorPlanSnapshot|null>(null); const [mapMode,setMapMode]=useState(false); const [stale,setStale]=useState(false);
  /** รับทั้งออเดอร์แทนครัวได้ (มีสิทธิ์ครัวและไม่ได้ผูกสถานี) — ถามเซิร์ฟเวอร์เมื่อมีออเดอร์ค้างครั้งแรก */
  const [canAccept, setCanAccept] = useState(false); const acceptChecked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; version.current++; }; }, []);
  async function load() {
    const generation = ++version.current;
    const [list, open,plan] = await Promise.all([request<{ tables: NativeTable[] }>('tables'), request<{ bills: NativeTableBill[] }>('table-bills'),floorPlan?request<PublishedFloorPlanSnapshot>('floor-plan').catch(()=>null):Promise.resolve(null)]);
    if (!alive.current || generation !== version.current) return;
    setTables(list.tables); setBills(open.bills); if(plan){setLayout(plan);setStale(false);}else if(floorPlan)setStale(true);
    if (!kitchen || acceptChecked.current || !open.bills.some(b => b.waitingKitchen > 0 || (quickPrint && copyableTableOrders(b.orders).length > 0))) return;
    // ถามไม่สำเร็จ = ยังไม่โชว์ปุ่ม รอบโหลดถัดไปถามใหม่ (ไม่ขวางการโหลดบิลโต๊ะ)
    const queue = await request<NativeKitchenQueue>('kitchen-orders').catch(() => null);
    if (!queue || !alive.current || generation !== version.current) return;
    acceptChecked.current = true; setCanAccept(queue.canChangeWholeOrder);
  }
  const act = (work: () => Promise<void>) => perform(async () => { setMessage(''); try { await work(); } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ'); } });
  useEffect(() => { void act(load); }, []);
  // ยอดโต๊ะเปลี่ยนได้จากลูกค้าสั่งทาง QR — โหลดใหม่เป็นระยะขณะเปิดหน้านี้และแอปอยู่หน้าจอ
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (!timer) timer = setInterval(() => { void load().catch(() => { if(alive.current)setStale(true); }); }, PARITY_POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', state => state === 'active' ? start() : stop());
    return () => { stop(); sub.remove(); };
  }, []);

  const table = tables.find(t => t.id === selected) ?? null;
  const bill = bills.find(b => b.tableId === selected) ?? null;
  const total = bill?.grandTotalSatang ?? 0;
  const receivedSatang = parseBaht(received);
  function choose(id: string) { if (busy) return; setSelected(id); setOpened(null); setQr(null); setMethod('cash'); setReceived(''); setConfirmVoid(null); setMessage(''); }

  return <View style={{ gap: 16 }}>
    <View style={s.rowBetween}><View><Text style={s.title}>โต๊ะ</Text><Text style={s.muted}>เปิดโต๊ะ สั่งอาหารเข้าโต๊ะ และเก็บเงินทั้งโต๊ะ · ยอดอัปเดตทุก 15 วินาที</Text></View><Btn secondary label="โหลดใหม่" disabled={busy} onPress={() => void act(load)} /></View>
    {message ? <Text accessibilityRole="alert" style={s.error}>{message}</Text> : null}
    {layout?.plan.zones.length ? <View style={s.actions}><Btn label="รายชื่อ" secondary={mapMode} disabled={busy} onPress={()=>setMapMode(false)}/><Btn label="ผังร้าน" secondary={!mapMode} disabled={busy} onPress={()=>setMapMode(true)}/></View>:null}
    {mapMode&&layout?.plan.zones.length ? <NativeFloorPlanView plan={layout.plan} tables={tables} bills={bills} selected={selected} disabled={busy} onSelect={choose} stale={stale}/>:<View style={s.grid}>{tables.map(t => {
      const tBill = bills.find(b => b.tableId === t.id);
      const due = tBill?.grandTotalSatang ?? 0;
      return <Pressable key={t.id} accessibilityRole="button" accessibilityState={{ selected: selected === t.id }} accessibilityLabel={`โต๊ะ ${t.label} ${due ? `ค้าง ${money(due)}` : t.occupied ? 'มีลูกค้า' : 'ว่าง'}`} disabled={busy} onPress={() => choose(t.id)} style={[s.table, (t.occupied || due > 0) && s.tableBusy, selected === t.id && s.tableSelected]}>
        <Text style={[s.tableLabel, (t.occupied || due > 0) && { color: '#fff' }]}>{t.label}</Text>
        <Text style={[s.small, (t.occupied || due > 0) && { color: '#fff' }]}>{due ? money(due) : t.occupied ? 'มีลูกค้า' : 'ว่าง'}</Text>
      </Pressable>;
    })}{!tables.length && <Text style={s.muted}>ยังไม่มีโต๊ะ · เพิ่มโต๊ะได้ที่หน้าเว็บ ตั้งค่า › โต๊ะและ QR</Text>}</View>}

    {table && <View style={s.card}>
      <View style={s.rowBetween}><Text style={s.title}>โต๊ะ {table.label}</Text><Text style={s.muted}>{table.occupied ? table.noExpiry ? 'เปิดอยู่ · ไม่จับเวลา' : table.expiresAt ? `เปิดถึง ${new Date(table.expiresAt).toLocaleTimeString('th-TH', { timeStyle: 'short' })}` : 'เปิดอยู่' : 'ว่าง'}</Text></View>
      <View style={s.actions}>
        {!table.occupied && !bill && <Btn label="เปิดโต๊ะ" disabled={busy} onPress={() => void act(async () => { const result = await request<{ table: NativeTableOpen }>('table-open', { tableId: table.id }); setOpened(result.table); await load(); })} />}
        <Btn label="สั่งอาหารเข้าโต๊ะ" secondary={!table.occupied} disabled={busy} onPress={() => onAddItems({ id: table.id, label: table.label })} />
        {table.occupied && !bill && <Btn secondary label="ปิดโต๊ะ (ไม่มีบิลค้าง)" disabled={busy} onPress={() => void act(async () => { await request('table-close', { tableId: table.id }); setMessage(`ปิดโต๊ะ ${table.label} แล้ว`); await load(); })} />}
      </View>
      {opened?.tableId === table.id && <View style={s.qrBox}>
        {opened.qrImageUri ? <Image accessibilityLabel={`QR สั่งอาหารโต๊ะ ${opened.label}`} source={{ uri: opened.qrImageUri }} style={{ width: 220, height: 220 }} /> : null}
        <Text style={s.muted}>ให้ลูกค้าสแกน QR นี้เพื่อสั่งอาหารเข้าโต๊ะ {opened.label}</Text>
      </View>}

      {quickPrint && <TableQuickPrint key={table.id} request={request} perform={perform} busy={busy} table={table} bill={bill} kitchenCopy={kitchen && canAccept} />}
      {bill ? <>
        <Text style={s.section}>บิลโต๊ะ</Text>
        {bill.orders.map(order => <View key={order.id} style={s.order}>
          <View style={s.rowBetween}><Text style={s.bold}>#{order.number}</Text><Text style={[s.small, order.prepStatus === 'new' && { color: theme.warning, fontWeight: '600' }]}>{PREP_LABEL[order.prepStatus as keyof typeof PREP_LABEL] ?? order.prepStatus}</Text></View>
          {order.lines.map(line => <View key={line.id} style={s.rowBetween}>
            <Text style={[s.line, line.voided && s.voided]}>{line.quantity} × {line.name}{line.detail ? ` · ${line.detail}` : ''}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[s.line, line.voided && s.voided]}>{money(line.totalSatang)}</Text>
              {!line.voided && (confirmVoid === line.id
                ? <Btn secondary label="ยืนยันยกเลิก" disabled={busy} onPress={() => void act(async () => { await request('table-void-item', { orderId: order.id, itemId: line.id, reason: 'ยกเลิกจากแอป POS' }); setConfirmVoid(null); await load(); })} />
                : <Pressable accessibilityRole="button" accessibilityLabel={`ยกเลิก ${line.name}`} onPress={() => setConfirmVoid(line.id)} style={s.void}><Text style={{ color: theme.danger }}>ยกเลิก</Text></Pressable>)}
            </View>
          </View>)}
        </View>)}
        {bill.ticketCount > 0 && <Text style={s.muted}>รวมตั๋ว POS ของโต๊ะ {bill.ticketCount} ใบ {money(bill.ticketSatang)} (สร้างจากหน้าเว็บ)</Text>}
        <View style={s.rowBetween}><Text style={s.section}>ยอดทั้งโต๊ะ</Text><Text style={s.total}>{money(total)}</Text></View>
        {bill.waitingKitchen > 0 ? <>
          <Text style={s.error}>ยังมี {bill.waitingKitchen} ออเดอร์ที่ครัวยังไม่รับ — {canAccept ? 'ตรวจกับครัวแล้วกดรับที่นี่ได้เลย จึงจะเก็บเงินได้' : 'ให้ครัวรับหรือปฏิเสธก่อนเก็บเงิน'}</Text>
          {canAccept && <View style={s.actions}>{bill.orders.filter(order => order.prepStatus === 'new').map(order => <Btn key={order.id} label={`รับออเดอร์ #${order.number}`} disabled={busy} onPress={() => void act(async () => {
            // เครื่องอื่นอาจรับไปแล้ว: โหลดบิลใหม่เสมอ แม้คำขอนี้ไม่สำเร็จ
            try { await request('kitchen-status', { orderId: order.id, prepStatus: 'preparing' }); } catch (error) { await load().catch(() => undefined); throw error; }
            await load();
          })} />)}</View>}
        </> : total > 0 && <>
          <View style={s.actions}>
            <Btn label="เงินสด" secondary={method !== 'cash'} disabled={busy} onPress={() => { setMethod('cash'); setQr(null); }} />
            {promptpay && <Btn label="QR พร้อมเพย์" secondary={method !== 'qr_promptpay'} disabled={busy} onPress={() => { setMethod('qr_promptpay'); void act(async () => { const result = await request<{ qr: NativePromptPayQr }>('promptpay-qr', { totalSatang: total }); setQr(result.qr); }); }} />}
          </View>
          {method === 'cash' ? <CashReceived label="เงินรับโต๊ะ" value={received} totalSatang={total} disabled={busy} onChange={setReceived} /> : qr && qr.totalSatang === total ? <View style={s.qrBox}><Image accessibilityLabel="QR พร้อมเพย์" source={{ uri: qr.imageUri }} style={{ width: 240, height: 240 }} /><Text style={s.muted}>ตรวจยอด {money(total)} เข้าบัญชีร้านก่อนกดยืนยัน</Text></View> : <Text style={s.muted}>กำลังสร้าง QR…</Text>}
          <Btn label={method === 'cash' ? 'รับเงินสดและปิดโต๊ะ' : 'ได้รับเงินแล้ว ปิดโต๊ะ'} disabled={busy || (method === 'cash' ? receivedSatang === null || receivedSatang < total : !qr || qr.totalSatang !== total)} onPress={() => void act(async () => {
            const result = await request<NativeTableSettleResult>('table-settle', { tableId: table.id, method, expectedTotalSatang: total, ...(method === 'cash' ? { receivedSatang: receivedSatang ?? 0 } : {}) });
            setMessage(`เก็บเงินโต๊ะ ${table.label} แล้ว ${money(result.totalSatang)}${method === 'cash' ? ` · ทอน ${money(Math.max(0, (receivedSatang ?? 0) - result.totalSatang))}` : ''}${result.closed ? ' · ปิดโต๊ะแล้ว' : ''}`);
            setReceived(''); setQr(null); await load();
          })} />
          <Text style={s.small}>เงินสดต้องเปิดรอบเงินสดก่อน · ระบบตรวจยอดโต๊ะซ้ำก่อนเก็บเงิน ถ้าลูกค้าสั่งเพิ่มระหว่างนี้ต้องโหลดใหม่</Text>
        </>}
      </> : table.occupied ? <Text style={s.muted}>ยังไม่มีรายการในโต๊ะนี้</Text> : null}
    </View>}
  </View>;
}

const s = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  title: { color: theme.text, fontSize: 20, fontWeight: '700' }, section: { color: theme.text, fontSize: 17, fontWeight: '600', marginTop: 6 },
  muted: { color: theme.muted, fontSize: 14, lineHeight: 22 }, small: { color: theme.muted, fontSize: 12, lineHeight: 18 }, bold: { color: theme.text, fontWeight: '700', fontSize: 15 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  table: { minWidth: 92, minHeight: 76, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: theme.border, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 4 },
  tableBusy: { backgroundColor: theme.primary, borderColor: theme.primary }, tableSelected: { borderWidth: 3, borderColor: theme.text },
  tableLabel: { color: theme.text, fontSize: 18, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 18, gap: 12 },
  actions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  button: { backgroundColor: theme.strong, paddingHorizontal: 18, paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  secondary: { backgroundColor: theme.soft }, buttonText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  qrBox: { alignItems: 'center', gap: 8, padding: 12, backgroundColor: theme.background, borderRadius: 14 },
  order: { borderTopWidth: 1, borderColor: theme.border, paddingTop: 10, gap: 6 },
  line: { color: theme.text, fontSize: 14, flexShrink: 1 }, voided: { textDecorationLine: 'line-through', color: theme.muted },
  void: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  total: { color: theme.primary, fontSize: 26, fontWeight: '700' },
  error: { color: theme.danger, backgroundColor: theme.soft, padding: 12, borderRadius: 10, lineHeight: 22 },
});
