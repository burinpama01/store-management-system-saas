import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { discountKey, discountSatang, presetsFor, type DiscountMode } from './domain/discount';
import { theme } from './theme';

const money = (n: number) => `฿${(n / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const keys = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', 'backspace']];

type Props = {
  /** ยอดรวมสินค้าก่อนลด (สตางค์) */
  subtotalSatang: number;
  /** ส่วนลดท้ายบิลที่ใช้อยู่ (สตางค์) */
  valueSatang: number;
  /** คูปองที่ใส่ไว้ — เตือนว่าระบบจะคำนวณคูปองใหม่ */
  couponCode?: string | null;
  disabled: boolean;
  /** ใช้ส่วนลด (0 = ล้าง) — ผู้เรียกปิดแผงเอง */
  apply: (amountSatang: number) => void;
};

/**
 * แผงส่วนลดท้ายบิล (แยกจากลูกค้า/คูปอง แบบเดียวกับเว็บ): ปุ่มลัดแตะแล้วใช้ทันที
 * หรือกรอกเองเป็นบาท/% ด้วยแป้นตัวเลขบนจอ พร้อมบอกยอดที่ลดและยอดที่เหลือก่อนกดใช้
 */
export function DiscountTools({ subtotalSatang, valueSatang, couponCode, disabled, apply }: Props) {
  const [mode, setMode] = useState<DiscountMode>('amount');
  const [input, setInput] = useState('');
  const off = disabled || subtotalSatang <= 0;
  const amount = discountSatang(mode, input, subtotalSatang);
  const presets = presetsFor(subtotalSatang);
  const switchMode = (next: DiscountMode) => { if (next !== mode) { setMode(next); setInput(''); } };
  return <View style={s.panel}>
    {valueSatang > 0 ? <View style={s.current}>
      <Text style={s.currentText}>ลดอยู่ <Text style={s.currentAmount}>-{money(valueSatang)}</Text></Text>
      <Pressable accessibilityRole="button" accessibilityLabel="ล้างส่วนลด" disabled={off} onPress={() => apply(0)} style={[s.clear, off && s.dim]}><Text style={s.clearText}>ล้างส่วนลด</Text></Pressable>
    </View> : null}
    {couponCode ? <Text style={s.warn}>บิลนี้ใส่คูปอง {couponCode} ไว้ — ใส่ส่วนลดแล้วระบบจะตรวจคูปองใหม่ตอนรับชำระ (บางคูปองใช้ร่วมกับส่วนลดไม่ได้)</Text> : null}

    <Text style={s.heading}>ส่วนลดลัด — แตะแล้วใช้ทันที</Text>
    <View style={s.grid}>{presets.map(p => {
      const value = discountSatang(p.mode, String(p.value), subtotalSatang);
      return <Pressable key={p.label} accessibilityRole="button" accessibilityLabel={`ส่วนลด ${p.label}`} disabled={off || !value} onPress={() => value && apply(value)} style={({ pressed }) => [s.preset, (off || !value) && s.dim, pressed && { backgroundColor: theme.soft }]}>
        <Text style={s.presetText}>-{p.label}</Text>
        {p.mode === 'percentage' && value ? <Text style={s.presetHint}>{money(value)}</Text> : null}
      </Pressable>;
    })}</View>

    <Text style={s.heading}>หรือกรอกเอง</Text>
    <View style={s.modes} accessibilityRole="radiogroup">
      {(['amount', 'percentage'] as const).map(m => <Pressable key={m} accessibilityRole="radio" accessibilityState={{ selected: mode === m }} accessibilityLabel={m === 'amount' ? 'ลดเป็นบาท' : 'ลดเป็นเปอร์เซ็นต์'} disabled={off} onPress={() => switchMode(m)} style={[s.mode, mode === m && s.modeOn]}>
        <Text style={[s.modeText, mode === m && { color: '#fff' }]}>{m === 'amount' ? 'บาท' : '%'}</Text>
      </Pressable>)}
    </View>
    <View style={s.display}><Text accessibilityLabel={`ส่วนลดที่กรอก ${input || 'ยังไม่ได้กรอก'}`} style={[s.displayText, !input && { color: theme.muted }]}>{input ? (mode === 'amount' ? `฿${input}` : `${input}%`) : mode === 'amount' ? '฿0' : '0%'}</Text></View>
    {keys.map((row, i) => <View key={i} style={s.row}>{row.map(key => <Pressable key={key} accessibilityRole="button" accessibilityLabel={key === 'backspace' ? 'ลบตัวท้าย' : key === '.' ? 'จุดทศนิยม' : `เลข ${key}`} disabled={off} onPress={() => setInput(v => discountKey(v, key))} style={({ pressed }) => [s.key, off && s.dim, pressed && { backgroundColor: theme.soft }]}>
      <Text style={s.keyText}>{key === 'backspace' ? '⌫' : key}</Text>
    </Pressable>)}</View>)}
    <Text accessibilityLiveRegion="polite" style={s.preview}>{amount ? <>ลด <Text style={s.bold}>{money(amount)}</Text> · เหลือ <Text style={s.bold}>{money(subtotalSatang - amount)}</Text></> : `ยอดรวม ${money(subtotalSatang)}`}</Text>
    {mode === 'percentage' && input && Number(input) > 100 ? <Text style={s.warn}>เปอร์เซ็นต์ต้องไม่เกิน 100</Text> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="ใช้ส่วนลด" disabled={off || !amount} onPress={() => amount && apply(amount)} style={[s.apply, (off || !amount) && s.dim]}>
      <Text style={s.applyText}>ใช้ส่วนลด{amount ? ` ${money(amount)}` : ''}</Text>
    </Pressable>
  </View>;
}

const s = StyleSheet.create({
  panel: { gap: 12 },
  dim: { opacity: 0.45 },
  bold: { fontWeight: '700', color: theme.text },
  current: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: theme.soft, borderRadius: 12, padding: 12 },
  currentText: { flexShrink: 1, color: theme.primary, fontSize: 16 },
  currentAmount: { fontSize: 20, fontWeight: '700' },
  clear: { minHeight: 48, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: theme.danger, backgroundColor: '#fff', justifyContent: 'center' },
  clearText: { color: theme.danger, fontWeight: '700' },
  warn: { color: theme.danger, lineHeight: 22 },
  heading: { fontWeight: '700', color: theme.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  preset: { flexBasis: '30%', flexGrow: 1, minHeight: 60, borderWidth: 1, borderColor: theme.border, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 8 },
  presetText: { fontSize: 22, fontWeight: '700', color: theme.primary },
  presetHint: { fontSize: 13, color: theme.muted },
  modes: { flexDirection: 'row', gap: 6, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 4, backgroundColor: '#fff' },
  mode: { flex: 1, minHeight: 48, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  modeOn: { backgroundColor: theme.primary },
  modeText: { fontSize: 18, fontWeight: '700', color: theme.primary },
  display: { minHeight: 60, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'flex-end', backgroundColor: '#fff' },
  displayText: { fontSize: 28, fontWeight: '700', color: theme.text },
  row: { flexDirection: 'row', gap: 10 },
  key: { flex: 1, minHeight: 56, borderWidth: 1, borderColor: theme.border, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 24, fontWeight: '600', color: theme.text },
  preview: { fontSize: 16, color: theme.muted },
  apply: { minHeight: 56, borderRadius: 12, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center', padding: 12 },
  applyText: { color: '#fff', fontSize: 17, fontWeight: '700' },
});
