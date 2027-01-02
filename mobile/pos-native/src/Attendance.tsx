import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import type { NativeAttendanceView } from '../../../src/modules/native-pos/parity-contracts';
import {
  clockOutBlockDialog,
  ATTENDANCE_POLL_MS,
  DAY_STATUS,
  FIX_MAX_AGE_MS,
  WEEKDAYS_TH,
  backdateLeft,
  dateTh,
  geofenceCheck,
  monthGrid,
  outDateTime,
  parseClock,
  pickableBackdateDates,
  requestStatusTh,
  statusCounts,
  todayStatus,
} from './domain/attendance';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void>; onOpenCash?: () => void; onOpenOps?: () => void };
type ClockFix = { lat: number; lng: number; accuracy: number | null; at: number };
type GpsState = { fix: ClockFix | null; status: 'idle' | 'locating' | 'denied' | 'failed' };

/** ขอตำแหน่งปัจจุบัน (เฉพาะร้านที่เปิด geofence) — หมดเวลา 15 วิ */
async function currentFix(): Promise<{ fix: ClockFix | null; denied: boolean }> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') return { fix: null, denied: true };
  const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), 15000));
  const position = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), timeout]).catch(() => null);
  if (!position) return { fix: null, denied: false };
  const accuracy = position.coords.accuracy;
  return { fix: { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : null, at: Date.now() }, denied: false };
}

