import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useKeepAwake } from 'expo-keep-awake';
import type { NativeRiderJob, NativeRiderRoute } from '../../../src/modules/native-pos/parity-contracts';
import { DriveMap } from './DriveMap';
import { POOR_GPS_M, decodePolyline, driveHeading, driveRemaining, formatDistanceTh, initialTrack, maneuverIcon, resetForRoute, trackDrive, type DriveRoute, type Fix, type LatLng } from './domain/drive';
import { riderPaymentBadge } from './domain/rider';
import { money } from './ParityUi';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { job: NativeRiderJob; request: Request; onClose: () => void; onComplete: () => void };

/**
 * โหมดขับในแอป (แบบ HubOS / หน้า /rider บนเว็บ): ป้ายเลี้ยวไทยด้านบน · แผนที่ตามตัวหมุนตามทิศ · ETA ด้านล่าง
 * ถึงแล้ว 30 ม. ≥5 วิ · หลุดเส้น >50 ม. >15 วิ → คำนวณใหม่ · จอไม่ดับระหว่างเปิด
 * เส้นทางจาก OpenRouteService ผ่านเซิร์ฟเวอร์ (จำกัด 20 ครั้ง/ชม./ออเดอร์) · ล้มเมื่อไหร่ใช้ปุ่มแอป Google Maps
 */
