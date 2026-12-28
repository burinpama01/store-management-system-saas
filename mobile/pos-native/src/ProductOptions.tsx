import React, { useEffect, useRef } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeProduct } from '../../../src/modules/native-pos/contracts';
import { money } from './ParityUi';
import { theme } from './theme';

type Props = { product: NativeProduct; columns: 1 | 2; variantId: string | null; optionIds: string[]; note: string; onVariant: (id: string) => void; onOptions: (update: (ids: string[]) => string[]) => void; onNote: (note: string) => void; /** แป้นพิมพ์ขึ้นแล้ว: เลื่อนให้เห็นช่องหมายเหตุ */ onKeyboard: () => void };

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [st.choice, on && st.on, pressed && { opacity: .7 }]}><Text style={[st.choiceText, on && { color: '#fff' }]}>{label}</Text></Pressable>;
}

/** ส่วนที่เลื่อนได้ของการ์ดสินค้า — ปุ่ม "เพิ่มลงบิล" อยู่นอกส่วนนี้ ติดล่างการ์ดเสมอ */
export function ProductOptions({ product, columns, variantId, optionIds, note, onVariant, onOptions, onNote, onKeyboard }: Props) {
  const show = useRef(onKeyboard);
  useEffect(() => { show.current = onKeyboard; });
  useEffect(() => { const sub = Keyboard.addListener('keyboardDidShow', () => show.current()); return () => sub.remove(); }, []);
  const group = [st.group, columns === 2 && st.half];
  return <View style={st.body}>
    {product.variants.length > 0 && <View style={group}><Text style={st.title}>เลือกขนาด / รูปแบบ</Text><View style={st.row}>{product.variants.map(v => <Choice key={v.id} on={variantId === v.id} label={`${v.name}${v.priceSatang ? ` +${money(v.priceSatang)}` : ''}`} onPress={() => onVariant(v.id)} />)}</View></View>}
    {product.groups.map(item => <View key={item.id} style={group}><Text style={st.title}>{item.name} · เลือก {item.min}–{item.max}</Text><View style={st.row}>{item.options.map(option => <Choice key={option.id} on={optionIds.includes(option.id)} label={`${option.name}${option.priceSatang ? ` +${money(option.priceSatang)}` : ''}`} onPress={() => onOptions(ids => ids.includes(option.id) ? ids.filter(id => id !== option.id) : item.max === 1 ? [...ids.filter(id => !item.options.some(o => o.id === id)), option.id] : [...ids, option.id])} />)}</View></View>)}
    <View style={st.group}><Text style={st.title}>หมายเหตุ</Text><TextInput style={st.input} accessibilityLabel="หมายเหตุสินค้า" placeholder="เช่น แยกน้ำแข็ง" placeholderTextColor={theme.muted} maxLength={500} value={note} onChangeText={onNote} /></View>
  </View>;
}

const st = StyleSheet.create({
  body: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14, paddingBottom: 4 },
  group: { width: '100%', gap: 8 }, half: { width: '48.5%' },
  title: { fontSize: 14, color: theme.text, fontWeight: '700' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5, borderColor: theme.strong, backgroundColor: theme.surface, alignItems: 'center', justifyContent: 'center' }, on: { backgroundColor: theme.strong },
  choiceText: { color: theme.strong, fontSize: 15, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: theme.border, backgroundColor: theme.background, borderRadius: 11, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: theme.text, minHeight: 48 },
});
