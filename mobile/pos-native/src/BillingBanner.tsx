import React from 'react';
import { Pressable, Text, View } from 'react-native';
import type { BillingText } from './domain/billing';
import { theme } from './theme';

/** Plan notice: red when the plan lapsed (nothing can be saved), amber as an advance warning. */
export function BillingBanner({ text, onRetry, disabled }: { text: BillingText | null; onRetry?: () => void; disabled?: boolean }) {
  if (!text) return null;
  const block = text.tone === 'block';
  return <View accessibilityRole="alert" style={{ backgroundColor: block ? '#FEF2F2' : '#FFFBEB', borderColor: block ? '#FCA5A5' : '#FCD34D', borderWidth: 1, borderRadius: 12, padding: 14, gap: 4, marginHorizontal: 16, marginVertical: 8 }}>
    <Text style={{ color: block ? theme.danger : '#92400E', fontWeight: '700', fontSize: 15 }}>{text.title}</Text>
    <Text style={{ color: block ? theme.danger : '#92400E', fontSize: 13, lineHeight: 20 }}>{text.body}</Text>
    {block && onRetry ? <Pressable accessibilityRole="button" accessibilityLabel="ตรวจสอบแพ็กเกจอีกครั้ง" disabled={disabled} onPress={onRetry} style={{ alignSelf: 'flex-start', marginTop: 6, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#fff', opacity: disabled ? .5 : 1 }}><Text style={{ color: theme.danger, fontWeight: '700' }}>ลองอีกครั้ง</Text></Pressable> : null}
  </View>;
}
