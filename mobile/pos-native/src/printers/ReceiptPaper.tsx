import React, { forwardRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import type { NativeOrderDetail } from '../../../../src/modules/native-pos/workflow-contracts';
import type { NativeReceiptHeader } from '../../../../src/modules/native-pos/parity-contracts';
import { receiptLogoSize } from '../domain/receipt-logo';
import { receiptLineView } from '../domain/receipt-lines';

/** ผลเดียวกับ toLocaleString('th-TH') แต่ไม่สร้างตัวจัดรูปแบบใหม่ทุกช่อง (ช้าบนเครื่อง POS) */
export const paperMoney = (n: number) => { const [whole, part] = (Math.abs(n) / 100).toFixed(2).split('.'); return `฿${n < 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${part}`; };
const money = paperMoney;
/**
 * Vertical room per paper line. Build 29 printed lines touching even with lineHeight 1.7, so the
 * paper no longer relies on lineHeight alone: every line also sits in a padded box (layout space is
 * always kept), and text ignores the phone's text-size setting so glyphs match the measured layout.
 */
// 1.5 + padding 0.3 บน/ล่าง ≈ 2.1 เท่าของตัวอักษรต่อบรรทัด: ห่างพอสำหรับสระบน/ล่าง แต่ใบไม่ยาวเกินจำเป็น
const LH = 1.5;
/** Padding above and below one line of paper text, in dots (= points on the paper view). */
export const linePad = (size: number) => Math.round(size * 0.3);
/** Paper text: black, fixed size (no Dynamic Type), padded so stacked Thai marks never meet the next line. */
function P({ size, style, children }: { size: number; style?: object; children: React.ReactNode }) {
  return <Text allowFontScaling={false} style={{ color: '#000', fontSize: size, lineHeight: size * LH, paddingVertical: linePad(size), ...style }}>{children}</Text>;
}
/** แต้มทศนิยมได้ 2 ตำแหน่ง (เหมือน pointsStr ของใบเสร็จเว็บ) */
const points = (n: number) => n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
const METHOD: Record<string, string> = { cash: 'เงินสด', bank_transfer: 'โอนธนาคาร', beam: 'Beam QR', promptpay: 'พร้อมเพย์', card: 'บัตร' };

export interface ReceiptPaperProps {
  order: NativeOrderDetail; storeName: string; dots: number;
  /** Store logo, address, phone and header/footer text from the store's receipt settings (as on the web). */
  header?: NativeReceiptHeader | null;
  claim?: { points: number; expiresAt: string; imageUri: string } | null;
  onQrLoad?: () => void;
  /** Called once the logo has loaded or failed, so printing waits for it. */
  onLogoLoad?: () => void;
}


/**
 * Black-on-white receipt laid out at the printer's dot width. It is captured as an
 * image and rasterised, so it must use only black text on white with no theme colours.
 */
export const ReceiptPaper = forwardRef<View, ReceiptPaperProps>(function ReceiptPaper({ order, storeName, dots, header, claim, onQrLoad, onLogoLoad }, ref) {
  const [logo, setLogo] = useState<{ width: number; height: number } | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const big = dots >= 576 ? 30 : 26; const body = dots >= 576 ? 24 : 20; const small = dots >= 576 ? 20 : 17;
  const row = (left: string, right: string, size = body, bold = false) => <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
    <P size={size} style={{ fontWeight: bold ? '700' : '400', flexShrink: 1 }}>{left}</P>
    <P size={size} style={{ fontWeight: bold ? '700' : '400' }}>{right}</P>
  </View>;
  const centered = (text: string, size: number, key?: string) => <P key={key} size={size} style={{ textAlign: 'center' }}>{text}</P>;
  const t = (text: string, size: number, extra: object = {}) => <P size={size} style={extra}>{text}</P>;
  /** Item row: name | ×qty | price — qty in its own column like café receipts. */
  const item = (name: string, qty: string, price: string, size: number, indent = 0) => <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingLeft: indent }}>
    <View style={{ flex: 1 }}>{t(name, size)}</View>
    <View style={{ width: size * 2.2, alignItems: 'flex-end' }}>{t(qty, size)}</View>
    <View style={{ width: size * 4.6, alignItems: 'flex-end' }}>{t(price, size)}</View>
  </View>;
  const rule = <View style={{ borderBottomWidth: 2, borderColor: '#000', borderStyle: 'dashed', marginVertical: 10 }} />;
  const logoUri = header?.logoUrl && !logoFailed ? header.logoUrl : null;
  const huge = dots >= 576 ? 44 : 38;
  return <View ref={ref} collapsable={false} style={{ width: dots, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 16 }}>
    {/* Queue = this order's number of the day, largest text so the customer can wait for the call. */}
    {order.queueNumber ? <P size={huge} style={{ lineHeight: huge * 1.3, fontWeight: '800', textAlign: 'center', marginBottom: 6 }}>คิวที่ {order.queueNumber}</P> : null}
    {logoUri ? <View style={{ alignItems: 'center', marginBottom: 8 }}>
      <Image accessibilityLabel="โลโก้ร้าน" source={{ uri: logoUri }} resizeMode="contain" style={receiptLogoSize(dots, logo)}
        onLoad={event => { const source = event.nativeEvent?.source; if (source?.width && source?.height) setLogo({ width: source.width, height: source.height }); onLogoLoad?.(); }}
        onError={() => { setLogoFailed(true); onLogoLoad?.(); }} />
    </View> : null}
    <P size={big} style={{ fontWeight: '700', textAlign: 'center' }}>{header?.storeName || storeName}</P>
    {header?.lines.map((line, i) => centered(line, small, `h${i}`))}
    {centered('ใบเสร็จรับเงิน', small)}
    {rule}
    {row(`บิล ${order.number}`, new Date(order.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }), small)}
    {order.cashierName || order.tableNumber ? row(order.cashierName ? `แคชเชียร์: ${order.cashierName}` : '', order.tableNumber ? `โต๊ะ ${order.tableNumber}` : '', small, !!order.tableNumber) : null}
    {rule}
    {order.lines.map(line => { const view = receiptLineView(line); return <View key={line.key}>
      {item(view.name, `${view.quantity}`, money(view.priceSatang), body)}
      {view.choices.map((choice, i) => <React.Fragment key={i}>{item(`- ${choice.name}`, '', money(choice.priceSatang), small, 12)}</React.Fragment>)}
      {view.label ? <P size={small} style={{ paddingLeft: 12 }}>{view.label}</P> : null}
      {line.note ? <P size={small} style={{ paddingLeft: 12 }}>หมายเหตุ: {line.note}</P> : null}
    </View>; })}
    {rule}
    {row('รวมสินค้า', money(order.subtotalSatang))}
    {order.discountSatang ? row('ส่วนลด', `-${money(order.discountSatang)}`) : null}
    {row('ยอดสุทธิ', money(order.totalSatang), big, true)}
    {order.payments.map((p, i) => <View key={i}>
      {row(METHOD[p.method] ?? p.method, money(p.amountSatang))}
      {/* Received and change are what the customer checks at the counter: print them large. */}
      {p.receivedSatang !== undefined ? <>{row('รับเงิน', money(p.receivedSatang), big, true)}{row('เงินทอน', money(p.changeSatang ?? 0), big, true)}</> : null}
    </View>)}
    {/* บิลผูกลูกค้า: แต้มที่ได้ + คงเหลือ และภารกิจสะสม — ตำแหน่ง/ข้อความเดียวกับใบเสร็จเว็บ */}
    {order.loyalty ? <>{rule}<P size={body} style={{ fontWeight: '700', textAlign: 'center' }}>สะสมแต้ม</P>
      {row('แต้มที่ได้รับ', `+${points(order.loyalty.pointsEarned)}`, body, true)}
      {order.loyalty.pointsBalance !== undefined ? row('แต้มคงเหลือ', points(order.loyalty.pointsBalance)) : null}</> : null}
    {order.missions?.length ? <>{rule}<P size={body} style={{ fontWeight: '700', textAlign: 'center' }}>ภารกิจสะสม</P>
      {order.missions.map((mission, i) => <View key={`m${i}`}>{row(mission.name, mission.progress, small)}<P size={small} style={{ fontWeight: '700', textAlign: 'center' }}>{mission.note}</P></View>)}</> : null}
    {order.vat ? <>{rule}{row('มูลค่าสินค้าก่อน VAT', money(order.vat.beforeVatSatang), small)}{row(`VAT ${order.vat.ratePercent}% (รวมในราคา)`, money(order.vat.vatSatang), small)}{centered('ราคารวมภาษีมูลค่าเพิ่มแล้ว', small)}</> : null}
    {claim ? <View style={{ alignItems: 'center', marginTop: 12, gap: 6 }}>
      {rule}
      <P size={body} style={{ fontWeight: '700', textAlign: 'center' }}>สแกนรับ {claim.points} แต้ม</P>
      <Image source={{ uri: claim.imageUri }} onLoad={onQrLoad} onError={onQrLoad} resizeMode="contain" style={{ width: Math.min(dots - 48, 300), height: Math.min(dots - 48, 300) }} />
      <P size={small} style={{ textAlign: 'center' }}>ใช้ได้ถึง {new Date(claim.expiresAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}</P>
    </View> : null}
    <View style={{ marginTop: 14 }}>{centered(header?.footerText || 'ขอบคุณที่ใช้บริการ', small)}</View>
    {/* Every receipt printed from the app carries the StoreOS credit. */}
    <P size={small - 3} style={{ textAlign: 'center', marginTop: 10 }}>Powered by StoreOS</P>
  </View>;
});
