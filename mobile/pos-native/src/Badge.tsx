import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { badgeText } from './domain/approvals';

/** จุดแดงพร้อมจำนวนคำขอรออนุมัติ — corner = ลอยมุมขวาบนของปุ่มที่ครอบอยู่ */
export function Badge({ count, corner = false }: { count: number; corner?: boolean }) {
  const text = badgeText(count);
  if (!text) return null;
  return <Text accessibilityLabel={`มีคำขอรออนุมัติ ${count} รายการ`} maxFontSizeMultiplier={1.2} style={[st.badge, corner && st.corner]}>{text}</Text>;
}
const st = StyleSheet.create({
  badge: { minWidth: 20, paddingHorizontal: 5, borderRadius: 10, overflow: 'hidden', backgroundColor: '#dc2626', color: '#fff', fontSize: 12, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  corner: { position: 'absolute', top: 2, right: 6 },
});
