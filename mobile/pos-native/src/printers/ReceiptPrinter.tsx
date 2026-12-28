import React, { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NativeOrderDetail } from '../../../../src/modules/native-pos/workflow-contracts';
import type { NativeReceiptClaim } from '../../../../src/modules/native-pos/loyalty-contracts';
import type { NativeReceiptHeader } from '../../../../src/modules/native-pos/parity-contracts';
import { autoPrintFailed, autoPrintTarget } from '../domain/auto-print';
import { btPrintMessage, btPrinterVia, loadBtPrinter } from '../domain/bt-printer';
import { lanPrintMessage, loadLanPrinter } from '../domain/lan-printer';
import { receiptClaimVisible } from '../domain/loyalty';
import { NO_RECEIPT_PRINTER, PRINT_INTERRUPTED, claimPrintJob, type ReceiptJob, type ReceiptPrintResult } from '../domain/receipt-job';
import { printStep, recordPrintTiming, startPrintSteps } from '../domain/print-timing';
import { posDevice } from '../../modules/pos-device';
import { isSunmiPrinter } from '../domain/sunmi-printer';
import { theme } from '../theme';
import { ReceiptPaper } from './ReceiptPaper';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Paper = { order: NativeOrderDetail; claim: NonNullable<NativeReceiptClaim['claim']> | null; dots: number; logoUrl: string | null };
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/** โลโก้ย่อที่เก็บในเครื่อง (Android) — ไม่ต้องโหลด/ถอดรหัสรูปเต็มทุกใบ · ไม่ได้ใน 1.5 วิ ใช้ URL เดิม */
const localLogo = (url: string | null | undefined): Promise<string | null> => !url ? Promise.resolve(null)
  : !posDevice.thumb || !url.startsWith('https://') ? Promise.resolve(url)
    : Promise.race([posDevice.thumb(url).catch(() => url), wait(1500).then(() => url)]);
/** ความกว้างของใบตัวอย่างในการ์ดมุมจอ */
const PREVIEW_WIDTH = 230; const PREVIEW_HEIGHT = 190;

/**
 * พิมพ์ใบเสร็จหนึ่งบิลโดยไม่ต้องเปิดหน้าใบเสร็จ (หลังรับชำระ / ปุ่มพิมพ์ในหน้าบิล)
 * แสดงใบที่กำลังพิมพ์มุมจอ เพราะการถ่ายภาพ view ที่ซ่อนอยู่บางครั้งได้ภาพว่าง (เหมือน StationPrinter)
 */
