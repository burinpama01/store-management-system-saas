import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, Text, View } from 'react-native';
import { loadAutoPrint, takeAutoPrint } from './domain/auto-print';
import type { ReceiptPrintState } from './domain/receipt-job';
import { theme } from './theme';

export interface PaidBill { orderId: string; number: string; totalSatang: number; changeSatang: number | null }
const money = (n: number) => `฿${(n / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** หลังรับชำระ: ไม่โหลดใบเสร็จมาแสดง ถามแค่พิมพ์/ไม่พิมพ์ — เปิดพิมพ์อัตโนมัติไว้ = พิมพ์ทันทีแล้วเหลือปุ่มพิมพ์ซ้ำ */
export function PaidPanel({ bill, print, onPrint, onView, onClose }: {
  bill: PaidBill; print?: ReceiptPrintState; onPrint: () => void; onView: () => void; onClose: () => void;
}) {
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadAutoPrint(AsyncStorage).then(on => {
      if (!alive) return;
      // ใช้สิทธิ์ของบิลเสมอ: ปิดอัตโนมัติไว้แล้วเปิดใบเสร็จทีหลังต้องไม่พิมพ์เอง
      const fresh = takeAutoPrint(bill.orderId);
      if (on && fresh) { setAuto(true); onPrint(); }
    });
    return () => { alive = false; };
  }, [bill.orderId]);
  const button = (label: string, onPress: () => void, kind: 'main' | 'line' | 'text', disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={{ flexGrow: 1, flexBasis: 0, minHeight: kind === 'text' ? 48 : 60, paddingHorizontal: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: kind === 'main' ? theme.primary : '#fff', borderWidth: kind === 'line' ? 1.5 : 0, borderColor: theme.borderStrong, opacity: disabled ? 0.5 : 1 }}><Text style={{ color: kind === 'main' ? '#fff' : theme.primary, fontWeight: '800', fontSize: kind === 'text' ? 15 : 18 }}>{label}</Text></Pressable>;
  const asked = auto || !!print;
  return <View style={{ gap: 14 }}>
    <View style={{ alignItems: 'center', gap: 4 }}>
      <Text style={{ color: theme.success, fontSize: 22, fontWeight: '800' }}>✓ รับชำระแล้ว</Text>
      <Text style={{ color: theme.muted, fontSize: 15 }}>บิล {bill.number}</Text>
      <Text style={{ color: theme.text, fontSize: 32, fontWeight: '800' }}>{money(bill.totalSatang)}</Text>
      {bill.changeSatang !== null ? <Text style={{ color: theme.text, fontSize: 24, fontWeight: '700' }}>เงินทอน {money(bill.changeSatang)}</Text> : null}
    </View>
    {print?.message ? <Text accessibilityRole="alert" style={{ textAlign: 'center', lineHeight: 22, color: print.busy || print.ok ? theme.text : theme.danger }}>{print.message}</Text> : null}
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {button(print?.busy ? 'กำลังพิมพ์…' : asked ? 'พิมพ์ซ้ำ' : 'พิมพ์ใบเสร็จ', onPrint, asked ? 'line' : 'main', !!print?.busy)}
      {button(asked ? 'เริ่มบิลใหม่' : 'ไม่พิมพ์', onClose, asked ? 'main' : 'line')}
    </View>
    <View style={{ flexDirection: 'row' }}>{button('ดูใบเสร็จ / QR รับแต้ม / ส่งเป็นรูป', onView, 'text')}</View>
  </View>;
}
