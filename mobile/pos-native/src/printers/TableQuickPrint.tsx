import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { AppState, Image, Platform, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NativeTable, NativeTableBill, NativeQuickPrintLine, NativeTableQuickPrintInput, NativeTableQuickPrintSnapshot } from '../../../../src/modules/native-pos/parity-contracts';
import { Btn, ui } from '../ParityUi';
import { btPrinterVia, btPrinterLabel, loadBtPrinter, type SavedBtPrinter } from '../domain/bt-printer';
import { lanPrinterLabel, loadLanPrinter, type SavedLanPrinter } from '../domain/lan-printer';
import { copyableTableOrders, quickPrintTitle, quickPrintMessage, type QuickPrintSelection } from '../domain/table-quick-print';
import { theme } from '../theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Target = { kind: 'lan'; printer: SavedLanPrinter } | { kind: 'bt'; printer: SavedBtPrinter } | { kind: 'system' };
type Job = { id: number; input: NativeTableQuickPrintInput; snapshot: NativeTableQuickPrintSnapshot; target: Target };
const targetLabel = (target: Target) => target.kind === 'lan' ? `WiFi · ${lanPrinterLabel(target.printer)}`
  : target.kind === 'bt' ? `${btPrinterVia(target.printer)} · ${btPrinterLabel(target.printer)}`
  : 'ระบบพิมพ์ของอุปกรณ์ (เลือกเครื่องในหน้าต่าง)';

/** Render lines from the same server receipt builder as web, not a synthetic paid receipt. */
const QuickPaper = forwardRef<View, { lines: NativeQuickPrintLine[]; dots: number; onLayoutReady: () => void; onQr: (index: number, ok: boolean) => void }>(
  function QuickPaper({ lines, dots, onLayoutReady, onQr }, ref) {
    const [failedLogo, setFailedLogo] = useState(false);
    const size = dots >= 576 ? 20 : 17;
    return <View ref={ref} collapsable={false} onLayout={onLayoutReady} style={{ width: dots, backgroundColor: '#fff', padding: 12 }}>
      {lines.map((line, index) => {
        if (line.qrImageUri) {
          const width = Math.min(dots - 40, line.qrDots ?? 200);
          return <View key={index} style={{ alignItems: 'center', paddingVertical: 8 }}>
            <Image accessibilityLabel="QR บนเอกสารโต๊ะ" source={{ uri: line.qrImageUri }} resizeMode="contain" fadeDuration={0} style={{ width, height: width }}
              onLoad={() => onQr(index, true)} onError={() => onQr(index, false)} />
          </View>;
        }
        if (line.logoUrl && !failedLogo) return <Image key={index} source={{ uri: line.logoUrl }} accessibilityLabel="โลโก้ร้าน"
          resizeMode="contain" style={{ width: Math.round(dots * 0.45), height: 70, alignSelf: 'center' }} onError={() => setFailedLogo(true)} />;
        const fontSize = line.emphasis === 'item' ? Math.round(size * 1.2) : size;
        const common = { color: '#000', fontSize, lineHeight: fontSize * 1.5, paddingVertical: Math.round(fontSize * 0.25), fontWeight: line.bold ? '700' as const : '400' as const };
        if (line.right) return <View key={index} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 7 }}>
          <Text allowFontScaling={false} style={[common, { flexShrink: 1 }]}>{line.text}</Text>
          <Text allowFontScaling={false} style={common}>{line.right}</Text>
        </View>;
        return <Text key={index} allowFontScaling={false} style={[common, { textAlign: line.align === 'center' ? 'center' : 'left' }]}>{line.text || ' '}</Text>;
      })}
    </View>;
  });

