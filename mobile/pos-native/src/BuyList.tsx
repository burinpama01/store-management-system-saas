import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { NativeBuyBought, NativeBuyItem, NativeBuyList, NativeBuySaved, NativeBuySubmit } from '../../../src/modules/native-pos/ops-contracts';
import { BUY_PAYS, boughtText, buyAlert, buyDetail, buyNeedsPhoto, buyTitle, buyTotalSatang, buyUnits, newBuyDraft, prepareBuy, type BuyDraft, type BuyPay } from './domain/buy';
import { MAX_FINANCE_PHOTOS } from './domain/finance';
import { Btn, money, ui } from './ParityUi';
import { pickReceiptPhoto, type ReceiptPhoto } from './receipt-photo';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Photo = ReceiptPhoto & { id: string };
type Props = { list: NativeBuyList; items: NativeBuyItem[]; bought: NativeBuyBought[]; request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void>; reload: () => Promise<void> };
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/** ของที่ต้องออกไปซื้อใกล้ร้าน — ติ๊กหลายอย่างพร้อมกันได้ บันทึกครั้งเดียวเป็นบิลซื้อใบเดียว · ไม่ขวางการส่งเช็กลิสต์หรือลงเวลาออก */
export function BuyList({ list, items, bought, request, busy, perform, reload }: Props) {
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [drafts, setDrafts] = useState<Record<string, BuyDraft>>({});
  const [pay, setPay] = useState<BuyPay>('cash'); const [shop, setShop] = useState(''); const [handwritten, setHandwritten] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]); const uploaded = useRef(new Map<string, string>());
  // เลขคำขอผูกกับสิ่งที่จะส่ง: กดซ้ำหลังเน็ตหลุดได้บิลเดิม แก้ข้อมูลแล้วเป็นคำขอใหม่
  const sent = useRef<{ key: string; id: string } | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const picked = items.filter(item => drafts[item.itemId]);
  const total = buyTotalSatang(picked.map(item => drafts[item.itemId]!)); const needsPhoto = buyNeedsPhoto(list, handwritten, total);
  const edit = (id: string, patch: Partial<BuyDraft>) => { setMessage(null); setDrafts(all => ({ ...all, [id]: { ...all[id]!, ...patch } })); };
  const toggle = (item: NativeBuyItem) => { setMessage(null); setDrafts(all => (all[item.itemId] ? Object.fromEntries(Object.entries(all).filter(([id]) => id !== item.itemId)) : { ...all, [item.itemId]: newBuyDraft(item) })); };
  const addPhoto = () => Alert.alert('รูปใบเสร็จ', undefined, [{ text: 'ยกเลิก', style: 'cancel' }, ...(['library', 'camera'] as const).map(source => ({
    text: source === 'camera' ? 'ถ่ายรูป' : 'เลือกจากคลังรูป',
    onPress: () => void perform(async () => {
      try { const photo = await pickReceiptPhoto(source, 'bill'); if (photo && alive.current) { setMessage(null); setPhotos(all => [...all, { ...photo, id: Crypto.randomUUID() }]); } }
      catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
    }),
  }))]);
  const upload = async (photo: Photo) => {
    const done = uploaded.current.get(photo.id); if (done) return done;
    const { imageId } = await request<{ imageId: string }>('ops-buy-photo', { imageBase64: photo.base64 }); uploaded.current.set(photo.id, imageId); return imageId;
  };

  const save = (confirmedWarnings: string[] = []) => {
    const ready = prepareBuy(items, drafts, photos.length, needsPhoto);
    if ('error' in ready) { setMessage({ text: ready.error, error: true }); return; }
    void perform(async () => {
      setMessage(null);
      try {
        const imageIds: string[] = []; for (const photo of photos) imageIds.push(await upload(photo));
        const content = { pay, handwritten, shop: shop.trim(), imageIds, lines: ready.lines }; const key = JSON.stringify(content);
        if (sent.current?.key !== key) sent.current = { key, id: Crypto.randomUUID() };
        const result = await request<NativeBuySaved>('ops-buy-submit', { ...content, requestId: sent.current.id, confirmedWarnings } satisfies NativeBuySubmit);
        if (!alive.current) return;
        if (result.status === null) { Alert.alert('ตรวจอีกครั้งก่อนบันทึก', result.warnings.join('\n'), [{ text: 'กลับไปแก้', style: 'cancel' }, { text: 'ถูกต้อง บันทึกเลย', onPress: () => save(result.warnings) }]); return; }
        setDrafts({}); setPhotos([]); setShop(''); setHandwritten(false); sent.current = null; uploaded.current.clear();
        setMessage({ text: result.status === 'posted' ? 'บันทึกแล้ว ยอดเข้าสต็อกแล้ว' : 'บันทึกแล้ว รอผู้จัดการอนุมัติบิล', error: false });
      } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
      await reload().catch(() => undefined);
    });
  };

  return <View style={[ui.card, st.box]}>
    <Text accessibilityRole="header" style={ui.section}>{items.length ? `ออกไปซื้อ ${items.length} อย่าง` : 'ซื้อครบแล้ว'}</Text>
    {message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>}
    {items.map(item => {
      const draft = drafts[item.itemId]; const alert = buyAlert(item); const units = buyUnits(item);
      return <View key={item.itemId} style={st.item}>
        <Pressable accessibilityRole="checkbox" accessibilityLabel={buyTitle(item)} accessibilityState={{ checked: !!draft, disabled: busy }} disabled={busy} onPress={() => toggle(item)} style={st.tick}>
          <View style={[st.box24, !!draft && st.boxOn]}>{!!draft && <Text style={st.mark}>✓</Text>}</View>
          <View style={{ flex: 1, minWidth: 0 }}><Text style={ui.bold}>{buyTitle(item)}</Text><Text style={ui.small}>{buyDetail(item)}</Text>{alert && <Text style={[ui.small, { color: theme.danger, fontWeight: '700' }]}>{alert}</Text>}</View>
        </Pressable>
        {draft && <View style={st.fields}>
          <View style={st.field}><Text style={ui.small}>ซื้อจริง{units.length ? '' : ` (${item.usageUnit})`}</Text><TextInput accessibilityLabel={`จำนวนที่ซื้อจริง ${item.name}`} keyboardType="decimal-pad" maxLength={13} value={draft.qty} onChangeText={qty => edit(item.itemId, { qty })} style={ui.input} /></View>
          {units.length > 0 && <View accessibilityRole="radiogroup" style={st.units}>{units.map(unit => <Choice key={unit.id} label={unit.label} on={draft.unit === unit.id} name={`${item.name} หน่วย ${unit.label}`} onPress={() => draft.unit !== unit.id && edit(item.itemId, { unit: unit.id, qty: '' })} />)}</View>}
          <View style={st.field}><Text style={ui.small}>จ่ายไป (บาท)</Text><TextInput accessibilityLabel={`จ่ายไปกี่บาท ${item.name}`} keyboardType="decimal-pad" maxLength={11} value={draft.amount} onChangeText={amount => edit(item.itemId, { amount })} style={ui.input} /></View>
        </View>}
      </View>;
    })}
    {bought.map(item => <Text key={item.itemId} style={ui.small}>✓ {boughtText(item)}</Text>)}
    {picked.length > 0 && <View style={{ gap: 10 }}>
      <View accessibilityRole="radiogroup" style={ui.actions}>{BUY_PAYS.map(value => <Choice key={value.id} label={value.label} on={pay === value.id} name={`จ่ายด้วย ${value.label}`} onPress={() => setPay(value.id)} />)}</View>
      <TextInput accessibilityLabel="ร้านที่ซื้อ" placeholder="ร้านที่ซื้อ (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={120} value={shop} onChangeText={setShop} style={ui.input} />
      <View style={ui.actions}>
        <Choice label="เป็นบิลเขียนมือ" on={handwritten} name="เป็นบิลเขียนมือ" role="checkbox" onPress={() => setHandwritten(value => !value)} />
        {photos.length < MAX_FINANCE_PHOTOS && <Btn outline label={photos.length ? 'เพิ่มรูป' : 'ถ่ายรูปใบเสร็จ'} disabled={busy} onPress={addPhoto} />}
      </View>
      {photos.length > 0 && <View style={ui.actions}>{photos.map(photo => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel="เอารูปนี้ออก" onPress={() => setPhotos(all => all.filter(value => value.id !== photo.id))}><Image source={{ uri: photo.uri }} style={st.photo} /><Text style={ui.small}>แตะเพื่อเอาออก</Text></Pressable>)}</View>}
      {needsPhoto && !photos.length && <Text style={[ui.small, { color: theme.danger }]}>{handwritten ? 'บิลเขียนมือต้องมีรูป' : `ยอดเกิน ${money(list.photoOverSatang)} ต้องมีรูปใบเสร็จ`}</Text>}
      <Btn label={`ซื้อแล้ว ${picked.length} อย่าง${total ? ` รวม ${money(total)}` : ''}`} disabled={busy} onPress={() => save()} />
    </View>}
  </View>;
}

function Choice({ label, name, on, onPress, role = 'radio' }: { label: string; name: string; on: boolean; onPress: () => void; role?: 'radio' | 'checkbox' }) {
  return <Pressable accessibilityRole={role} accessibilityLabel={name} accessibilityState={{ checked: on }} onPress={onPress} style={[st.choice, on && st.choiceOn]}><Text style={{ color: on ? '#fff' : theme.strong, fontWeight: '700' }}>{on ? '✓ ' : ''}{label}</Text></Pressable>;
}

const st = StyleSheet.create({
  box: { borderColor: '#f59e0b', borderWidth: 2 },
  item: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: theme.border },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  box24: { width: 28, height: 28, borderRadius: 7, borderWidth: 2, borderColor: theme.strong, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface }, boxOn: { backgroundColor: theme.strong }, mark: { color: '#fff', fontWeight: '700', fontSize: 16 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }, field: { flex: 1, minWidth: 110, gap: 4 }, units: { flexDirection: 'row', gap: 6 },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, borderWidth: 2, borderColor: theme.strong, backgroundColor: theme.surface }, choiceOn: { backgroundColor: theme.strong },
  photo: { width: 84, height: 84, borderRadius: 10, backgroundColor: theme.background },
});
