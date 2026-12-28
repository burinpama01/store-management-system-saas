import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from './theme';
import { PressScale } from './Motion';
import { forgetMenuImage, useMenuImage } from './menu-image';

export function MenuCard({ name, category, price, imageUrl, width, favorite, available, disabled, onAdd, onFavorite, count = 0, short = false }: {
  /** จอเตี้ย (แท็บเล็ต 7 นิ้วแนวนอน): การ์ดเตี้ยลงให้เห็นหลายแถว */
  short?: boolean;
  count?: number; name: string; category?: string; price: string; width: number; favorite: boolean;
  imageUrl?: string | null; available: boolean; disabled: boolean; onAdd: () => void; onFavorite: () => void;
}) {
  const [failed,setFailed]=useState(false);
  const [direct,setDirect]=useState(false);
  useEffect(()=>{setFailed(false);setDirect(false);},[imageUrl]);
  const cached=useMenuImage(imageUrl);
  const local=cached.local&&!direct; const uri=local?cached.uri:direct?imageUrl:cached.uri;
  const height=short?60:width<135?70:90;
  // Narrow phone cards (3 per row) need tighter padding and type to keep names readable.
  const narrow = short || width < 135;
  return <View style={[styles.card, { width, maxWidth: '100%' }, narrow && { padding: 8, minHeight: 130 }, count > 0 && { borderColor: theme.primary }]}>
    <View style={styles.top}><Text style={styles.category}>{category}</Text><Pressable accessibilityRole="button" accessibilityLabel={`${favorite ? 'ลบ' : 'เพิ่ม'} ${name} ในรายการโปรด`} accessibilityState={{ selected: favorite }} onPress={onFavorite} style={[styles.star, short && { minHeight: 32 }]}><Text style={styles.starText}>{favorite ? '★' : '☆'}</Text></Pressable></View>
    <PressScale accessibilityRole="button" accessibilityLabel={`${name} ${price}`} disabled={disabled || !available} onPress={onAdd} style={({ pressed }) => [styles.add, (disabled || !available) && { opacity: .5 }, short && { minHeight: 60, gap: 4 }, pressed && { backgroundColor: theme.soft }]}>
      {imageUrl&&!failed&&(uri?<Image source={local?{uri}:{uri,cache:'force-cache'}} fadeDuration={0} accessibilityLabel={`รูป ${name}`} resizeMode="cover" onError={()=>{if(local){forgetMenuImage(imageUrl);setDirect(true);}else setFailed(true);}} style={{width:'100%',height,borderRadius:10}}/>:<View style={{width:'100%',height,borderRadius:10,backgroundColor:theme.soft}}/>)}<Text style={[styles.name, narrow && { fontSize: 15, lineHeight: 21 }]} numberOfLines={short ? 2 : 3}>{name}</Text><View style={styles.bottom}><Text style={[styles.price, narrow && { fontSize: 15 }]}>{price}</Text><Text style={styles.plus}>＋</Text></View>{!available && <Text style={styles.category}>ไม่พร้อมขาย</Text>}
    </PressScale>
    {count > 0 ? <View pointerEvents="none" accessibilityLabel={`ในบิล ${count} ชิ้น`} style={styles.count}><Text style={styles.countText}>{count > 99 ? '99+' : count}</Text></View> : null}
  </View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: 16, padding: 12, minHeight: 150 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  category: { fontSize: 12, color: theme.muted, flexShrink: 1 },
  star: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  starText: { color: theme.strong, fontSize: 24 },
  add: { minHeight: 90, borderRadius: 10, justifyContent: 'space-between', gap: 10 },
  name: { fontSize: 18, lineHeight: 26, fontWeight: '600', color: theme.text },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, flexWrap: 'wrap' },
  price: { fontSize: 17, color: theme.strong, fontWeight: '700' },
  count: { position: 'absolute', top: -6, left: -6, minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 6, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  countText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  plus: { color: theme.strong, backgroundColor: theme.soft, fontSize: 24, borderRadius: 8, paddingHorizontal: 6 },
});
