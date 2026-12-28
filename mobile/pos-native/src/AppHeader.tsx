import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { theme } from './theme';

/**
 * หัวหน้าจอบรรทัดเดียวทุกขนาดจอ: "ขายสินค้า · ชื่อร้าน" (ชื่อยาวตัดท้ายด้วย …)
 * ร้านจริง = จุดสีเล็กๆ · โหมดสาธิต = คงป้ายข้อความไว้ ให้รู้ว่าไม่ใช่การขายจริง
 */
export function AppHeader({ title, storeName, demo, compact, reserve }: { title: string; storeName?: string; demo: boolean; compact: boolean; /** ที่ว่างด้านขวาสำหรับแถบเพลง */ reserve?: { width: number; height: number } }) {
  return <View style={[st.header, compact && st.headerCompact, reserve && { paddingRight: reserve.width + 16, minHeight: reserve.height + 8 }]}>
    {!demo && <View accessible accessibilityLabel="ข้อมูลร้านโหลดแล้ว" style={[st.dot, { backgroundColor: theme.success }]} />}
    <Text accessibilityRole="header" numberOfLines={1} style={[st.title, compact && st.titleCompact]}>{storeName ? `${title} · ${storeName}` : title}</Text>
    {demo && <View style={[st.badge, compact && st.badgeCompact]}><View style={[st.dot, { backgroundColor: theme.warning }]} /><Text style={st.badgeText}>โหมดสาธิต</Text></View>}
  </View>;
}

const st = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerCompact: { paddingVertical: 5 },
  title: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: '700', color: theme.text },
  titleCompact: { fontSize: 14 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badge: { flexShrink: 0, backgroundColor: theme.surface, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 30, flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeCompact: { paddingVertical: 1 },
  badgeText: { fontSize: 12, color: theme.muted },
});
