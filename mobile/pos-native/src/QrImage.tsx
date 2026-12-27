import React, { useEffect, useState } from 'react';
import { Image, Text, View, type ImageStyle, type StyleProp } from 'react-native';
import { theme } from './theme';
import { QR_FAILED_ATTEMPTS, qrRetryMs } from './domain/qr-retry';

/** รูป QR ชำระเงิน — เครื่อง RAM น้อยบางครั้งวาดรูปไม่ขึ้น (กรอบว่าง) จึงวาดใหม่เองจนขึ้น และบอกว่ากำลังโหลด */
interface Props { source: { uri: string }; style: StyleProp<ImageStyle>; label: string; /** true = ลองหลายรอบแล้วรูปยังไม่ขึ้น · false = ขึ้นแล้ว */ onFailed?: (failed: boolean) => void }
export function QrImage(props: Props) {
  return <QrFrame key={props.source.uri} {...props} />;
}

function QrFrame({ source, style, label, onFailed }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) { onFailed?.(false); return; }
    if (attempt === QR_FAILED_ATTEMPTS) onFailed?.(true);
    const timer = setTimeout(() => setAttempt(n => n + 1), qrRetryMs(attempt));
    return () => clearTimeout(timer);
  }, [attempt, ready]);
  return <View style={{ alignItems: 'center', alignSelf: 'stretch' }}>
    <Image key={attempt} accessibilityLabel={label} source={source} resizeMode="contain" fadeDuration={0} style={style} onLoad={() => setReady(true)} onError={() => onFailed?.(true)} />
    {/* อยู่ใต้รูป ไม่ทับ QR เผื่อเครื่องไม่แจ้งว่าโหลดเสร็จ */}
    {!ready && attempt > 0 ? <Text style={{ color: theme.muted, marginTop: 6 }}>กำลังโหลด QR…</Text> : null}
  </View>;
}
