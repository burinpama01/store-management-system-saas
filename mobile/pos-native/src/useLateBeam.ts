import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LATE_BEAM_KEY, LATE_BEAM_MAX, afterLateCheck, lateBeam, nextLateBeam, restoreLateBeams, type LateBeam } from './domain/beam-late';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
const baht = (satang: number) => `฿${(satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** เฝ้าบิลที่เปลี่ยนวิธีชำระจาก Beam แล้ว แจ้งบนเครื่องเมื่อลูกค้าจ่าย QR เดิมเข้ามาทีหลัง (เซิร์ฟเวอร์แจ้งร้านอีกทาง) */
export function useLateBeam({ storeId, userId, request, enabled }: { storeId: string | null; userId: string | null; request: Request; enabled: boolean }) {
  const [list, setList] = useState<LateBeam[]>([]); const listRef = useRef<LateBeam[]>([]);
  const [loaded, setLoaded] = useState(false); const [active, setActive] = useState(AppState.currentState !== 'background');
  const requestRef = useRef(request); requestRef.current = request;
  const save = useCallback(async (next: LateBeam[]) => { listRef.current = next; setList(next); await AsyncStorage.setItem(LATE_BEAM_KEY, JSON.stringify(next)); }, []);
  useEffect(() => {
    void AsyncStorage.getItem(LATE_BEAM_KEY).catch(() => null).then(raw => { listRef.current = [...restoreLateBeams(raw), ...listRef.current]; setList(listRef.current); setLoaded(true); });
    const subscription = AppState.addEventListener('change', state => setActive(state !== 'background'));
    return () => subscription.remove();
  }, []);
  const next = enabled && loaded && active && storeId && userId ? nextLateBeam(list, storeId, userId) : null;
  useEffect(() => {
    if (!next) return;
    let live = true;
    const timer = setTimeout(() => {
      void requestRef.current<{ late: boolean }>('beam-late', { operationId: next.operationId, expectedTotalSatang: next.totalSatang })
        .then(result => result.late ? 'late' as const : 'clear' as const, () => 'failed' as const)
        .then(result => {
          // เปลี่ยนร้าน/ออกจากระบบระหว่างถาม: คงรายการไว้ ตรวจใหม่เมื่อกลับมา
          if (!live) return;
          void save(afterLateCheck(listRef.current, next.operationId, result, Date.now())).catch(() => undefined);
          if (result === 'late') Alert.alert(`เงินเข้า Beam ทีหลัง ${baht(next.totalSatang)}`, 'ลูกค้าจ่าย QR เดิมหลังเปลี่ยนวิธีชำระแล้ว · ถ้าบิลนี้รับเงินทางอื่นไปแล้ว ให้คืนเงินลูกค้าในระบบ Beam', [{ text: 'รับทราบ' }], { cancelable: false });
        });
    }, Math.max(0, next.due[0]! - Date.now()));
    return () => { live = false; clearTimeout(timer); };
  }, [next, save]);
  /** เรียกก่อนปล่อยบิล เพื่อไม่ให้แอปปิดกลางคันแล้วลืมเฝ้า */
  const watch = useCallback((input: Parameters<typeof lateBeam>[0]) => save([...listRef.current.filter(item => item.operationId !== input.operationId), lateBeam(input, Date.now())].slice(-LATE_BEAM_MAX)), [save]);
  return watch;
}
