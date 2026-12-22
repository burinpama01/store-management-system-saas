import React from 'react';
import { Image, View } from 'react-native';
import { logoCrop } from './domain/logo-crop';

/** ตัวโลโก้ StoreOS ไม่มีขอบขาวรอบนอก — ใช้ทุกที่ที่ต้องแสดงโลโก้ขนาดเล็ก */
export function LogoMark({ height }: { height: number }) {
  const crop = logoCrop(height);
  return <View style={{ width: crop.width, height, overflow: 'hidden', borderRadius: height * 0.15, backgroundColor: '#fff' }}><Image accessibilityLabel="โลโก้ StoreOS" source={require('../assets/storeos-logo.png')} style={[{ position: 'absolute' }, crop.image]} resizeMode="contain" /></View>;
}
