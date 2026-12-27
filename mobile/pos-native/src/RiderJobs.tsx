import React, { useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, Text, TextInput, View } from 'react-native';
import type { NativeRiderCodCheck, NativeRiderCodQr, NativeRiderJob, NativeRiderJobs } from '../../../src/modules/native-pos/parity-contracts';
import { RIDER_BEAM_POLL_MS, RIDER_FAIL_REASON, RIDER_POLL_MS, riderActions, riderBeamNext, riderCashTotal, riderPaymentBadge } from './domain/rider';
import { Btn, money, ui } from './ParityUi';
import { DriveMode } from './DriveMode';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void> };
type Panel = { jobId: string; kind: 'collect' | 'fail' | 'beam' };

/** หน้าคนส่งในแอป — งานรอส่ง/งานของฉัน ใช้กติกาเดียวกับหน้า /rider บนเว็บ · โหมดขับแผนที่ในแอป หรือเปิดแอป Google Maps */
export function RiderJobs({ request, busy, perform }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [jobs, setJobs] = useState<NativeRiderJobs | null>(null);
  const [tab, setTab] = useState<'mine' | 'available'>('mine');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [reason, setReason] = useState(RIDER_FAIL_REASON);
  const [driving, setDriving] = useState<NativeRiderJob | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; version.current++; }; }, []);

  async function load() {
    const generation = ++version.current;
    const result = await request<NativeRiderJobs>('rider-jobs');
    if (alive.current && generation === version.current) setJobs(result);
  }
  const act = (work: () => Promise<string | void>) => perform(async () => {
    setMessage(null);
    try { const text = await work(); if (text && alive.current) setMessage({ text, error: false }); }
    catch (error) { if (alive.current) setMessage({ text: error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ', error: true }); }
    // สำเร็จหรือไม่ก็โหลดใหม่ — งานอาจถูกคนอื่นรับไปแล้ว
    await load().catch(() => undefined);
  });
  // โหลดครั้งแรกไม่ล็อกทั้งแอป (busy) — ล็อกเฉพาะตอนผู้ใช้กดทำรายการ
  useEffect(() => { void load().catch(error => { if (alive.current) setMessage({ text: error instanceof Error ? error.message : 'โหลดงานไม่สำเร็จ', error: true }); }); }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (!timer) timer = setInterval(() => { void load().catch(() => undefined); }, RIDER_POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', state => state === 'active' ? start() : stop());
    return () => { stop(); sub.remove(); };
  }, []);

  const claim = (job: NativeRiderJob) => act(async () => {
    await request('rider-claim', { id: job.id });
    setTab('mine');
    return `รับงาน ${job.code} แล้ว — กด "โหมดขับ" เพื่อนำทาง`;
  });
  const complete = (job: NativeRiderJob, codMethod?: 'cash' | 'bank_transfer') => act(async () => {
    await request('rider-complete', { id: job.id, ...(codMethod ? { codMethod } : {}) });
    setPanel(null);
    return `ส่ง ${job.code} สำเร็จ${codMethod === 'cash' ? ' — นำเงินสดคืนร้านด้วย' : ''}`;
  });
  const failJob = (job: NativeRiderJob) => act(async () => {
    await request('rider-fail', { id: job.id, reason: reason.trim() });
    setPanel(null);
    return `บันทึกส่งไม่สำเร็จ ${job.code}`;
  });

  const mine = jobs?.mine ?? []; const available = jobs?.available ?? [];
  const list = tab === 'mine' ? mine : available;
  const cash = riderCashTotal(mine);

  return <View style={{ gap: 14 }}>
    {driving && <DriveMode job={driving} request={request} onClose={() => setDriving(null)} onComplete={() => { const job = driving; setDriving(null); if (job.paymentMethod === 'cod') { setTab('mine'); setPanel({ jobId: job.id, kind: 'collect' }); } else void complete(job); }} />}
    <View style={ui.rowBetween}>
      <View><Text style={ui.title}>หน้าคนส่ง</Text><Text style={ui.muted}>งานส่งถึงบ้านจากสั่งออนไลน์ · อัปเดตทุก 30 วินาที</Text></View>
      <Btn secondary label="โหลดใหม่" disabled={busy} onPress={() => void act(async () => undefined)} />
    </View>
    <View style={ui.actions}>
      <Btn secondary={tab !== 'mine'} label={`งานของฉัน (${mine.length})`} onPress={() => setTab('mine')} />
      <Btn secondary={tab !== 'available'} label={`งานรอส่ง (${available.length})`} onPress={() => setTab('available')} />
    </View>
    {message ? <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text> : null}
    {cash > 0 && <Text style={[ui.notice, { color: theme.text }]}>เงินสดที่ต้องคืนร้าน <Text style={{ fontWeight: '700' }}>{money(cash)}</Text> — ให้แคชเชียร์กด "รับเงินคืน"</Text>}
    {!jobs && <Text style={ui.muted}>กำลังโหลดงาน…</Text>}
    {jobs && !list.length && <Text style={ui.muted}>{tab === 'mine' ? 'ยังไม่มีงานของคุณ — ดูที่ "งานรอส่ง"' : 'ยังไม่มีงานรอส่ง (ร้านต้องกดรับออเดอร์ก่อน)'}</Text>}
    {list.map(job => {
      const actions = riderActions(job); const payment = riderPaymentBadge(job, money); const open = panel?.jobId === job.id ? panel.kind : null;
      return <View key={job.id} style={[ui.card, job.mine && job.status === 'out_for_delivery' && { borderColor: theme.primary, borderWidth: 2 }]}>
        <View style={ui.rowBetween}>
          <View><Text style={ui.bold}>{job.code}</Text><Text style={ui.small}>{job.statusLabel}</Text></View>
        </View>
        <Text style={{ backgroundColor: payment.background, color: payment.color, padding: 10, borderRadius: 10, overflow: 'hidden', textAlign: 'center', fontSize: 17, fontWeight: '700' }}>{payment.text}</Text>
        <View style={ui.rowBetween}>
          <Text style={ui.text}>{job.customerName} · {job.customerPhone}</Text>
          <Btn secondary label="โทรหาลูกค้า" onPress={() => void Linking.openURL(`tel:${job.customerPhone.replace(/[^0-9+]/g, '')}`)} />
        </View>
        {job.address ? <Text style={ui.text}>{job.address}</Text> : null}
        {job.addressNote ? <Text style={ui.small}>{job.addressNote}</Text> : null}
        {job.note ? <Text style={ui.small}>หมายเหตุ: {job.note}</Text> : null}
        <Text style={ui.small}>{job.items.join(' · ')}</Text>
        {job.riderPaySatang ? <Text style={[ui.small, { color: theme.primary }]}>รายได้พิเศษงานนี้ {money(job.riderPaySatang)} (เข้าเงินเดือนเมื่อส่งสำเร็จ)</Text> : null}
        <View style={ui.actions}>
          {actions.includes('claim') && <Btn label="รับงานนี้" disabled={busy} onPress={() => void claim(job)} />}
          {job.mine && job.status === 'out_for_delivery' && (job.dest ? <Btn label="โหมดขับ (แผนที่)" disabled={busy || open === 'beam'} onPress={() => { setPanel(null); setDriving(job); }} /> : <Text style={ui.small}>ลูกค้าไม่ได้ปักหมุด — ใช้ที่อยู่/โทรหาลูกค้า</Text>)}
          {job.mine && job.status === 'out_for_delivery' && job.navUrl && <Btn secondary label="แอป Google Maps" onPress={() => void Linking.openURL(job.navUrl!)} />}
          {actions.includes('complete') && <Btn secondary label="ส่งสำเร็จ" disabled={busy || open === 'beam'} onPress={() => job.paymentMethod === 'cod' ? setPanel({ jobId: job.id, kind: 'collect' }) : void complete(job)} />}
          {actions.includes('fail') && <Btn secondary danger label="ส่งไม่สำเร็จ" disabled={busy || open === 'beam'} onPress={() => { setReason(RIDER_FAIL_REASON); setPanel({ jobId: job.id, kind: 'fail' }); }} />}
        </View>
        {open === 'collect' && <View style={{ gap: 10, borderTopWidth: 1, borderColor: theme.border, paddingTop: 10 }}>
          <Text style={ui.section}>รับเงินปลายทาง {money(job.totalSatang)} — ลูกค้าจ่ายด้วยอะไร?</Text>
          <Btn label="เงินสด (ถือไว้ คืนร้านทีหลัง)" disabled={busy} onPress={() => void complete(job, 'cash')} />
          <Btn label="Beam QR (ให้ลูกค้าสแกนจากจอนี้)" disabled={busy} onPress={() => setPanel({ jobId: job.id, kind: 'beam' })} />
          <Btn label="โอนเข้าบัญชีร้าน (ตรวจยอดก่อนกด)" disabled={busy} onPress={() => void complete(job, 'bank_transfer')} />
          <Btn secondary label="ยกเลิก" onPress={() => setPanel(null)} />
        </View>}
        {open === 'fail' && <View style={{ gap: 10, borderTopWidth: 1, borderColor: theme.border, paddingTop: 10 }}>
          <Text style={ui.small}>ยกเลิกบิล ไม่มีเงินเข้า · ส่งไม่สำเร็จ 2 ครั้ง เบอร์นี้จะใช้เก็บปลายทางไม่ได้</Text>
          <TextInput accessibilityLabel="เหตุผลที่ส่งไม่สำเร็จ" value={reason} onChangeText={setReason} maxLength={200} style={ui.input} />
          <View style={ui.actions}>
            <Btn danger label="ยืนยันส่งไม่สำเร็จ" disabled={busy || !reason.trim()} onPress={() => void failJob(job)} />
            <Btn secondary label="กลับ" onPress={() => setPanel(null)} />
          </View>
        </View>}
        {open === 'beam' && <RiderBeamQr job={job} request={request} onDone={() => { setPanel(null); setMessage({ text: `ได้รับเงิน Beam ${job.code} แล้ว — ส่งสำเร็จ`, error: false }); void load().catch(() => undefined); }} onClose={() => { setPanel(null); void load().catch(() => undefined); }} />}
      </View>;
    })}
  </View>;
}

/** QR Beam เก็บปลายทาง — จ่ายแล้วเซิร์ฟเวอร์ปิดบิล + ส่งสำเร็จให้เอง */
function RiderBeamQr({ job, request, onDone, onClose }: { job: NativeRiderJob; request: Request; onDone: () => void; onClose: () => void }) {
  const [qr, setQr] = useState<NativeRiderCodQr | null>(null);
  const [status, setStatus] = useState('กำลังสร้าง QR…');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [stopped, setStopped] = useState(false);
  const done = useRef(false); const callbacks = useRef({ onDone, request });
  useEffect(() => { callbacks.current = { onDone, request }; });
  useEffect(() => {
    let cancelled = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (gatewayPaymentId: string) => {
      if (cancelled || done.current) return;
      const result = await callbacks.current.request<NativeRiderCodCheck>('rider-cod-check', { id: job.id, gatewayPaymentId }).catch(() => ({ status: 'UNKNOWN', done: false, error: null }));
      if (cancelled) return;
      if (result.error) setError(result.error);
      const next = riderBeamNext(result);
      if (next === 'done') { done.current = true; setStatus('ได้รับเงินแล้ว'); callbacks.current.onDone(); return; }
      if (next === 'review') { setStatus('ลูกค้าจ่ายแล้ว รอร้านตรวจ — ห้ามสร้าง QR ใหม่'); return; }
      if (next === 'stop') { setStatus('QR หมดอายุ/ยกเลิก'); setStopped(true); return; }
      setStatus(result.status === 'PAID' ? 'ได้รับเงินแล้ว กำลังปิดบิล…' : 'รอลูกค้าสแกนจ่าย…');
      timer = setTimeout(() => void poll(gatewayPaymentId), RIDER_BEAM_POLL_MS);
    };
    void (async () => {
      done.current = false; setStopped(false); setError('');
      try {
        const result = await callbacks.current.request<{ qr: NativeRiderCodQr }>('rider-cod-qr', { id: job.id });
        if (cancelled) return;
        setQr(result.qr); setStatus('รอลูกค้าสแกนจ่าย…');
        timer = setTimeout(() => void poll(result.qr.gatewayPaymentId), RIDER_BEAM_POLL_MS);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'สร้าง QR ไม่สำเร็จ'); setStatus('สร้าง QR ไม่สำเร็จ'); setStopped(true);
      }
    })();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [job.id, attempt]);
  return <View style={{ gap: 10, borderTopWidth: 1, borderColor: theme.border, paddingTop: 10, alignItems: 'center' }}>
    <Text style={ui.section}>Beam QR · {money(qr?.totalSatang ?? job.totalSatang)}</Text>
    {qr?.imageUri ? <Image accessibilityLabel={`QR Beam ${job.code}`} source={{ uri: qr.imageUri }} resizeMode="contain" style={{ width: 260, height: 260, backgroundColor: '#fff' }} /> : null}
    <Text accessibilityRole="alert" style={ui.muted}>{status}</Text>
    {qr?.expiresAt ? <Text style={ui.small}>ใช้ได้ถึง {new Date(qr.expiresAt).toLocaleTimeString('th-TH')}</Text> : null}
    {error ? <Text style={ui.error}>{error}</Text> : null}
    <View style={ui.actions}>
      {stopped && <Btn label="สร้าง QR ใหม่" onPress={() => setAttempt(a => a + 1)} />}
      <Btn secondary label="ปิด" onPress={onClose} />
    </View>
  </View>;
}
