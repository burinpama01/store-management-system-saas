import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sunmiNative } from '../../modules/sunmi-printer';
import { btPrintMessage, clearBtPrinter, loadBtPrinter, saveBtPrinter } from '../domain/bt-printer';
import type { PaperDots } from '../domain/lan-printer';
import { isSunmiPrinter, makeSunmiPrinter, sunmiPaperDots, sunmiProblem } from '../domain/sunmi-printer';
import { lastPrintTiming, printTimingText } from '../domain/print-timing';
import { theme } from '../theme';

/** แสดงเฉพาะเครื่องที่มีเครื่องพิมพ์ในตัวของ SUNMI */
export function SunmiPrinterSettings() {
  const mounted = useRef(true); const lock = useRef(false); const preview = useRef<View>(null);
  const [found, setFound] = useState(false); const [saved, setSaved] = useState(false);
  const [dots, setDots] = useState<PaperDots>(576); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  useEffect(() => {
    mounted.current = true;
    void Promise.all([sunmiNative.info().catch(() => null), loadBtPrinter(AsyncStorage)]).then(([info, printer]) => {
      if (!mounted.current || !info || info.state === 505) return;
      const mine = isSunmiPrinter(printer);
      setFound(true); setSaved(mine); setDots(mine ? printer!.dots : sunmiPaperDots(info.paper)); setMessage(sunmiProblem(info.state) ?? '');
    });
    return () => { mounted.current = false; };
  }, []);
  async function run(work: () => Promise<string>) {
    if (lock.current) return; lock.current = true; setBusy(true); setMessage('');
    try { const text = await work(); if (mounted.current) setMessage(text); }
    catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ'); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const test = () => run(async () => {
    const { printViewToSunmi } = await import('./sunmi');
    const result = await printViewToSunmi(preview, makeSunmiPrinter(dots));
    return btPrintMessage(result.state, result.error, true);
  });
  const save = () => run(async () => {
    await saveBtPrinter(AsyncStorage, makeSunmiPrinter(dots)); if (mounted.current) setSaved(true);
    return 'บันทึกแล้ว ใบเสร็จจะพิมพ์ที่เครื่องพิมพ์ในตัว (ใช้แทนเครื่องพิมพ์ Bluetooth ที่เคยเลือก) · ถ้าบันทึกเครื่องพิมพ์ WiFi ไว้ด้วย การพิมพ์อัตโนมัติจะใช้ WiFi ก่อน';
  });
  const forget = () => run(async () => { await clearBtPrinter(AsyncStorage); if (mounted.current) setSaved(false); return 'เลิกใช้เครื่องพิมพ์ในตัวแล้ว'; });
  if (!found) return null;
  const button = (label: string, action: () => void, active = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={action} style={{ minHeight: 48, padding: 14, borderRadius: 10, backgroundColor: active ? theme.primary : theme.soft, opacity: busy ? .5 : 1 }}><Text style={{ color: active ? '#fff' : theme.primary }}>{label}</Text></Pressable>;
  return <View style={{ backgroundColor: '#fff', padding: 22, borderRadius: 16, gap: 14, borderWidth: 1, borderColor: theme.border }}>
    <Text style={{ fontSize: 18, fontWeight: '600', color: theme.text }}>เครื่องพิมพ์ในตัว SUNMI</Text>
    <Text style={{ color: theme.muted, lineHeight: 23 }}>พบเครื่องพิมพ์ในเครื่องนี้แล้ว ไม่ต้องค้นหา Bluetooth พิมพ์ทดสอบก่อนบันทึก</Text>
    <Text style={{ color: theme.text }}>{saved ? 'ใช้พิมพ์ใบเสร็จอยู่' : 'ยังไม่ได้เลือกใช้พิมพ์ใบเสร็จ'}</Text>
    {lastPrintTiming() ? <Text style={{ color: theme.muted, lineHeight: 23 }}>{printTimingText(lastPrintTiming())}</Text> : null}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{button('80 mm', () => setDots(576), dots === 576)}{button('58 mm', () => setDots(384), dots === 384)}</View>
    {button(busy ? 'กำลังทำงาน…' : 'พิมพ์ทดสอบภาษาไทย', () => void test(), true)}
    {button('ใช้เครื่องนี้พิมพ์ใบเสร็จ', () => void save())}
    {saved ? button('เลิกใช้เครื่องพิมพ์ในตัว', () => void forget()) : null}
    {message ? <Text accessibilityRole="alert" style={{ color: theme.text, lineHeight: 23, backgroundColor: theme.soft, padding: 12, borderRadius: 10 }}>{message}</Text> : null}
    <ScrollView horizontal><View ref={preview} collapsable={false} style={{ width: dots, backgroundColor: '#fff', padding: 20 }}>
      <Text style={{ color: '#000', fontSize: 28, fontWeight: '700', textAlign: 'center' }}>StoreOS POS</Text>
      <Text style={{ color: '#000', fontSize: 22, lineHeight: 32, textAlign: 'center' }}>ทดสอบเครื่องพิมพ์ในตัว{'\n'}กิ กี กึ กื กุ กู ก่ ก้ ก๊ ก๋{'\n'}ลาเต้ · หวานน้อย · แยกน้ำแข็ง{'\n'}0123456789 · ฿123.45{'\n'}เอกสารทดสอบ ไม่ใช่ใบเสร็จ</Text>
    </View></ScrollView>
  </View>;
}