/** ลงเวลาเข้า-ออกงานของตัวเอง — กติกาเดียวกับหน้า /attendance บนเว็บ (เซิร์ฟเวอร์ตรวจทุกข้อ) */
export function Attendance({ request, busy, perform, onOpenCash, onOpenOps }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [view, setView] = useState<NativeAttendanceView | null>(null);
  const [gps, setGps] = useState<GpsState>({ fix: null, status: 'idle' });
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [outTimes, setOutTimes] = useState<Record<string, string>>({});
  const [fullDay, setFullDay] = useState<{ open: boolean; date: string | null; inTime: string; outTime: string; note: string }>({ open: false, date: null, inTime: '', outTime: '', note: '' });
  useEffect(() => { alive.current = true; return () => { alive.current = false; version.current++; }; }, []);

  async function load() {
    const generation = ++version.current;
    const result = await request<NativeAttendanceView>('attendance');
    if (alive.current && generation === version.current) setView(result);
    return result;
  }
  async function locate(): Promise<ClockFix | null> {
    setGps(previous => ({ ...previous, status: 'locating' }));
    const { fix, denied } = await currentFix();
    if (alive.current) setGps({ fix, status: fix ? 'idle' : denied ? 'denied' : 'failed' });
    return fix;
  }
  const act = (work: () => Promise<string | void>) => perform(async () => {
    setMessage(null);
    try { const text = await work(); if (text && alive.current) setMessage({ text, error: false }); }
    catch (error) {
      const text = error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ';
      // ออกงานไม่ได้เพราะยังไม่ปิดกะ/เช็กลิสต์: เด้ง dialog พร้อมทางไปทำต่อ แทนข้อความแดงที่มองข้ามง่าย
      const dialog = clockOutBlockDialog((error as { code?: unknown } | null)?.code, text);
      const next = dialog?.openCash && onOpenCash ? { text: 'ไปปิดกะเงินสด', onPress: onOpenCash } : dialog?.openOps && onOpenOps ? { text: 'ไปทำเช็กลิสต์', onPress: onOpenOps } : null;
      if (dialog && alive.current) Alert.alert(dialog.title, dialog.body, next ? [{ text: 'ไว้ทีหลัง', style: 'cancel' }, next] : [{ text: 'ตกลง' }]);
      // dialog อธิบายแล้ว ไม่ต้องซ้ำด้วยข้อความแดงที่ค้างหลังปิด dialog
      else if (alive.current) setMessage({ text, error: true });
    }
    await load().catch(() => undefined);
  });

  useEffect(() => {
    void load()
      .then(result => { if (result.gps.required && alive.current) void locate(); })
      .catch(error => { if (alive.current) setMessage({ text: error instanceof Error ? error.message : 'โหลดข้อมูลลงเวลาไม่สำเร็จ', error: true }); });
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (!timer) timer = setInterval(() => { void load().catch(() => undefined); }, ATTENDANCE_POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', state => {
      // กลับเข้าแอป: โหลดใหม่ + จับตำแหน่งใหม่ (พิกัดเก่าอาจไม่ใช่ที่เดิมแล้ว)
      if (state === 'active') { void load().then(result => { if (result.gps.required && alive.current) void locate(); }).catch(() => undefined); start(); } else stop();
    });
    return () => { stop(); sub.remove(); };
  }, []);

  if (!view) return <View style={{ gap: 14 }}><Text style={ui.title}>ลงเวลาทำงาน</Text>{message ? <Text style={message.error ? ui.error : ui.notice}>{message.text}</Text> : <Text style={ui.muted}>กำลังโหลด…</Text>}</View>;

  const working = !!view.active;
  const status = todayStatus(view);
  const check = geofenceCheck(gps.fix, view.gps);
  const left = backdateLeft(view);

  const clock = (action: 'in' | 'out') => act(async () => {
    let fix: ClockFix | null = null;
    if (view.gps.required) {
      fix = gps.fix && Date.now() - gps.fix.at < FIX_MAX_AGE_MS ? gps.fix : await locate();
      if (!fix) throw new Error('ร้านนี้ต้องยืนยันตำแหน่งก่อนลงเวลา — อนุญาตตำแหน่งให้ StoreOS แล้วลองใหม่');
    }
    await request('attendance-clock', { action, location: fix ? { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy } : null });
    return action === 'in' ? 'ลงชื่อเข้างานแล้ว' : 'ลงชื่อออกงานแล้ว';
  });

  const requestForgotOut = (record: NativeAttendanceView['openRecords'][number]) => act(async () => {
    const out = parseClock(outTimes[record.id] ?? '');
    if (!out) throw new Error('กรอกเวลาออก เช่น 18:00');
    if (out === record.clockInTime) throw new Error('เวลาออกต้องไม่เท่ากับเวลาเข้า');
    await request('attendance-backdate', { recordId: record.id, date: null, clockInAt: null, clockOutAt: outDateTime(record.date, record.clockInTime, out), note: '' });
    setOutTimes(previous => { const next = { ...previous }; delete next[record.id]; return next; });
    return `ส่งคำขอเวลาออกวันที่ ${dateTh(record.date)} แล้ว — รอผู้จัดการอนุมัติ`;
  });
  const requestFullDay = () => act(async () => {
    const inTime = parseClock(fullDay.inTime); const out = parseClock(fullDay.outTime);
    if (!fullDay.date) throw new Error('เลือกวันที่');
    if (!inTime || !out) throw new Error('กรอกเวลาเข้าและเวลาออก เช่น 09:00 และ 18:00');
    if (inTime === out) throw new Error('เวลาออกต้องไม่เท่ากับเวลาเข้า');
    await request('attendance-backdate', { recordId: null, date: fullDay.date, clockInAt: `${fullDay.date}T${inTime}`, clockOutAt: outDateTime(fullDay.date, inTime, out), note: fullDay.note.trim() });
    const date = fullDay.date;
    setFullDay({ open: false, date: null, inTime: '', outTime: '', note: '' });
    return `ส่งคำขอลงเวลาวันที่ ${dateTh(date)} แล้ว — รอผู้จัดการอนุมัติ`;
  });
  const cancelRequest = (id: string) => act(async () => {
    await request('attendance-backdate-cancel', { id });
    return 'ยกเลิกคำขอแล้ว';
  });

  const pickableDates = pickableBackdateDates(view);

  return <View style={{ gap: 14 }}>
    <View style={ui.rowBetween}>
      <View><Text style={ui.title}>ลงเวลาทำงาน</Text><Text style={ui.muted}>วันนี้ {dateTh(view.today)}</Text></View>
      <Btn secondary label="รีเฟรช" disabled={busy} onPress={() => void act(async () => { if (view.gps.required) await locate(); })} />
    </View>
    {message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>}

    <View style={[ui.card, { borderColor: working ? theme.primary : theme.border }]}>
      <View style={ui.rowBetween}>
        <Text style={ui.section}>สถานะวันนี้</Text>
        <Text style={[st.badge, working ? st.badgeOn : st.badgeOff]}>{status.label}</Text>
      </View>
      {working && <Text style={st.big}>เข้างาน {view.active!.clockInTime} น.</Text>}
      {working && view.active!.otherBranch && <Text style={ui.small}>เข้างานไว้ที่สาขาอื่น — กดออกงานจากที่นี่ได้</Text>}
      {view.todayShifts.filter(shift => shift.out).map((shift, index) => <Text key={index} style={ui.muted}>{working ? 'กะก่อนหน้า' : 'กะที่ลงแล้ว'} {shift.in}–{shift.out} น.</Text>)}

      {view.gps.required && <View style={st.gps}>
        {gps.status === 'locating' && <Text style={ui.small}>📍 กำลังหาตำแหน่ง…</Text>}
        {gps.status === 'denied' && <><Text style={[ui.small, { color: theme.danger }]}>ร้านนี้ต้องยืนยันตำแหน่งตอนลงเวลา แต่ยังไม่ได้อนุญาตตำแหน่ง</Text><Btn secondary label="เปิดการตั้งค่าตำแหน่ง" onPress={() => void Linking.openSettings()} /></>}
        {gps.status === 'failed' && <Text style={[ui.small, { color: theme.danger }]}>หาตำแหน่งไม่สำเร็จ — ออกไปที่โล่งแล้วกด "รีเฟรช"</Text>}
        {gps.status === 'idle' && check && <Text style={[ui.small, { color: check.inside ? '#166534' : theme.danger }]}>📍 ห่างร้าน {Math.round(check.distanceM)} ม. (ร้านกำหนด {view.gps.radiusM} ม.){check.inside ? '' : ' — อยู่นอกพื้นที่ เข้าใกล้ร้านแล้วกดรีเฟรช'}</Text>}
        {gps.status === 'idle' && !check && gps.fix && <Text style={ui.small}>📍 จับตำแหน่งแล้ว (±{Math.round(gps.fix.accuracy ?? 0)} ม.)</Text>}
      </View>}

      {working
        ? <Btn label="ลงชื่อออกงาน" disabled={busy || gps.status === 'locating'} onPress={() => Alert.alert('ลงชื่อออกงาน?', `เข้างานตั้งแต่ ${view.active!.clockInTime} น. · ยืนยันออกงานตอนนี้`, [{ text: 'ยกเลิก', style: 'cancel' }, { text: 'ออกงาน', style: 'destructive', onPress: () => void clock('out') }])} />
        : status.kind === 'finished'
          ? <Btn secondary label="เข้างานอีกกะ" disabled={busy || gps.status === 'locating'} onPress={() => Alert.alert('เข้างานอีกกะ?', 'วันนี้ลงเวลาออกงานแล้ว ต้องการเริ่มกะใหม่ของวันนี้ใช่ไหม', [{ text: 'ยกเลิก', style: 'cancel' }, { text: 'เข้างานอีกกะ', onPress: () => void clock('in') }])} />
          : <Btn label="ลงชื่อเข้างาน" disabled={busy || gps.status === 'locating'} onPress={() => void clock('in')} />}
      <Text style={ui.small}>{view.gps.required ? 'ร้านนี้เปิดยืนยันพื้นที่ แอปขอตำแหน่งเฉพาะตอนลงเวลา' : 'ร้านนี้ไม่ได้เปิดยืนยันพื้นที่ แอปไม่เก็บตำแหน่ง'}</Text>
    </View>

    <View style={ui.card}>
      <Text style={ui.section}>ปฏิทินเดือนนี้</Text>
      <View style={st.week}>{WEEKDAYS_TH.map(day => <Text key={day} style={[st.cell, st.head]}>{day}</Text>)}</View>
      {monthGrid(view.month).map((week, w) => <View key={w} style={st.week}>{week.map((date, d) => {
        const status = date ? view.days[date] : undefined;
        const meta = status ? DAY_STATUS[status] : null;
        return <View key={d} accessibilityLabel={date ? `${dateTh(date)} ${meta?.label ?? ''}` : undefined} style={[st.cell, st.day, meta && { backgroundColor: meta.bg }, date === view.today && st.today]}>
          {date && <Text style={[st.dayText, meta && { color: meta.fg }]}>{Number(date.slice(8))}</Text>}
        </View>;
      })}</View>)}
      <View style={ui.actions}>{statusCounts(view.days).map(({ status, count }) => <Text key={status} style={[st.legend, { backgroundColor: DAY_STATUS[status].bg, color: DAY_STATUS[status].fg }]}>{DAY_STATUS[status].label} {count}</Text>)}</View>
    </View>

    <View style={ui.card}>
      <View style={ui.rowBetween}><Text style={ui.section}>ขอลงเวลาย้อนหลัง</Text><Text style={ui.small}>เหลือ {left}/{view.backdate.rights} ครั้งเดือนนี้</Text></View>
      <Text style={ui.small}>มีผลเมื่อผู้จัดการอนุมัติ</Text>
      {view.openRecords.map(record => <View key={record.id} style={st.sub}>
        <Text style={[ui.bold, { color: theme.danger }]}>ลืมกดออกงาน {dateTh(record.date)} (เข้า {record.clockInTime})</Text>
        <View style={ui.actions}>
          <TextInput accessibilityLabel={`เวลาออกวันที่ ${dateTh(record.date)}`} placeholder="เวลาออก 18:00" keyboardType="numbers-and-punctuation" value={outTimes[record.id] ?? ''} onChangeText={text => setOutTimes(previous => ({ ...previous, [record.id]: text }))} style={[ui.input, { flex: 1, minWidth: 140 }]} />
          <Btn label="ส่งคำขอ" disabled={busy || left === 0} onPress={() => void requestForgotOut(record)} />
        </View>
      </View>)}
      {!fullDay.open
        ? <Btn secondary label="ขอลงเวลาวันที่ไม่ได้ลงเวลา" disabled={busy || left === 0 || !pickableDates.length} onPress={() => setFullDay(previous => ({ ...previous, open: true, date: pickableDates[0] ?? null }))} />
        : <View style={st.sub}>
          <Text style={ui.bold}>เลือกวันที่</Text>
          <View style={ui.actions}>{pickableDates.map(date => <Pressable key={date} accessibilityRole="button" accessibilityState={{ selected: fullDay.date === date }} onPress={() => setFullDay(previous => ({ ...previous, date }))} style={[st.dateChip, fullDay.date === date && st.dateChipOn]}><Text style={{ color: fullDay.date === date ? '#fff' : theme.primary, fontWeight: '600' }}>{dateTh(date)}</Text></Pressable>)}</View>
          <View style={ui.actions}>
            <TextInput accessibilityLabel="เวลาเข้า" placeholder="เข้า 09:00" keyboardType="numbers-and-punctuation" value={fullDay.inTime} onChangeText={inTime => setFullDay(previous => ({ ...previous, inTime }))} style={[ui.input, { flex: 1, minWidth: 120 }]} />
            <TextInput accessibilityLabel="เวลาออก" placeholder="ออก 18:00" keyboardType="numbers-and-punctuation" value={fullDay.outTime} onChangeText={outTime => setFullDay(previous => ({ ...previous, outTime }))} style={[ui.input, { flex: 1, minWidth: 120 }]} />
          </View>
          <TextInput accessibilityLabel="เหตุผล" placeholder="เหตุผล (ไม่บังคับ)" maxLength={200} value={fullDay.note} onChangeText={note => setFullDay(previous => ({ ...previous, note }))} style={ui.input} />
          <View style={ui.actions}><Btn label="ส่งคำขอ" disabled={busy} onPress={() => void requestFullDay()} /><Btn secondary label="ยกเลิก" disabled={busy} onPress={() => setFullDay({ open: false, date: null, inTime: '', outTime: '', note: '' })} /></View>
        </View>}
      {view.requests.map(req => <View key={req.id} style={[ui.rowBetween, st.request]}>
        <Text style={ui.text}>{dateTh(req.date)} · {req.inTime}–{req.outTime}{req.forgotOut ? ' (ขอเวลาออก)' : ''}</Text>
        <View style={[ui.actions, { alignItems: 'center' }]}>
          <Text style={ui.chip}>{requestStatusTh(req.status)}</Text>
          {req.status === 'pending' && <Btn secondary danger label="ยกเลิก" disabled={busy} onPress={() => void cancelRequest(req.id)} />}
        </View>
      </View>)}
    </View>
  </View>;
}

const st = StyleSheet.create({
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, fontSize: 12, fontWeight: '700', overflow: 'hidden' },
  badgeOn: { backgroundColor: '#dcfce7', color: '#166534' },
  badgeOff: { backgroundColor: '#fef3c7', color: '#92400e' },
  big: { color: theme.text, fontSize: 24, fontWeight: '800' },
  gps: { gap: 6 },
  week: { flexDirection: 'row', gap: 4 },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  head: { color: theme.muted, fontSize: 12, textAlign: 'center', paddingVertical: 2 },
  day: { aspectRatio: 1, borderRadius: 8, backgroundColor: '#f8fafc' },
  dayText: { color: theme.text, fontSize: 13, fontWeight: '600' },
  today: { borderWidth: 2, borderColor: theme.primary },
  legend: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, fontSize: 12, fontWeight: '600', overflow: 'hidden' },
  sub: { gap: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 },
  dateChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: theme.soft, minHeight: 40, justifyContent: 'center' },
  dateChipOn: { backgroundColor: theme.primary },
  request: { borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 },
});
