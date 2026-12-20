import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { customerScreen, type SecondaryDisplay } from '../../modules/customer-display';
import { theme } from '../theme';

/** การ์ดตั้งค่าจอลูกค้าในหน้า "ตั้งค่า" — เปิด/ปิดจอที่สองของเครื่องนี้ + แสดงจอที่พบ */
export function CustomerDisplaySettings({ enabled, onToggle, featureOn }: { enabled: boolean; onToggle: (next: boolean) => void; featureOn: boolean | null }) {
  const [displays, setDisplays] = useState<SecondaryDisplay[]>(() => customerScreen.displays());
  const [showing, setShowing] = useState(() => customerScreen.isShowing());
  useEffect(() => {
    const sub = customerScreen.onChange(event => { setDisplays(event.displays); setShowing(event.showing); });
    return () => sub.remove();
  }, []);
  if (!customerScreen.supported) return null;
  const status = featureOn === false ? 'แพ็กเกจของร้านยังไม่เปิดฟีเจอร์จอลูกค้า'
    : !displays.length ? 'ยังไม่พบจอที่สอง — เครื่อง POS 2 จอ หรือเสียบจอ HDMI/USB-C แล้วจะเปิดเอง'
    : showing ? `กำลังแสดงบน ${displays[0].name} (${displays[0].width}×${displays[0].height})`
    : `พบ ${displays[0].name} · ${enabled ? 'กำลังเปิด…' : 'ปิดอยู่'}`;
  return <View style={st.card}>
    <View style={st.row}>
      <View style={{ flex: 1 }}>
        <Text style={st.title}>จอลูกค้า (จอที่สองของเครื่องนี้)</Text>
        <Text style={st.muted}>{status}</Text>
      </View>
      <Switch accessibilityLabel="เปิดจอลูกค้า" value={enabled && featureOn !== false} disabled={featureOn === false} onValueChange={onToggle} trackColor={{ true: theme.primary }} />
    </View>
    {enabled && displays.length > 0 && !showing && featureOn !== false ? <Pressable accessibilityRole="button" onPress={() => void customerScreen.show().catch(() => undefined)}><Text style={st.link}>เปิดจอลูกค้าอีกครั้ง</Text></Pressable> : null}
  </View>;
}

const st = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 16, gap: 8, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: theme.text, fontWeight: '700', fontSize: 16 },
  muted: { color: theme.muted, marginTop: 2 },
  link: { color: theme.primary, fontWeight: '700' },
});
