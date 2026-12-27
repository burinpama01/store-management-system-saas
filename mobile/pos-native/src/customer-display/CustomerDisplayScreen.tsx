import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { QrImage } from '../QrImage';
import { theme } from '../theme';
import { markDisplayRendered, useDisplayState, type DisplayAds } from './store';
import { displayImageSlides } from '../domain/customer-display';

const baht = (n: number) => `฿${n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Customer-facing screen. Rendered in its own React root ("CustomerDisplay") on the second display;
 * reads the bill the POS screen publishes. Layout adapts to landscape (side-by-side) or portrait.
 */
export function CustomerDisplayScreen() {
  const { snapshot, storeName, demo, ads } = useDisplayState();
  // ขนาดของจอที่สองเอง (useWindowDimensions คืนขนาดหน้าต่างหลักของแอป)
  const [size, setSize] = useState({ width: 1280, height: 800 });
  const { width, height } = size;
  const measure = (e: LayoutChangeEvent) => { const { width: w, height: h } = e.nativeEvent.layout; if (w && h) markDisplayRendered(); if (w && h && (w !== width || h !== height)) setSize({ width: w, height: h }); };
  const wide = width >= height;
  const status = snapshot?.status ?? 'idle';
  const scale = Math.max(0.7, Math.min(1.6, Math.min(width, height) / 600));

  if (status === 'idle' || !snapshot) {
    const welcome = <View style={[s.fill, s.center, { backgroundColor: theme.soft }]}>
      <Text style={[s.brand, { fontSize: 30 * scale }]}>{storeName || 'StoreOS'}</Text>
      <Text style={[s.welcome, { fontSize: 46 * scale }]}>ยินดีต้อนรับ</Text>
      <Text style={[s.muted, { fontSize: 18 * scale }]}>{demo ? 'โหมดสาธิต' : 'ขอบคุณที่อุดหนุนค่ะ'}</Text>
    </View>;
    return <View onLayout={measure} style={s.fill}>{displayImageSlides(ads).length ? <AdSlideshow ads={ads!} fallback={welcome} /> : welcome}</View>;
  }

  if (status === 'paid') {
    return <View onLayout={measure} style={[s.fill, s.center, { backgroundColor: '#eaf5ef' }]}>
      <Text style={{ fontSize: 90 * scale, color: theme.success }}>✓</Text>
      <Text style={[s.welcome, { fontSize: 44 * scale, color: theme.success }]}>ชำระเงินเรียบร้อย</Text>
      <Text style={[s.muted, { fontSize: 20 * scale }]}>ขอบคุณค่ะ · {storeName}</Text>
    </View>;
  }

  const qr = status === 'checkout' ? snapshot.payment?.imageUri : undefined;
  const items = <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 12 }}>
    {snapshot.items.map((item, i) => <View key={`${item.name}|${item.options.join("|")}|${i}`} style={s.line}>
      <View style={{ flex: 1 }}>
        <Text style={[s.name, { fontSize: 22 * scale }]}>{item.name}</Text>
        {item.options.length ? <Text style={[s.muted, { fontSize: 16 * scale }]}>{item.options.join(' · ')}</Text> : null}
      </View>
      <Text style={[s.qty, { fontSize: 20 * scale }]}>×{item.quantity}</Text>
      <Text style={[s.price, { fontSize: 22 * scale }]}>{baht(item.totalPrice)}</Text>
    </View>)}
  </ScrollView>;
  const summary = <View style={[s.summary, wide ? { width: Math.min(460, width * 0.38) } : null]}>
    {snapshot.discount > 0 ? <View style={s.row}><Text style={[s.muted, { fontSize: 18 * scale }]}>ส่วนลด</Text><Text style={[s.muted, { fontSize: 18 * scale }]}>-{baht(snapshot.discount)}</Text></View> : null}
    <Text style={[s.muted, { fontSize: 20 * scale }]}>{status === 'checkout' ? 'ยอดที่ต้องชำระ' : 'ยอดรวม'}</Text>
    <Text style={[s.total, { fontSize: 56 * scale }]}>{baht(snapshot.total)}</Text>
    {qr ? <View style={{ alignItems: 'center', gap: 8 }}>
      <QrImage label="QR พร้อมเพย์" source={{ uri: qr }} style={{ width: 230 * scale, height: 230 * scale }} />
      <Text style={[s.muted, { fontSize: 18 * scale }]}>สแกนจ่ายด้วยแอปธนาคาร</Text>
    </View> : status === 'checkout' ? <Text style={[s.muted, { fontSize: 18 * scale }]}>กรุณาชำระเงินที่แคชเชียร์</Text> : null}
  </View>;

  return <View onLayout={measure} style={[s.fill, { backgroundColor: theme.background, padding: 24 * scale }]}>
    <View style={s.header}>
      <View style={{ flex: 1 }}>
        <Text style={[s.brand, { fontSize: 24 * scale }]}>{storeName}</Text>
        {snapshot.customerName ? <Text numberOfLines={1} style={[s.name, { fontSize: 20 * scale }]}>คุณ {snapshot.customerName}</Text> : null}
      </View>
      <Text style={[s.muted, { fontSize: 18 * scale }]}>{snapshot.items.reduce((n, item) => n + item.quantity, 0)} รายการ</Text>
    </View>
    <View style={[s.fill, { flexDirection: wide ? 'row' : 'column', gap: 24 * scale }]}>
      <View style={[s.card, { flex: 1 }]}>{items}</View>
      {summary}
    </View>
  </View>;
}

/** โฆษณาเต็มจอตอนว่าง (รูปภาพ) — วนตามเวลาที่ร้านตั้ง; รูปโหลดไม่ขึ้นข้ามไปรูปถัดไป ไม่เหลือเลย = หน้าต้อนรับ */
function AdSlideshow({ ads, fallback }: { ads: DisplayAds; fallback: React.ReactElement }) {
  const slides = displayImageSlides(ads);
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  // พื้นที่แนวตั้ง (มือถือ/แท็บเล็ตตั้ง): แสดงรูปทั้งภาพ ไม่ให้ขอบ/QR ในโปสเตอร์ถูกตัด — เหมือนเว็บที่จอแคบ
  // วัดจากพื้นที่ของตัวเอง (ไม่ใช้ useWindowDimensions เพราะบนจอที่สองจะได้ขนาดหน้าต่างหลัก)
  const [portrait, setPortrait] = useState(false);
  const measure = (e: LayoutChangeEvent) => { const { width, height } = e.nativeEvent.layout; setPortrait(height > width); };
  const usable = slides.filter(slide => !broken.has(slide.id));
  const slide = usable.length ? usable[index % usable.length] : null;
  useEffect(() => {
    if (usable.length < 2) return;
    const timer = setTimeout(() => setIndex(i => i + 1), Math.max(1, ads.intervalSeconds) * 1000);
    return () => clearTimeout(timer);
  }, [index, usable.length, ads.intervalSeconds]);
  // โหลดไม่ขึ้นสักรูป = แสดงหน้าต้อนรับ ไม่ปล่อยจอว่าง แล้วลองโหลดใหม่ทุก 1 นาที
  const allBroken = !slide;
  useEffect(() => { if (!allBroken) return; const timer = setTimeout(() => setBroken(new Set()), 60_000); return () => clearTimeout(timer); }, [allBroken]);
  if (!slide) return fallback;
  return <View onLayout={measure} style={[s.fill, { backgroundColor: '#000' }]}><Image key={slide.id} accessibilityLabel="โฆษณาร้าน" source={{ uri: slide.url }} resizeMode={slide.fit === 'contain' || portrait ? 'contain' : 'cover'} style={[s.fill, { backgroundColor: '#000' }]} onError={() => setBroken(prev => new Set(prev).add(slide.id))} /></View>;
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  brand: { color: theme.strong, fontWeight: '800' },
  welcome: { color: theme.text, fontWeight: '700' },
  muted: { color: theme.muted },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  card: { backgroundColor: theme.surface, borderRadius: 20, borderWidth: 1, borderColor: theme.border, padding: 20 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.border },
  name: { color: theme.text, fontWeight: '600' },
  qty: { color: theme.muted, minWidth: 48, textAlign: 'right' },
  price: { color: theme.text, fontWeight: '700', minWidth: 120, textAlign: 'right' },
  summary: { backgroundColor: theme.soft, borderRadius: 20, padding: 24, gap: 10, justifyContent: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  total: { color: theme.strong, fontWeight: '800' },
});
