import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { NativeStationClaim, NativeStationTicket, NativeStationTickets, NativePrinterRef } from '../../../../src/modules/native-pos/parity-contracts';
import { printStationTickets, stationSummaryText } from '../domain/parity';
import { theme } from '../theme';
import { captureRaster } from './capture';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;

/** ตั๋วครัวขาวดำตามความกว้างหัวพิมพ์ (ถ่ายเป็นภาพ → raster เหมือนใบเสร็จ ภาษาไทยไม่เพี้ยน) */
export const KitchenTicketPaper = forwardRef<View, { ticket: NativeStationTicket; dots: number; backup?: boolean }>(function KitchenTicketPaper({ ticket, dots, backup }, ref) {
  const big = dots >= 576 ? 34 : 28; const body = dots >= 576 ? 28 : 23; const small = dots >= 576 ? 21 : 18;
  const text = (value: string, size: number, bold = false, center = false) => <Text style={{ color: '#000', fontSize: size, lineHeight: size * 1.4, fontWeight: bold ? '700' : '400', textAlign: center ? 'center' : 'left' }}>{value}</Text>;
  return <View ref={ref} collapsable={false} style={{ width: dots, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 14 }}>
    {backup ? text('*** ตั๋วครัวสำรอง — ส่งเข้าครัว ***', small, true, true) : null}
    {text(ticket.stationName, big, true, true)}
    {text(`${ticket.tableLabel ? `โต๊ะ ${ticket.tableLabel} · ` : ''}#${ticket.orderNumber}`, body, true, true)}
    {text(new Date(ticket.printedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }), small, false, true)}
    <View style={{ borderBottomWidth: 2, borderColor: '#000', borderStyle: 'dashed', marginVertical: 8 }} />
    {ticket.items.map((item, index) => <View key={index} style={{ marginBottom: 6 }}>
      {text(`${item.quantity} × ${item.name}`, body, true)}
      {item.detail ? text(`  ${item.detail}`, small) : null}
      {item.note ? text(`  หมายเหตุ: ${item.note}`, small) : null}
    </View>)}
  </View>;
});

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * พิมพ์ตั๋วครัวของออเดอร์หนึ่ง (ร้านโหมดพิมพ์ตรง) — แสดงตั๋วที่กำลังพิมพ์ให้เห็นจริง เพราะการถ่ายภาพ view
 * ที่ซ่อนอยู่บางครั้งได้ภาพว่าง ทุกตั๋วจองที่เซิร์ฟเวอร์ก่อน จึงไม่ออกซ้ำกับจออื่น
 */
export function StationPrinter({ job, request, onDone }: { job: (NativeStationTickets & { id: string }) | null; request: Request; onDone: (message: string) => void }) {
  const paper = useRef<View>(null);
  const [current, setCurrent] = useState<{ ticket: NativeStationTicket; backup: boolean } | null>(null);
  const laidOut = useRef<() => void>(() => undefined);
  const running = useRef<string | null>(null);
  useEffect(() => {
    if (!job || running.current === job.id) return;
    running.current = job.id;
    void (async () => {
      const draw = (ticket: NativeStationTicket, backup: boolean) => new Promise<void>(resolve => { laidOut.current = resolve; setCurrent({ ticket, backup }); setTimeout(resolve, 1500); });
      const print = async (ticket: NativeStationTicket, printer: NativePrinterRef, backup: boolean) => {
        let bytes: Uint8Array;
        try {
          await draw(ticket, backup); await wait(120);
          const raw = await captureRaster(paper, job.dots, false);
          const feed = Math.max(0, Math.min(10, printer.feedLines ?? 0));
          const once = Uint8Array.from([...raw, 27, 100, feed, 29, 86, 1]);
          const copies = Math.max(1, Math.min(3, printer.ticketCopies ?? 1));
          bytes = new Uint8Array(once.length * copies); for (let i = 0; i < copies; i++) bytes.set(once, i * once.length);
        } catch (error) { return { outcome: 'failed' as const, error: error instanceof Error ? error.message : 'เตรียมตั๋วครัวไม่สำเร็จ' }; }
        try {
          const { sendTcp } = await import('./tcp');
          await sendTcp(printer.host!, printer.port!, bytes);
          return { outcome: 'printed' as const, error: null };
        } catch (error) {
          const message = error instanceof Error ? error.message : 'พิมพ์ไม่สำเร็จ';
          // ยังต่อเครื่องไม่ติด = ยังไม่ได้ส่งอะไร (ลองเครื่องสำรองได้) · ต่อได้แล้วหลุด = ไม่รู้ว่าออกไหม ห้ามส่งซ้ำ
          return { outcome: /ตรวจ IP\/เครื่องพิมพ์เปิดอยู่/.test(message) ? 'failed' as const : 'unknown' as const, error: message };
        }
      };
      let text: string;
      try {
        const summary = await printStationTickets(job.tickets, {
          claim: sourceKey => request<NativeStationClaim>('kitchen-claim', { sourceKey }),
          print,
          report: async (sourceKey, outcome, error, failover) => { await request('kitchen-result', { sourceKey, outcome, error, failover }); },
        });
        text = stationSummaryText(summary, job.unrouted);
      } catch (error) { text = `ส่งตั๋วครัวไม่สำเร็จ: ${error instanceof Error ? error.message : 'เชื่อมต่อไม่ได้'}`; }
      setCurrent(null);
      onDone(text);
    })();
  }, [job?.id]);
  if (!current || !job) return null;
  return <View style={{ position: 'absolute', right: 16, bottom: 16, maxWidth: 360, maxHeight: 320, backgroundColor: theme.surface, borderRadius: 16, borderWidth: 1, borderColor: theme.border, padding: 12, gap: 8 }}>
    <Text style={{ color: theme.text, fontWeight: '600' }}>กำลังพิมพ์ตั๋วครัว · {current.ticket.stationName}</Text>
    <ScrollView horizontal><ScrollView><View key={`${current.ticket.sourceKey}.${current.backup}`} onLayout={() => laidOut.current()}><KitchenTicketPaper ref={paper} ticket={current.ticket} dots={job.dots} backup={current.backup} /></View></ScrollView></ScrollView>
  </View>;
}
