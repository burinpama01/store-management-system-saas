import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeOnlineOrder } from '../../../src/modules/native-pos/parity-contracts';
import { fulfillmentBadge, paymentText } from './domain/online-order-card';
import { Btn, money, ui } from './ParityUi';
import { theme } from './theme';

type Props = { order: NativeOnlineOrder; waiting: number; busy: boolean; error: string | null; onAccept: () => void; onOpen: () => void; onLater: () => void };
const when = (value: string) => new Date(value).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });

/** ออเดอร์ออนไลน์ใหม่เด้งเป็นการ์ดกลางจอ (เหมือน POS บนเว็บ) */
export function OnlineOrderCard({ order, waiting, busy, error, onAccept, onOpen, onLater }: Props) {
  const badge = fulfillmentBadge(order.fulfillment);
  return <View accessibilityViewIsModal style={st.scrim}><View style={st.card}>
    <View accessibilityRole="header" accessibilityLabel={`ออเดอร์ออนไลน์ใหม่ ${badge.label}`} style={[st.badge, { backgroundColor: badge.background }]}><Text style={st.badgeText}>{badge.icon} {badge.label}</Text></View>
    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 18, gap: 10 }}>
      <View style={ui.rowBetween}><Text style={ui.title}>ออเดอร์ใหม่ {order.code}</Text>{waiting > 1 && <Text style={ui.chip}>รอรับ {waiting} ใบ</Text>}</View>
      <Text style={[ui.bold, { color: order.paymentMethod === 'cod' ? theme.warning : theme.success }]}>{paymentText(order, money(order.totalSatang))}</Text>
      {order.pickupAt ? <Text style={ui.bold}>นัดรับ {when(order.pickupAt)}</Text> : null}
      {order.items.map((item, index) => <View key={index} style={{ flexDirection: 'row', gap: 10 }}><Text style={ui.bold}>{item.quantity}×</Text><Text style={[ui.text, { flex: 1 }]}>{item.name}{item.detail ? ` · ${item.detail}` : ''}</Text><Text style={ui.text}>{money(item.totalSatang)}</Text></View>)}
      {order.note ? <Text style={ui.notice}>หมายเหตุ: {order.note}</Text> : null}
      <Text style={ui.text}>{order.customerName} · {order.customerPhone}</Text>
      {order.fulfillment === 'delivery' && order.address ? <Text style={ui.muted}>ส่งที่ {order.address}{order.addressNote ? ` (${order.addressNote})` : ''}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={ui.error}>{error}</Text> : null}
    </ScrollView>
    <View style={st.actions}><Btn label={busy ? 'กำลังรับ…' : 'รับออเดอร์ + พิมพ์ตั๋วครัว'} disabled={busy} onPress={onAccept} /><View style={{ flexDirection: 'row', gap: 10 }}><View style={{ flex: 1 }}><Btn secondary label="ดูทั้งหมด" disabled={busy} onPress={onOpen} /></View><View style={{ flex: 1 }}><Btn secondary label="ไว้ทีหลัง" disabled={busy} onPress={onLater} /></View></View></View>
  </View></View>;
}

const st = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, zIndex: 20, elevation: 20, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(52,43,36,.45)' },
  card: { width: '100%', maxWidth: 480, maxHeight: '100%', borderRadius: 18, overflow: 'hidden', backgroundColor: theme.surface },
  badge: { paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center' }, badgeText: { color: '#fff', fontSize: 26, fontWeight: '800' },
  actions: { padding: 18, paddingTop: 10, gap: 10, borderTopWidth: 1, borderColor: theme.border },
});
