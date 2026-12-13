import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { theme } from '../theme';
import { runPrintJob } from '../domain/printing';
import type { PaperDots } from '../domain/lan-printer';
import { btPrinterLabel, clearBtPrinter, loadBtPrinter, makeBtPrinter, saveBtPrinter, type SavedBtPrinter } from '../domain/bt-printer';
import type { BlePrinter } from './ble';

export function BluetoothSettings() {
  const driver = useRef<BlePrinter | undefined>(undefined);
  const mounted = useRef(true); const lock = useRef(false);
  const preview = useRef<View>(null);
  const [devices, setDevices] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState<{ id: string; name: string } | null>(null);
  const [dots, setDots] = useState<PaperDots>(384);
  const [saved, setSaved] = useState<SavedBtPrinter | null>(null);
  const [message, setMessage] = useState(''); const [diagnostics, setDiagnostics] = useState('');
  useEffect(() => {
    mounted.current = true;
    void loadBtPrinter(AsyncStorage).then(printer => { if (mounted.current && printer) { setSaved(printer); setDots(printer.dots); } });
    // The Bluetooth manager is shared with receipts: leave the connection open, only stop scanning.
    return () => { mounted.current = false; driver.current?.stopScan(); };
  }, []);
  const button = (label: string, action: () => void, active = true) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={action} style={{ minHeight: 48, padding: 14, borderRadius: 10, backgroundColor: busy ? theme.soft : active ? theme.primary : theme.soft }}><Text style={{ color: busy ? theme.muted : active ? '#fff' : theme.primary }}>{label}</Text></Pressable>;
  async function getDriver() {
    if (Platform.OS === 'web') throw new Error('Bluetooth ต้องใช้ StoreOS บน iPhone/iPad หรือ Android');
    if (!driver.current) {
      const { getSharedBlePrinter } = await import('./ble');
      if (!mounted.current) throw new Error('ปิดหน้าเครื่องพิมพ์แล้ว');
      driver.current = getSharedBlePrinter();
    }
    return driver.current;
  }
  async function action(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await work(); }
    catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : 'เชื่อมต่อ Bluetooth ไม่สำเร็จ'); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function scan() {
    setDevices([]); setMessage('กำลังค้นหา 12 วินาที เปิดเครื่องพิมพ์ไว้ใกล้เครื่อง');
    const printer = await getDriver();
    await new Promise<void>((resolve, reject) => {
      printer.scan(device => {
        if (mounted.current) setDevices(previous => previous.some(d => d.id === device.id) ? previous : [...previous, device]);
      }, error => {
        if (mounted.current) setMessage(error || 'ค้นหาเสร็จแล้ว เลือกเครื่องพิมพ์ด้านล่าง ถ้าไม่พบ ให้ตรวจว่าเครื่องพิมพ์รองรับ Bluetooth LE (BLE)');
        resolve();
      }).catch(reject);
    });
  }
  async function connect(device: { id: string; name: string }) {
    setConnected(null); setDiagnostics('');
    const result = await (await getDriver()).connect(device.id);
    if (!mounted.current) return;
    setConnected(result.ready ? { id: device.id, name: device.name } : null); setDiagnostics(result.diagnostics);
    setMessage(result.ready ? `เชื่อมต่อ ${result.name} แล้ว กรุณาพิมพ์ทดสอบ` : `เชื่อมต่อ ${result.name} ได้ แต่ยังไม่พบช่องพิมพ์ที่รู้จัก ส่งรายละเอียดด้านล่างให้ตรวจต่อ`);
  }
  async function printTest() {
    if (!connected) return;
    const printer = await getDriver();
    await printer.ensure(connected.id);
    const { captureRaster } = await import('./capture');
    const bytes = await captureRaster(preview, dots, false);
    const result = await runPrintJob(() => printer.print(bytes));
    if (mounted.current) setMessage(result.state === 'submitted'
      ? 'ส่งข้อมูลทดสอบแล้ว ตรวจว่ากระดาษออกและภาษาไทยครบ ถ้าถูกต้องให้กด "ใช้เครื่องนี้พิมพ์ใบเสร็จ"'
      : `ไม่ทราบผลการพิมพ์ ตรวจเครื่องก่อนส่งซ้ำ เพราะอาจพิมพ์ไปบางส่วนแล้ว ${result.error || ''}`);
  }
  async function save() {
    if (!connected) return;
    const printer = await saveBtPrinter(AsyncStorage, makeBtPrinter(connected.id, connected.name, dots));
    if (mounted.current) { setSaved(printer); setMessage(`บันทึกแล้ว หน้าใบเสร็จจะมีปุ่มพิมพ์ผ่าน Bluetooth ไปที่ ${btPrinterLabel(printer)}`); }
  }
  async function forget() {
    await clearBtPrinter(AsyncStorage);
    if (mounted.current) { setSaved(null); setMessage('เลิกใช้เครื่องพิมพ์ Bluetooth สำหรับใบเสร็จแล้ว'); }
  }
  return <View style={{ backgroundColor: '#fff', padding: 22, borderRadius: 16, gap: 14, borderWidth: 1, borderColor: theme.border }}>
    <Text style={{ fontSize: 18, fontWeight: '600', color: theme.text }}>Bluetooth · เครื่องพิมพ์ใบเสร็จ</Text>
    <Text style={{ color: theme.muted, lineHeight: 23 }}>ค้นหาภายในแอป รองรับเครื่องพิมพ์ Bluetooth LE ที่ใช้ช่องพิมพ์มาตรฐาน ภาษาไทยส่งเป็นภาพ พิมพ์ทดสอบก่อนบันทึก ระบบไม่ส่งงานซ้ำอัตโนมัติ</Text>
    <Text style={{ color: theme.text }}>{saved ? `เครื่องพิมพ์ใบเสร็จ: ${btPrinterLabel(saved)}` : 'ยังไม่ได้เลือกเครื่องพิมพ์ Bluetooth สำหรับใบเสร็จ'}</Text>
    {button(busy ? 'กำลังทำงาน…' : 'ค้นหาเครื่องพิมพ์ Bluetooth', () => void action(scan))}
    {devices.map(device => <View key={device.id} style={{ gap: 6 }}><Text style={{ color: theme.text }}>{device.name}</Text><Text style={{ fontSize: 12, color: theme.muted }}>{device.id}</Text>{button('เชื่อมต่อ ' + device.name, () => void action(() => connect(device)), false)}</View>)}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{button('58 mm · 384 dots', () => setDots(384), dots === 384)}{button('80 mm · 576 dots', () => setDots(576), dots === 576)}</View>
    <ScrollView horizontal><View ref={preview} collapsable={false} style={{ width: dots, backgroundColor: '#fff', padding: 20 }}>
      <Text style={{ color: '#000', fontSize: 28, fontWeight: '700', textAlign: 'center' }}>StoreOS POS</Text>
      <Text style={{ color: '#000', fontSize: 22, lineHeight: 32, textAlign: 'center' }}>ทดสอบ Bluetooth ภาษาไทย{'\n'}กิ กี กึ กื กุ กู ก่ ก้ ก๊ ก๋{'\n'}ลาเต้ · หวานน้อย · แยกน้ำแข็ง{'\n'}0123456789 · ฿123.45{'\n'}เอกสารทดสอบ ไม่ใช่ใบเสร็จ</Text>
    </View></ScrollView>
    {connected ? button('พิมพ์ทดสอบภาษาไทยผ่าน Bluetooth', () => void action(printTest)) : null}
    {connected ? button('ใช้เครื่องนี้พิมพ์ใบเสร็จ', () => void action(save), false) : null}
    {saved ? button('เลิกใช้เครื่องพิมพ์ Bluetooth', () => void action(forget), false) : null}
    {message ? <Text accessibilityRole="alert" style={{ color: theme.text, lineHeight: 23 }}>{message}</Text> : null}
    {diagnostics ? <Text selectable style={{ fontSize: 11, color: theme.muted }}>รายละเอียดช่องเชื่อมต่อ BLE{'\n'}{diagnostics}</Text> : null}
  </View>;
}
