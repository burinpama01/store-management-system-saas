import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadAutoPrint, saveAutoPrint } from '../domain/auto-print';
import { theme } from '../theme';

/** การ์ดในหน้าเครื่องพิมพ์: พิมพ์ใบเสร็จอัตโนมัติหลังรับชำระ — เก็บในเครื่องนี้ ค่าเริ่มต้นปิด */
export function AutoPrintSetting() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { let alive = true; void loadAutoPrint(AsyncStorage).then(v => { if (alive) setOn(v); }); return () => { alive = false; }; }, []);
  async function toggle(next: boolean) {
    const previous = on; setOn(next); setError('');
    try { await saveAutoPrint(AsyncStorage, next); } catch { setOn(previous); setError('บันทึกค่าไม่สำเร็จ ลองอีกครั้ง'); }
  }
  return <View style={st.card}>
    <View style={st.row}>
      <View style={{ flex: 1 }}>
        <Text style={st.title}>พิมพ์ใบเสร็จอัตโนมัติหลังรับชำระ</Text>
        <Text style={st.muted}>{on ? 'เปิดอยู่ · พิมพ์ไปที่เครื่องพิมพ์ที่บันทึกไว้ (มีทั้งสองแบบจะใช้ WiFi) · ไม่พิมพ์ในโหมดสาธิต' : 'ปิดอยู่ · กดพิมพ์เองจากหน้าใบเสร็จ'}</Text>
        {error ? <Text accessibilityRole="alert" style={{ color: theme.danger, marginTop: 4 }}>{error}</Text> : null}
      </View>
      <Switch accessibilityLabel="พิมพ์ใบเสร็จอัตโนมัติหลังรับชำระ" value={on === true} disabled={on === null} onValueChange={next => void toggle(next)} trackColor={{ true: theme.primary }} />
    </View>
  </View>;
}

const st = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 16, gap: 8, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: theme.text, fontWeight: '700', fontSize: 16 },
  muted: { color: theme.muted, marginTop: 2 },
});
