import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { BillSummary as Summary } from './domain/discount';
import { theme } from './theme';

const money = (n: number) => `฿${(n / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * ยอดสรุปท้ายบิลแบบเว็บ วางติดกับยอดสุทธิ: ยอดรวม → ส่วนลดท้ายบิล → คูปอง → ยอดสุทธิ (ตัวใหญ่)
 * แสดงบรรทัดส่วนลด/คูปองเฉพาะเมื่อมี เพื่อให้เห็นชัดว่าบิลนี้ลดไปเท่าไหร่
 */
export function BillSummary({ summary, totalLabel = 'ยอดสุทธิ', discountLabel = 'ส่วนลดท้ายบิล', large = false }: { summary: Summary; totalLabel?: string; discountLabel?: string; large?: boolean }) {
  const hasDiscount = summary.manualDiscountSatang > 0 || !!summary.couponCode;
  return <View style={s.box}>
    {hasDiscount ? <View style={s.row}><Text style={s.label}>ยอดรวม</Text><Text style={s.value}>{money(summary.subtotalSatang)}</Text></View> : null}
    {summary.manualDiscountSatang > 0 ? <View style={s.row}><Text style={s.discount}>{discountLabel}</Text><Text style={s.discount}>-{money(summary.manualDiscountSatang)}</Text></View> : null}
    {summary.couponCode ? <View style={s.row}><Text style={s.discount}>คูปอง {summary.couponCode}</Text><Text style={s.discount}>{summary.couponDiscountSatang === null ? 'ตรวจตอนรับชำระ' : `-${money(summary.couponDiscountSatang)}`}</Text></View> : null}
    <View style={[s.row, hasDiscount && s.totalRow]}>
      <Text style={s.totalLabel}>{totalLabel}</Text>
      <Text accessibilityLabel={`${totalLabel} ${money(summary.totalSatang)}`} style={[s.total, large && s.totalLarge]}>{money(summary.totalSatang)}</Text>
    </View>
  </View>;
}

const s = StyleSheet.create({
  box: { gap: 6, alignSelf: 'stretch' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  label: { color: theme.muted, fontSize: 15 },
  value: { color: theme.text, fontSize: 15 },
  discount: { color: theme.success, fontSize: 16, fontWeight: '700' },
  totalRow: { borderTopWidth: 1, borderColor: theme.border, paddingTop: 8, marginTop: 2 },
  totalLabel: { color: theme.text, fontSize: 16, fontWeight: '700' },
  total: { color: theme.text, fontSize: 25, fontWeight: '700' },
  totalLarge: { fontSize: 34, color: theme.strong },
});