export function TableQuickPrint({ request, perform, busy, table, bill, kitchenCopy }: {
  request: Request; perform: (work: () => Promise<void>) => Promise<void>; busy: boolean;
  table: NativeTable; bill: NativeTableBill | null; kitchenCopy: boolean;
}) {
  const [selection, setSelection] = useState<QuickPrintSelection | null>(null);
  const [printers, setPrinters] = useState<{ lan: SavedLanPrinter | null; bt: SavedBtPrinter | null } | null>(null);
  const [job, setJob] = useState<Job | null>(null); const jobRef = useRef<Job | null>(null);
  const [layout, setLayout] = useState(false); const [qrReady, setQrReady] = useState<Record<number, boolean>>({});
  const [message, setMessage] = useState(''); const [blocked, setBlocked] = useState(false);
  const [working, setWorking] = useState(false); const lock = useRef(false); const alive = useRef(true); const sequence = useRef(0);
  const paper = useRef<View>(null);
  useEffect(() => {
    alive.current = true;
    void Promise.all([loadLanPrinter(AsyncStorage), loadBtPrinter(AsyncStorage)]).then(([lan, bt]) => { if (alive.current) setPrinters({ lan, bt }); });
    return () => { alive.current = false; jobRef.current = null; };
  }, []);
  function resetJob() { jobRef.current = null; setJob(null); setLayout(false); setQrReady({}); }
  function choose(next: QuickPrintSelection) { if (busy || lock.current || blocked) return; resetJob(); setSelection(next); setMessage(''); }
  async function guarded(work: () => Promise<void>) {
    if (busy || blocked || lock.current) return;
    lock.current = true; setWorking(true);
    try { await perform(work); }
    finally { lock.current = false; if (alive.current) setWorking(false); }
  }
  async function prepare(target: Target) {
    if (!selection) return;
    await guarded(async () => {
      resetJob(); setMessage('');
      try {
        const input: NativeTableQuickPrintInput = { tableId: table.id, ...selection, dots: target.kind === 'system' ? 576 : target.printer.dots };
        const snapshot = await request<NativeTableQuickPrintSnapshot>('table-quick-print', input);
        if (!alive.current) return;
        if (snapshot.tableId !== input.tableId || snapshot.kind !== input.kind || snapshot.orderId !== input.orderId ||
            snapshot.dots !== input.dots || !/^[0-9a-f]{64}$/.test(snapshot.fingerprint) || !snapshot.lines.length ||
            (input.kind === 'table-qr' && !snapshot.lines.some(line => !!line.qrImageUri))) throw new Error('เอกสารตอบกลับไม่ตรงกับโต๊ะหรือรายการที่เลือก');
        const next = { id: ++sequence.current, input, snapshot, target };
        jobRef.current = next; setJob(next);
      } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message : 'เตรียมเอกสารโต๊ะไม่สำเร็จ'); }
    });
  }
  const qrIndices = job?.snapshot.lines.flatMap((line, i) => line.qrImageUri ? [i] : []) ?? [];
  const ready = layout && qrIndices.every(i => qrReady[i] === true);
  const qrFailed = qrIndices.some(i => qrReady[i] === false);
  useEffect(() => {
    if (!job || ready || qrFailed) return;
    const t = setTimeout(() => { if (alive.current && jobRef.current === job) {
      setMessage('เตรียมภาพเอกสารหรือ QR ไม่ครบ · ยังไม่ได้ส่งงานพิมพ์ กรุณาเลือกเครื่องเพื่อโหลดใหม่'); resetJob();
    } }, 8000);
    return () => clearTimeout(t);
  }, [job, ready, qrFailed]);
  async function print() {
    const current = job;
    if (!current || !ready || qrFailed || jobRef.current !== current) return;
    await guarded(async () => {
      let validated = false;
      const beforeSend = async () => {
        if (!alive.current || jobRef.current !== current || AppState.currentState !== 'active') throw new Error('หน้าจอเปลี่ยนแล้ว · ยังไม่ได้ส่งงานพิมพ์');
        const check = await request<{ valid: boolean }>('table-quick-print', { ...current.input, expectedFingerprint: current.snapshot.fingerprint });
        if (!check.valid || !alive.current || jobRef.current !== current || AppState.currentState !== 'active') throw new Error('ข้อมูลโต๊ะเปลี่ยน · ยังไม่ได้ส่งงานพิมพ์');
        validated = true;
      };
      try {
        // ตรวจ snapshot อีกครั้งหลัง capture และก่อนส่ง bytes/เปิด dialog — ไม่มี retry หรือ failover อัตโนมัติ
        const result = current.target.kind === 'lan'
          ? await (await import('./lan-print')).printViewToLan(paper, current.target.printer, beforeSend)
          : current.target.kind === 'bt'
            ? await (await import('./bt-print')).printViewToBluetooth(paper, current.target.printer, beforeSend)
            : await (await import('./table-quick-system-print')).printQuickViewToSystem(paper, current.input.dots, beforeSend);
        if (alive.current) { setMessage(quickPrintMessage(result.state, result.error)); setBlocked(result.state !== 'confirmed'); }
      } catch (error) {
        if (alive.current) {
          const cause = error instanceof Error ? error.message : 'เตรียมหรือส่งงานพิมพ์ไม่สำเร็จ';
          setMessage(validated ? quickPrintMessage('unknown', cause) : cause);
          if (validated) setBlocked(true);
        }
      } finally { if (alive.current) { resetJob(); setSelection(null); } }
    });
  }
  const off = busy || working || blocked;
  const copies = kitchenCopy ? copyableTableOrders(bill?.orders ?? []) : [];
  return <View style={{ gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.border }}>
    <Text style={ui.section}>พิมพ์ด่วน · โต๊ะ {table.label}</Text>
    <Text style={ui.small}>เลือกเอกสารและเครื่องก่อนพิมพ์ · ไม่เปลี่ยนยอดออเดอร์หรือสถานะชำระเงิน</Text>
    <View style={ui.actions}>
      {table.occupied && <Btn secondary={selection?.kind !== 'table-qr'} label="พิมพ์ QR เปิดโต๊ะ" disabled={off} onPress={() => choose({ kind: 'table-qr' })} />}
      {bill && <Btn secondary={selection?.kind !== 'prebill'} label="ใบแจ้งยอดก่อนชำระ" disabled={off} onPress={() => choose({ kind: 'prebill' })} />}
    </View>
    {copies.length > 0 && <><Text style={ui.small}>สำเนาทั้งออเดอร์ (ทุกสถานี) — ไม่ใช่คำสั่งครัวใหม่</Text><View style={ui.actions}>
      {copies.map(order => <Btn key={order.id} secondary={selection?.kind !== 'kitchen-copy' || selection.orderId !== order.id} label={`สำเนาครัว #${order.number}`} disabled={off} onPress={() => choose({ kind: 'kitchen-copy', orderId: order.id })} />)}
    </View></>}
    <Text style={ui.small}>ใบเสร็จรับเงิน พิมพ์ได้จากบิลที่ชำระแล้วในหน้า “บิลวันนี้” เท่านั้น</Text>
    {selection && <View style={{ gap: 10 }}>
      <Text style={ui.bold}>{quickPrintTitle(selection)} · เลือกเครื่องพิมพ์</Text>
      {!printers ? <Text style={ui.muted}>กำลังโหลดเครื่องพิมพ์ที่บันทึกไว้…</Text> : <View style={ui.actions}>
        {printers.lan && <Btn secondary label={targetLabel({ kind: 'lan', printer: printers.lan })} disabled={off} onPress={() => void prepare({ kind: 'lan', printer: printers.lan! })} />}
        {printers.bt && <Btn secondary label={targetLabel({ kind: 'bt', printer: printers.bt })} disabled={off} onPress={() => void prepare({ kind: 'bt', printer: printers.bt! })} />}
        {Platform.OS !== 'web' && <Btn secondary label={targetLabel({ kind: 'system' })} disabled={off} onPress={() => void prepare({ kind: 'system' })} />}
        {!printers.lan && !printers.bt && <Text style={ui.small}>ยังไม่ได้บันทึกเครื่องพิมพ์ WiFi/Bluetooth/SUNMI · ตั้งค่าที่ เพิ่มเติม › เครื่องพิมพ์</Text>}
      </View>}
    </View>}
    {job && <>
      <Text style={ui.bold}>ตัวอย่างเอกสาร · {targetLabel(job.target)}</Text>
      <ScrollView horizontal style={{ maxHeight: 320 }}><ScrollView>
        <QuickPaper key={job.id} ref={paper} dots={job.snapshot.dots} lines={job.snapshot.lines}
          onLayoutReady={() => { if (jobRef.current === job) setLayout(true); }}
          onQr={(i, loaded) => { if (jobRef.current === job) setQrReady(old => ({ ...old, [i]: loaded })); }} />
      </ScrollView></ScrollView>
      {qrFailed && <Text style={ui.error}>โหลดรูป QR ไม่สำเร็จ · ยังไม่ส่งงานพิมพ์ กรุณาเลือกเครื่องเพื่อโหลดเอกสารใหม่</Text>}
      <Btn label={working ? 'กำลังส่งเอกสาร…' : ready ? 'ยืนยันพิมพ์เอกสารนี้' : 'กำลังเตรียมภาพ…'} disabled={off || !ready || qrFailed} onPress={() => void print()} />
    </>}
    {message ? <Text accessibilityRole="alert" style={ui.notice}>{message}</Text> : null}
    {blocked && <Btn secondary label="ตรวจเครื่องแล้ว · เริ่มรายการใหม่" disabled={busy || working} onPress={() => { setBlocked(false); setMessage(''); }} />}
  </View>;
}
