import React, { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import Constants from 'expo-constants';
import type { NativeParityConfig } from '../../../src/modules/native-pos/parity-contracts';
import { checkedUpdate, platformUpdate, versionLabel } from './domain/app-update';
import { theme } from './theme';

/** เลขรุ่นที่ติดตั้ง + ปุ่มถามรุ่นล่าสุดจากเว็บทันที (`load` ว่าง = โหมดสาธิต ไม่มีปุ่ม) */
export function AppVersionCard({ load }: { load?: () => Promise<NativeParityConfig> }) {
  const alive = useRef(true); const lock = useRef(false);
  const [busy, setBusy] = useState(false); const [result, setResult] = useState<{ text: string; url: string | null } | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const installed = platformUpdate(Platform.OS, null, Constants.platform, Constants.expoConfig).installed;
  async function check() {
    if (!load || lock.current) return; lock.current = true; setBusy(true); setResult(null);
    try { const { info } = platformUpdate(Platform.OS, await load(), Constants.platform, Constants.expoConfig); if (alive.current) setResult(checkedUpdate(installed, info)); }
    catch (error) { if (alive.current) setResult({ text: error instanceof Error ? error.message : 'เช็กอัปเดตไม่สำเร็จ', url: null }); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  const button = (label: string, action: () => void, primary = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={action} style={{ minHeight: 48, padding: 14, borderRadius: 12, alignItems: 'center', backgroundColor: primary ? theme.primary : theme.soft, opacity: busy ? .5 : 1 }}><Text style={{ fontWeight: '700', color: primary ? '#fff' : theme.primary }}>{label}</Text></Pressable>;
  return <View style={{ backgroundColor: theme.surface, borderRadius: 16, borderWidth: 1, borderColor: theme.border, padding: 18, gap: 12 }}>
    <Text style={{ fontSize: 18, fontWeight: '600', color: theme.text }}>StoreOS POS</Text>
    <Text selectable style={{ color: theme.text }}>{versionLabel(Constants.expoConfig?.version, installed)}</Text>
    {load ? button(busy ? 'กำลังเช็ก…' : 'เช็กอัปเดต', () => void check()) : null}
    {result ? <Text accessibilityRole="alert" style={{ color: theme.text, lineHeight: 23 }}>{result.text}</Text> : null}
    {result?.url ? button('อัปเดต', () => void Linking.openURL(result.url!).catch(() => undefined), true) : null}
  </View>;
}
