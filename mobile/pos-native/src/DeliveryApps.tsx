import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import type { NativeDeliveryApp } from '../../../src/modules/native-pos/contracts';
import { theme } from './theme';

type Props = { apps: NativeDeliveryApp[]; selectedId: string | null; disabled: boolean; toggle: (app: NativeDeliveryApp) => void };

/** ปุ่มแอปเดลิเวอรี: แตะครั้งเดียวหักค่า GP แตะซ้ำ = ยกเลิก */
export function DeliveryApps({ apps, selectedId, disabled, toggle }: Props) {
  if (!apps.length) return null;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
    {apps.map(app => {
      const on = app.id === selectedId;
      return <Pressable key={app.id} accessibilityRole="button" accessibilityState={{ selected: on, disabled }} accessibilityLabel={`${app.name} หักค่า GP ${app.gpPercent} เปอร์เซ็นต์`} disabled={disabled} onPress={() => toggle(app)} style={({ pressed }) => [s.chip, on && s.on, disabled && { opacity: .45 }, pressed && { opacity: .7 }]}>
        <Text style={[s.text, on && { color: '#fff' }]}>{app.name} -{app.gpPercent}%</Text>
      </Pressable>;
    })}
  </ScrollView>;
}

const s = StyleSheet.create({
  chip: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface, justifyContent: 'center' },
  on: { backgroundColor: theme.primary, borderColor: theme.primary },
  text: { color: theme.text, fontSize: 15, fontWeight: '700' },
});
