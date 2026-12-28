import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { theme } from './theme';

export const money = (value: number) => `฿${(value / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Btn({ label, onPress, secondary = false, outline = false, disabled = false, danger = false }: { label: string; onPress: () => void; secondary?: boolean; outline?: boolean; disabled?: boolean; danger?: boolean }) {
  // outline = ปุ่มรองแบบพื้นขาวมีเส้นขอบ เห็นชัดบนจอที่สีซีด (SUNMI T2) — หน้าไหนไม่ส่งค่านี้ หน้าตาเดิมทุกอย่าง
  if (outline) return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [ui.button, ui.outline, danger && ui.outlineDanger, disabled && ui.outlineOff, pressed && ui.outlinePressed]}><Text style={[ui.outlineText, danger && { color: theme.danger }, disabled && { color: theme.muted }]}>{label}</Text></Pressable>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [ui.button, secondary && ui.secondary, danger && ui.danger, disabled && { opacity: .4 }, pressed && { opacity: .7 }]}><Text style={[ui.buttonText, secondary && { color: danger ? theme.danger : theme.primary }]}>{label}</Text></Pressable>;
}

export const ui = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  title: { color: theme.text, fontSize: 20, fontWeight: '700' }, section: { color: theme.text, fontSize: 17, fontWeight: '600' },
  muted: { color: theme.muted, fontSize: 14, lineHeight: 22 }, small: { color: theme.muted, fontSize: 12, lineHeight: 18 }, bold: { color: theme.text, fontWeight: '700', fontSize: 15 },
  text: { color: theme.text, fontSize: 14, lineHeight: 21, flexShrink: 1 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 16, gap: 10 },
  actions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  button: { backgroundColor: theme.strong, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  secondary: { backgroundColor: theme.soft }, danger: { borderWidth: 1, borderColor: theme.danger }, buttonText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  outline: { backgroundColor: theme.surface, borderWidth: 2, borderColor: theme.strong }, outlineDanger: { borderColor: theme.danger }, outlineOff: { backgroundColor: theme.background, borderColor: theme.borderStrong, borderStyle: 'dashed' }, outlinePressed: { backgroundColor: theme.soft }, outlineText: { color: theme.strong, fontWeight: '700', fontSize: 15 },
  input: { borderWidth: 1, borderColor: theme.border, backgroundColor: theme.background, borderRadius: 11, padding: 14, fontSize: 16, color: theme.text, minHeight: 50 },
  error: { color: theme.danger, backgroundColor: theme.soft, padding: 12, borderRadius: 10, lineHeight: 22 },
  notice: { color: theme.primary, backgroundColor: theme.soft, padding: 12, borderRadius: 10, lineHeight: 22 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: theme.soft, color: theme.primary, fontSize: 12, fontWeight: '600', overflow: 'hidden' },
});
