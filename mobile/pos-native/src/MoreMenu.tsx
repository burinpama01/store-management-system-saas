import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Badge } from './Badge';
import type { MoreId, MoreSection } from './domain/more-menu';
import { theme } from './theme';

/** หน้า "เพิ่มเติม": การ์ดละหมวด จอกว้างวางสองหมวดต่อแถว จอแคบเรียงลงมา */
export function MoreMenu({ sections, busy, aiDisabled, pendingApprovals, stockDue = 0, opsDue = 0, onOpen }: { sections: MoreSection[]; busy: boolean; aiDisabled: boolean; pendingApprovals: number; stockDue?: number; opsDue?: number; onOpen: (id: MoreId) => void }) {
  return <View style={st.grid}>{sections.map(section => <View key={section.title} style={st.card}>
    <Text accessibilityRole="header" style={st.title}>{section.title}</Text>
    <View style={st.items}>{section.items.map(item => {
      const disabled = (busy && !item.whileBusy) || (item.id === 'ai' && aiDisabled);
      return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ disabled }} disabled={disabled} onPress={() => onOpen(item.id)} style={({ pressed }) => [st.item, disabled && { opacity: .4 }, pressed && { backgroundColor: theme.soft }]}>
        <Text maxFontSizeMultiplier={1.2} style={st.icon}>{item.icon}</Text><Text style={st.label}>{item.label}</Text>
        {item.id === 'approvals' && <Badge corner count={pendingApprovals} />}
        {item.id === 'stock' && <Badge corner count={stockDue} label="สต็อกรอทำ" />}
        {item.id === 'ops' && <Badge corner count={opsDue} label="เช็กลิสต์ที่ยังไม่ส่ง" />}
      </Pressable>;
    })}</View>
  </View>)}</View>;
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  card: { flexGrow: 1, flexShrink: 1, flexBasis: 380, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 14, gap: 10 },
  title: { color: theme.text, fontSize: 17, fontWeight: '700' },
  items: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  item: { width: '48.5%', minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5, borderColor: theme.strong, backgroundColor: theme.surface },
  icon: { width: 24, textAlign: 'center', color: theme.strong, fontSize: 20 },
  label: { flex: 1, color: theme.text, fontSize: 15, fontWeight: '700' },
});
