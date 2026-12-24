import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CASH_NOTES, addCashNote, bahtText, cashShortfall } from './domain/cash-received';
import { cashRoundingSatang, riderCashHint } from './domain/delivery-gp';
import { parseBaht } from './domain/parity';
import { money, ui } from './ParityUi';
import { theme } from './theme';

type Props = { label: string; value: string; totalSatang: number; disabled?: boolean; /** บิลแอปเดลิเวอรี: เศษต่างไม่ถึง 1 บาทรับตามจริง */ allowRounding?: boolean; onChange: (value: string) => void };

/** ช่องรับเงินสด: พิมพ์เอง หรือกดธนบัตรทีละใบ / พอดี / ล้าง พร้อมบอกเงินทอนหรือยอดที่ยังขาด */
export function CashReceived({ label, value, totalSatang, disabled = false, allowRounding = false, onChange }: Props) {
  // หน้ารับชำระเติมยอดพอดีไว้ให้ก่อน — กดธนบัตรใบแรกต้องเริ่มนับใหม่ ไม่ใช่บวกทับยอดพอดี
  const [exact, setExact] = useState(() => parseBaht(value) === totalSatang);
  const set = (next: string, isExact = false) => { setExact(isExact); onChange(next); };
  const amount = parseBaht(value);
  const rounding = allowRounding && amount !== null ? cashRoundingSatang(amount, totalSatang) : 0;
  const hint = allowRounding ? riderCashHint(amount, totalSatang) : null;
  const short = rounding ? null : cashShortfall(value, totalSatang);
  const key = (text: string, accessibilityLabel: string, onPress: () => void, off = false) => <Pressable key={text} accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled || off} onPress={onPress} style={({ pressed }) => [st.key, (disabled || off) && { opacity: .4 }, pressed && { opacity: .7 }]}><Text style={st.keyText}>{text}</Text></Pressable>;
  return <View style={{ gap: 10 }}>
    <Text style={st.label}>เงินที่รับมา</Text>
    <TextInput accessibilityLabel={label} style={ui.input} editable={!disabled} keyboardType="decimal-pad" value={value} placeholder={bahtText(totalSatang)} onChangeText={text => set(text)} />
    <View style={st.keys}>
      {CASH_NOTES.map(note => key(`+฿${note.toLocaleString('en-US')}`, `รับธนบัตร ${note} บาทเพิ่ม 1 ใบ`, () => set(addCashNote(exact ? '' : value, note))))}
      {key('พอดี', 'รับเงินพอดียอด', () => set(bahtText(totalSatang), true))}
      {key('ล้าง', 'ล้างเงินที่รับมา', () => set(''), value === '')}
    </View>
    {hint && <Text accessibilityRole="alert" style={st.hint}>{hint}</Text>}
    {rounding
      ? <Text accessibilityRole="alert" style={ui.section}>รับจริง {money(amount!)} {rounding > 0 ? 'เกิน' : 'ขาด'}เศษ {money(Math.abs(rounding))} · ไม่ต้องทอน</Text>
      : short !== null
      ? <Text accessibilityRole="alert" style={[ui.section, { color: theme.danger }]}>รับเงินไม่พอ ขาด {money(short)}</Text>
      : <Text style={ui.section}>เงินทอน {amount === null ? '—' : money(amount - totalSatang)}</Text>}
  </View>;
}

const st = StyleSheet.create({
  label: { color: theme.text, fontWeight: '600' },
  hint: { color: theme.warning, fontWeight: '600', lineHeight: 21 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  key: { minHeight: 48, minWidth: 72, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface, alignItems: 'center', justifyContent: 'center' },
  keyText: { color: theme.text, fontSize: 15, fontWeight: '600' },
});
