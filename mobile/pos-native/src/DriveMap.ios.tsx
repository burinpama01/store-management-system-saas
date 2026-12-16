import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import type { DriveMapProps } from './DriveMap';

export type { DriveMapProps } from './DriveMap';

/**
 * แผนที่โหมดขับบน Apple Maps (ไม่ต้องมี key) — เส้นทางจาก OpenRouteService
 * ตามตัว + หมุนตามทิศขณะ follow · ลากแผนที่ = เลิกตาม (กด "กลับมาตาม" ที่หน้าโหมดขับ)
 */
export function DriveMap({ line, dest, fix, heading, follow, onUserPan }: DriveMapProps) {
  const map = useRef<MapView>(null);
  const start = dest ?? line[0] ?? { lat: 13.7563, lng: 100.5018 };

  useEffect(() => {
    if (!follow || !fix) return;
    map.current?.animateCamera({ center: { latitude: fix.lat, longitude: fix.lng }, heading: heading ?? 0, pitch: 45, altitude: 450 }, { duration: 600 });
  }, [fix, heading, follow]);

  return <View style={{ flex: 1 }}>
    <MapView
      ref={map}
      style={StyleSheet.absoluteFill}
      initialCamera={{ center: { latitude: start.lat, longitude: start.lng }, heading: 0, pitch: 0, altitude: 1500 }}
      showsUserLocation
      showsCompass={false}
      showsPointsOfInterests={false}
      pitchEnabled
      rotateEnabled
      onPanDrag={onUserPan}
    >
      {line.length > 1 && <Polyline coordinates={line.map(p => ({ latitude: p.lat, longitude: p.lng }))} strokeColor="#2563eb" strokeWidth={7} />}
      {dest && <Marker coordinate={{ latitude: dest.lat, longitude: dest.lng }} title="จุดส่ง" pinColor="#ea580c" />}
    </MapView>
    <Text style={styles.credit}>เส้นทาง © openrouteservice.org · © OpenStreetMap contributors</Text>
  </View>;
}

const styles = StyleSheet.create({
  credit: { position: 'absolute', left: 8, bottom: 28, fontSize: 10, color: '#1c1917', backgroundColor: 'rgba(255,255,255,.75)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
});