export function ReceiptPrinter({ job, request, storeName, header, onDone }: {
  job: ReceiptJob | null; request: Request; storeName: string; header?: NativeReceiptHeader | null;
  onDone: (job: ReceiptJob, result: ReceiptPrintResult) => void;
}) {
  const view = useRef<View>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const ready = useRef({ layout: () => {}, logo: () => {}, qr: () => {} });
  // เตรียมโลโก้ไว้ก่อนตั้งแต่เปิดแอป ใบแรกของวันจะได้ไม่รอ
  const logoUrl = header?.logoUrl ?? null;
  useEffect(() => { void localLogo(logoUrl); }, [logoUrl]);
  useEffect(() => {
    if (!job) return;
    let alive = true;
    const finish = (result: ReceiptPrintResult) => { if (!alive) return; setPaper(null); onDone(job, result); };
    // หน้าจอถูกปิดกลางงานแล้วเปิดใหม่: ไม่รู้ว่ากระดาษออกไปแล้วหรือยัง ห้ามพิมพ์ซ้ำเอง
    if (!claimPrintJob(job.id)) { finish({ ok: false, message: PRINT_INTERRUPTED }); return; }
    void (async () => {
      const begun = Date.now(); startPrintSteps();
      try {
        const [lan, bt] = await Promise.all([loadLanPrinter(AsyncStorage), loadBtPrinter(AsyncStorage)]);
        const target = autoPrintTarget(lan, bt);
        if (!target) { finish({ ok: false, message: NO_RECEIPT_PRINTER }); return; }
        // ต่อบริการเครื่องพิมพ์ในตัวไว้ระหว่างรอข้อมูลบิล
        if (target === 'bt' && isSunmiPrinter(bt)) void import('../../modules/sunmi-printer').then(({ sunmiNative }) => sunmiNative.info()).catch(() => undefined);
        // QR รับแต้มโหลดไม่ได้ = พิมพ์ใบเสร็จโดยไม่มี QR (เหมือนหน้าใบเสร็จ)
        const [{ order }, receipt, logo] = await Promise.all([
          printStep('order', () => request<{ order: NativeOrderDetail }>(`order-detail?id=${encodeURIComponent(job.orderId)}`)),
          printStep('claim', () => request<NativeReceiptClaim>('receipt', { orderId: job.orderId })).catch(() => null),
          localLogo(logoUrl),
        ]);
        if (order.id !== job.orderId) throw new Error('ใบเสร็จไม่ตรงกับบิล');
        if (order.status !== 'paid') throw new Error('พิมพ์ใบเสร็จได้เฉพาะบิลที่ชำระแล้ว');
        if (!alive) return;
        const loaded = Date.now();
        const claim = receipt?.claim && receiptClaimVisible(order, receipt, Date.now()) ? receipt.claim : null;
        const event = (name: 'layout' | 'logo' | 'qr', limitMs: number) => Promise.race([new Promise<void>(resolve => { ready.current[name] = resolve; }), wait(limitMs)]);
        const drawn = Promise.all([event('layout', 1500), logo ? printStep('logo', () => event('logo', 5000)) : null, claim ? event('qr', 3000) : null]);
        setPaper({ order, claim, dots: target === 'lan' ? lan!.dots : bt!.dots, logoUrl: logo });
        await drawn; await wait(150);
        if (!alive) return;
        const painted = Date.now();
        const timed = () => recordPrintTiming({ load: loaded - begun, paper: painted - loaded, send: Date.now() - painted });
        if (target === 'lan') {
          const { printViewToLan } = await import('./lan-print'); const result = await printViewToLan(view, lan!); timed();
          finish({ ok: !autoPrintFailed(result.state), message: lanPrintMessage(result.state, result.error) });
        } else {
          const { printViewToBluetooth } = await import('./bt-print'); const result = await printViewToBluetooth(view, bt!); timed();
          finish({ ok: !autoPrintFailed(result.state), message: btPrintMessage(result.state, result.error, btPrinterVia(bt!) !== 'Bluetooth') });
        }
      } catch (error) { finish({ ok: false, message: error instanceof Error ? error.message : 'พิมพ์ใบเสร็จไม่สำเร็จ' }); }
    })();
    return () => { alive = false; };
  }, [job?.id]);
  if (!paper || !job) return null;
  const sheet = <View key={job.id} onLayout={() => ready.current.layout()}>
    <ReceiptPaper ref={view} order={paper.order} storeName={storeName} header={header ? { ...header, logoUrl: paper.logoUrl } : header} dots={paper.dots} claim={paper.claim} onQrLoad={() => ready.current.qr()} onLogoLoad={() => ready.current.logo()} />
  </View>;
  return <View style={{ position: 'absolute', right: 16, bottom: 16, maxWidth: 300, maxHeight: 260, backgroundColor: theme.surface, borderRadius: 16, borderWidth: 1, borderColor: theme.border, padding: 12, gap: 8 }}>
    <Text style={{ color: theme.text, fontWeight: '600' }}>กำลังพิมพ์ใบเสร็จ · {paper.order.number}</Text>
    {/* ย่อที่กล่องนอก ภาพที่ส่งพิมพ์ยังเต็มขนาด (Android ถ่ายจากตัวใบเอง) · iOS ถ่ายจากจอ จึงห้ามย่อ */}
    {Platform.OS === 'android'
      ? <View style={{ width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, overflow: 'hidden' }}><View style={{ position: 'absolute', top: 0, left: 0, width: paper.dots, transformOrigin: 'top left', transform: [{ scale: PREVIEW_WIDTH / paper.dots }] }}>{sheet}</View></View>
      : <ScrollView horizontal><ScrollView>{sheet}</ScrollView></ScrollView>}
  </View>;
}