export function DriveMode({ job, request, onClose, onComplete }: Props) {
  useKeepAwake();
  const dest: LatLng | null = job.dest ?? null;
  const [route, setRoute] = useState<DriveRoute | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [compass, setCompass] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);
  const payment = riderPaymentBadge(job, money);
  const [track, setTrack] = useState(initialTrack);
  const alive = useRef(true);
  const routing = useRef(false);
  const routeRef = useRef<DriveRoute | null>(null);
  const lineRef = useRef<LatLng[]>([]);
  const trackRef = useRef(track);
  const lastFix = useRef<Fix | null>(null);
  const requestRef = useRef(request); requestRef.current = request;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const updateTrack = (next: typeof track) => { trackRef.current = next; setTrack(next); };

  const requestRoute = useCallback(async (origin: LatLng | null) => {
    if (routing.current) return;
    routing.current = true;
    try {
      const result = await requestRef.current<{ route: NativeRiderRoute }>('rider-route', { id: job.id, origin });
      if (!alive.current) return;
      routeRef.current = result.route; lineRef.current = decodePolyline(result.route.polyline);
      setRoute(result.route); setRouteError(null);
      updateTrack(resetForRoute(trackRef.current));
    } catch (error) {
      if (alive.current) setRouteError(error instanceof Error ? error.message : 'ขอเส้นทางไม่สำเร็จ');
    } finally { routing.current = false; }
  }, [job.id]);

  // GPS + เข็มทิศ (ขอสิทธิ์ "ขณะใช้แอป" เท่านั้น — ไม่ติดตามเบื้องหลัง)
  useEffect(() => {
    let position: Location.LocationSubscription | null = null;
    let heading: Location.LocationSubscription | null = null;
    let cancelled = false;
    void (async () => {
      const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (cancelled) return;
      if (!permission?.granted) {
        setGpsError('ไม่ได้อนุญาตตำแหน่ง — เปิดในการตั้งค่า › StoreOS POS หรือใช้แอป Google Maps');
        void requestRoute(null); // ไม่มี GPS ยังขอเส้นทางจากร้านได้
        return;
      }
      position = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1500, distanceInterval: 3 }, location => {
        const next: Fix = {
          lat: location.coords.latitude, lng: location.coords.longitude,
          accuracy: location.coords.accuracy ?? null, speed: location.coords.speed ?? null, heading: location.coords.heading ?? null,
          at: location.timestamp || Date.now(),
        };
        const first = !lastFix.current;
        lastFix.current = next; setFix(next); setGpsError(null);
        if (first) void requestRoute({ lat: next.lat, lng: next.lng });
        updateTrack(trackDrive(trackRef.current, next, routeRef.current, lineRef.current, dest));
      }).catch(() => { setGpsError('หาตำแหน่งไม่ได้'); return null; });
      if (cancelled) { position?.remove(); return; }
      heading = await Location.watchHeadingAsync(value => {
        const deg = value.trueHeading >= 0 ? value.trueHeading : value.magHeading;
        if (Number.isFinite(deg) && deg >= 0) setCompass(deg);
      }).catch(() => null);
      if (cancelled) heading?.remove();
    })();
    return () => { cancelled = true; position?.remove(); heading?.remove(); };
  }, [dest, requestRoute]);

  // กลับจากแอปอื่น (เช่น โทรหาลูกค้า): นับ "ถึงแล้ว" ใหม่ ไม่เด้งย้อนหลัง
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state === 'active') updateTrack({ ...trackRef.current, nearSince: null }); });
    return () => sub.remove();
  }, []);

  const headingDeg = driveHeading(fix, compass);
  const step = route?.steps[track.step] ?? null;
  const { remainingM, toStepM, etaMin } = driveRemaining(route, track.step, fix);
  const etaClock = etaMin !== null && fix ? new Date(fix.at + etaMin * 60_000).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : null;
  const poorGps = (fix?.accuracy ?? 0) > POOR_GPS_M;
  const onUserPan = useCallback(() => setFollow(false), []);
  const recalc = () => void requestRoute(fix ? { lat: fix.lat, lng: fix.lng } : null);

  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.sign}>
        <Text style={styles.signIcon}>{maneuverIcon(step?.maneuver ?? null)}</Text>
        <View style={{ flex: 1 }}>
          {step ? <>
            <Text style={styles.signDistance}>{formatDistanceTh(toStepM ?? step.distanceM)}</Text>
            <Text style={styles.signText}>{step.instruction}</Text>
          </> : <Text style={styles.signText}>{routeError ?? (route ? 'ไปต่อตามเส้นทาง' : dest ? 'กำลังคำนวณเส้นทาง…' : 'ลูกค้าไม่ได้ปักหมุด — ใช้ที่อยู่/โทรหาลูกค้า')}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="ออกจากโหมดขับ" onPress={onClose} style={styles.close}><Text style={styles.closeText}>✕</Text></Pressable>
      </View>
      {!route && routeError && <Bar tone="warn" text="ยังไม่มีเส้นทาง" action="ลองใหม่" onPress={recalc} />}
      {track.offRoute && <Bar tone="warn" text="หลุดเส้นทาง" action="คำนวณใหม่" onPress={recalc} />}
      {(gpsError || poorGps) && <Bar tone="danger" text={gpsError ?? 'GPS ไม่แม่น — ปิดเด้ง "ถึงแล้ว" อัตโนมัติ (กดเองได้)'} />}

      <View style={{ flex: 1 }}>
        <DriveMap line={lineRef.current} dest={dest} fix={fix} heading={headingDeg} follow={follow} onUserPan={onUserPan} route={route} step={track.step} />
        {!follow && <Pressable accessibilityRole="button" onPress={() => setFollow(true)} style={styles.follow}><Text style={styles.followText}>◎ กลับมาตาม</Text></Pressable>}
      </View>

      <View style={styles.bottom}>
        <View style={styles.row}>
          <Text style={styles.eta}>{etaClock ? `ถึง ${etaClock}` : '—'}</Text>
          <Text style={styles.eta}>{remainingM !== null ? formatDistanceTh(remainingM) : '—'}{etaMin !== null ? ` · ${etaMin} นาที` : ''}</Text>
        </View>
        <Text style={styles.job} numberOfLines={1}><Text style={{ fontWeight: '700' }}>{job.code}</Text> {job.customerName}</Text>
        <Text style={{ backgroundColor: payment.background, color: payment.color, padding: 10, borderRadius: 10, overflow: 'hidden', textAlign: 'center', fontSize: 17, fontWeight: '700' }}>{payment.text}</Text>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${job.customerPhone.replace(/[^0-9+]/g, '')}`)} style={[styles.button, styles.light]}><Text style={styles.lightText}>โทร</Text></Pressable>
          {job.navUrl && <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(job.navUrl!)} style={[styles.button, styles.light]}><Text style={styles.lightText}>แอป Google Maps</Text></Pressable>}
          <Pressable accessibilityRole="button" onPress={() => updateTrack({ ...trackRef.current, arrived: true })} style={[styles.button, styles.primary]}><Text style={styles.primaryText}>ถึงแล้ว</Text></Pressable>
        </View>
      </View>

      {track.arrived && <View accessibilityRole="alert" style={styles.sheet}>
        <Text style={styles.sheetTitle}>ถึงแล้ว — {job.code}</Text>
        {job.address ? <Text style={styles.job}>{job.address}</Text> : null}
        <Text style={{ backgroundColor: payment.background, color: payment.color, padding: 10, borderRadius: 10, overflow: 'hidden', textAlign: 'center', fontSize: 21, fontWeight: '700' }}>{payment.text}</Text>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" onPress={onComplete} style={[styles.button, styles.primary, { flex: 1 }]}><Text style={styles.primaryText}>ส่งสำเร็จ</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => updateTrack({ ...trackRef.current, arrived: false, dismissed: true, nearSince: null })} style={[styles.button, styles.light]}><Text style={styles.lightText}>ยังไม่ถึง</Text></Pressable>
        </View>
      </View>}
    </SafeAreaView>
  </Modal>;
}

function Bar({ tone, text, action, onPress }: { tone: 'warn' | 'danger'; text: string; action?: string; onPress?: () => void }) {
  return <View style={[styles.bar, { backgroundColor: tone === 'warn' ? '#f59e0b' : '#dc2626' }]}>
    <Text style={{ flex: 1, color: tone === 'warn' ? '#000' : '#fff', fontSize: 14 }}>{text}</Text>
    {action && onPress && <Pressable accessibilityRole="button" onPress={onPress} style={styles.barButton}><Text style={{ color: '#fff', fontWeight: '600' }}>{action}</Text></Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#1c1917' },
  sign: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#065f46', paddingHorizontal: 16, paddingVertical: 12 },
  signIcon: { color: '#fff', fontSize: 40, fontWeight: '700', width: 44, textAlign: 'center' },
  signDistance: { color: '#fff', fontSize: 28, fontWeight: '700' },
  signText: { color: '#fff', fontSize: 17, lineHeight: 24 },
  close: { minWidth: 44, minHeight: 44, borderRadius: 10, backgroundColor: 'rgba(255,255,255,.15)', alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#fff', fontSize: 18 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  barButton: { backgroundColor: 'rgba(0,0,0,.8)', paddingHorizontal: 12, minHeight: 40, borderRadius: 10, justifyContent: 'center' },
  follow: { position: 'absolute', right: 16, bottom: 16, backgroundColor: '#ea580c', borderRadius: 999, paddingHorizontal: 16, minHeight: 48, justifyContent: 'center' },
  followText: { color: '#fff', fontWeight: '700' },
  bottom: { backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  eta: { color: '#1c1917', fontSize: 15, fontWeight: '600' },
  job: { color: '#1c1917', fontSize: 14 },
  button: { minHeight: 48, borderRadius: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  light: { borderWidth: 1, borderColor: '#d6d3d1' }, lightText: { color: '#1c1917', fontWeight: '600' },
  primary: { backgroundColor: '#ea580c' }, primaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 34, gap: 10, shadowColor: '#000', shadowOpacity: .3, shadowRadius: 16, elevation: 12 },
  sheetTitle: { color: '#1c1917', fontSize: 20, fontWeight: '700' },
});
