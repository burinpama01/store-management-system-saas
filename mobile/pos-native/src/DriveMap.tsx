import React from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { formatDistanceTh, type DriveRoute, type Fix, type LatLng } from './domain/drive';

/**
 * ส่วนแผนที่ของโหมดขับ — แพลตฟอร์มที่ไม่มีแผนที่ในแอปแสดงรายการขั้นตอนแทน · iOS ใช้ DriveMap.ios.tsx (Apple Maps ไม่ต้องมี key)
 * Android: react-native-maps ใช้ Google Maps SDK ซึ่งต้องมี API key (ไม่มี key = แอปปิดตัวตอนเปิดแผนที่) จึงใช้รายการขั้นตอน + ปุ่มเปิด Google Maps ไปก่อน
 */
export type DriveMapProps = { line: LatLng[]; dest: LatLng | null; fix: Fix | null; heading: number | null; follow: boolean; onUserPan: () => void; route: DriveRoute | null; step: number };

export function DriveMap({ route, step }: DriveMapProps) {
  return <ScrollView style={{ flex: 1, backgroundColor: '#292524' }} contentContainerStyle={{ padding: 16, gap: 8 }}>
    <Text style={{ color: '#d6d3d1', fontSize: 13 }}>{Platform.OS === 'android' ? 'ทำตามขั้นตอนด้านล่าง หรือกดเปิด Google Maps เพื่อดูแผนที่' : 'แผนที่ใช้ได้ในแอป iPhone/iPad — ทำตามขั้นตอนด้านล่าง หรือกดเปิด Google Maps'}</Text>
    {(route?.steps ?? []).map((item, index) => <View key={index} style={{ borderRadius: 10, padding: 10, backgroundColor: index === step ? '#047857' : '#44403c' }}>
      <Text style={{ color: '#fff', fontSize: 14 }}>{item.instruction} · {formatDistanceTh(item.distanceM)}</Text>
    </View>)}
  </ScrollView>;
}
