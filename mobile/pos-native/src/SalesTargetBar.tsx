import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import type { NativeSalesTarget } from '../../../src/modules/native-pos/parity-contracts';
import { SALES_TARGET_REFRESH_MS, salesTargetView } from './domain/sales-target';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;

/**
 * Today's sales and how far to the next staff bonus, as on the web POS. Remount it (key) per store. Shown only when the
 * store turned on the sales bonus + target bar (the server answers enabled:false otherwise, and
 * then the bar stops asking until the screen is opened again).
 */
export function SalesTargetBar({ request, compact = false }: { request: Request; compact?: boolean }) {
  const [data, setData] = useState<NativeSalesTarget | null>(null);
  // The parent makes a new request function every render: keep the latest without restarting the poll.
  const requestRef = useRef(request); requestRef.current = request;
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const off = useRef(false); const alive = useRef(true);
  useEffect(() => {
    alive.current = true; off.current = false;
    const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
    async function load() {
      stop(); if (AppState.currentState !== 'active' || off.current) return;
      try {
        const result = await requestRef.current<NativeSalesTarget>('sales-target');
        if (!alive.current) return; failures.current = 0; setData(result);
        if (!result.enabled) { off.current = true; return; }
      } catch {
        // Offline: keep the last numbers and retry. Three failures in a row (e.g. an older server without
        // this operation) stop the bar until the screen is opened again, so it does not poll for nothing.
        failures.current += 1; if (failures.current >= 3) { off.current = true; return; }
      }
      if (alive.current) timer.current = setTimeout(() => void load(), SALES_TARGET_REFRESH_MS);
    }
    void load();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void load(); else stop(); });
    return () => { alive.current = false; stop(); sub.remove(); };
  }, []);
  const view = salesTargetView(data);
  if (!view) return null;
  return <View accessibilityRole="summary" accessibilityLiveRegion="polite" style={{ backgroundColor: '#EEF2FF', borderBottomWidth: 1, borderColor: '#E0E7FF', paddingHorizontal: 16, paddingVertical: compact ? 3 : 8, gap: compact ? 2 : 6 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, rowGap: 2 }}>
      <Text style={{ color: '#312E81', fontSize: 13, fontWeight: '700' }}>{view.sales}</Text>
      <Text style={{ color: '#312E81', fontSize: 13, flexShrink: 1 }}>{view.message}</Text>
    </View>
    <View style={{ height: compact ? 3 : 6, borderRadius: 3, backgroundColor: '#E0E7FF', overflow: 'hidden' }}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: '#6366F1', width: `${view.percent}%` }} />
    </View>
  </View>;
}
