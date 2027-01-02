import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { financeDateDisposition } from './domain/finance-backdate-policy';
import type { NativeBillScan, NativeFinance, NativeFinanceBillOptions, NativeFinanceEntry } from '../../../src/modules/native-pos/parity-contracts';
import { EVIDENCE_LABEL, MAX_FINANCE_PHOTOS, billError, billLineInfo, billNetSatang, billPhotoRequired, billSizeText, billSizeUnits, billSizeWarning, billTotalSatang, changeBillSize, emptyBillLine, entryError, financeModes, ingredientInNote, isBlankBillLine, mergeScan, parseAmount, pickBillSize, pickBillTarget, scanTotalWarning, searchTargets, shiftFinanceDate, toBillLines, type BillEvidence, type BillLine, type BillPay, type FinanceMode, type FinancePay } from './domain/finance';
import { dateTh } from './domain/attendance';
import { Btn, money, ui } from './ParityUi';
import { pickReceiptPhoto } from './receipt-photo';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void> };
type Photo = { id: string; uri: string; base64: string };
type Message = { text: string; error: boolean };
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');
const PAY_LABEL: Record<BillPay, string> = { cash: 'เงินสด', transfer: 'โอน', unpaid: 'ยังไม่จ่าย' };

function Choices<T extends string>({ items, value, onChange, disabled }: { items: Array<{ id: T; label: string }>; value: T | null; onChange: (id: T) => void; disabled?: boolean }) {
  return <View style={st.choices}>{items.map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.label} accessibilityState={{ checked: value === item.id, disabled }} disabled={disabled} onPress={() => onChange(item.id)} style={({ pressed }) => [st.choice, value === item.id && st.on, pressed && { opacity: .7 }]}><Text style={value === item.id ? st.onText : ui.outlineText}>{value === item.id ? `✓ ${item.label}` : item.label}</Text></Pressable>)}</View>;
}
function Photos({ photos, busy, onAdd, onRemove }: { photos: Photo[]; busy: boolean; onAdd: (source: 'camera' | 'library') => void; onRemove: (id: string) => void }) {
  const full = photos.length >= MAX_FINANCE_PHOTOS;
  return <>
    <View style={ui.actions}><Btn outline label="ถ่ายรูปใบเสร็จ" disabled={busy || full} onPress={() => onAdd('camera')} /><Btn outline label="เลือกจากคลังรูป" disabled={busy || full} onPress={() => onAdd('library')} /></View>
    {!!photos.length && <View style={st.choices}>{photos.map((photo, index) => <View key={photo.id} style={{ gap: 4 }}><Image accessibilityLabel={`ใบเสร็จรูปที่ ${index + 1}`} source={{ uri: photo.uri }} style={st.thumb} /><Btn outline danger label="เอาออก" disabled={busy} onPress={() => onRemove(photo.id)} /></View>)}</View>}
  </>;
}
function DateRow({ date, today, onChange }: { date: string; today: string; onChange: (date: string) => void }) {
  const previous = shiftFinanceDate(date, -1, today); const next = shiftFinanceDate(date, 1, today);
  return <View style={ui.rowBetween}><Btn outline label="‹ วันก่อน" disabled={!previous} onPress={() => previous && onChange(previous)} /><Text style={ui.bold}>{date === today ? `วันนี้ ${dateTh(date)}` : dateTh(date)}</Text><Btn outline label="วันถัดไป ›" disabled={!next} onPress={() => next && onChange(next)} /></View>;
}

/** รายรับรายจ่าย + รูปใบเสร็จ — กติกาเดียวกับ /accounting และ /purchase-bills บนเว็บ (เซิร์ฟเวอร์ตรวจสิทธิ์และค่าเช่าทุกครั้ง) */
export function Finance({ request, busy, perform }: Props) {
  const alive = useRef(true); const version = useRef(0);
  const [data, setData] = useState<NativeFinance | null>(null); const [message, setMessage] = useState<Message | null>(null);
  const [mode, setMode] = useState<FinanceMode>('expense'); const [date, setDate] = useState<string | null>(null);
  const [amount, setAmount] = useState(''); const [categoryId, setCategoryId] = useState<string | null>(null); const [pay, setPay] = useState<FinancePay>('cash'); const [note, setNote] = useState('');
  const [backdateReason,setBackdateReason] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  // รหัสเดิมจนกว่าจะบันทึกสำเร็จ: เน็ตหลุดแล้วกดซ้ำ เซิร์ฟเวอร์ไม่บันทึก/ตัดเงินสดสองครั้ง
  const requestId = useRef(Crypto.randomUUID());
  const [unsent, setUnsent] = useState<{ transactionId: string; photos: Photo[] } | null>(null);
  const [viewer, setViewer] = useState<{ id: string; urls: string[] } | null>(null);
  const [options, setOptions] = useState<NativeFinanceBillOptions | null>(null);
  const [lines, setLines] = useState<BillLine[]>(() => [emptyBillLine(Crypto.randomUUID())]); const [picking, setPicking] = useState<{ key: string; text: string } | null>(null);
  const [supplier, setSupplier] = useState(''); const [billNo, setBillNo] = useState(''); const [evidence, setEvidence] = useState<BillEvidence>('receipt'); const [billPay, setBillPay] = useState<BillPay>('cash');
  const [discount, setDiscount] = useState(0); const [vat, setVat] = useState(0); const [scanned, setScanned] = useState<{ note: string; tone: NativeBillScan['tone']; totalSatang: number | null } | null>(null);
  // รูปบิลที่อัปโหลดแล้วใช้รหัสเดิมเมื่อส่งซ้ำ ไม่อัปโหลดใหม่
  const uploaded = useRef(new Map<string, string>());

  async function load() {
    const generation = ++version.current; const result = await request<NativeFinance>('finance');
    if (!alive.current || generation !== version.current) return;
    setData(result); setDate(previous => previous === data?.today ? result.today : previous ?? result.today);
  }
  useEffect(() => {
    alive.current = true; void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); });
    return () => { alive.current = false; version.current++; };
  }, []);
  const act = (work: () => Promise<Message | void>) => perform(async () => {
    setMessage(null);
    try { const next = await work(); if (next && alive.current) setMessage(next); } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); }
    await load().catch(error => { if(alive.current) setMessage(previous => ({text:(previous?.text ? previous.text + ' · ' : '')+'โหลดรายการล่าสุดไม่สำเร็จ กรุณากดรีเฟรช ไม่ต้องบันทึกซ้ำ: '+errorText(error),error:true})); });
  });

  if (!data || !date) return <View style={{ gap: 14 }}><Text style={ui.title}>รายรับรายจ่าย</Text>{message ? <><Text accessibilityRole="alert" style={ui.error}>{message.text}</Text><Btn outline label="ลองใหม่" disabled={busy} onPress={() => void act(async () => { await load(); })} /></> : <Text style={ui.muted}>กำลังโหลด…</Text>}</View>;

  const reset = () => { requestId.current = Crypto.randomUUID(); setAmount(''); setCategoryId(null); setNote(''); setPhotos([]); setBackdateReason(''); setDate(data.today); };
  const needsApproval=mode!=='bill'&&financeDateDisposition(date,data.today)==='approval';
  const resetBill = () => { uploaded.current.clear(); setLines([emptyBillLine(Crypto.randomUUID())]); setPicking(null); setSupplier(''); setBillNo(''); setNote(''); setPhotos([]); setDate(data.today); setDiscount(0); setVat(0); setScanned(null); };
  const loadOptions = async () => { if (options) return options; const result = await request<NativeFinanceBillOptions>('finance-bill-options'); if (alive.current) setOptions(result); return result; };
  const choose = (next: FinanceMode) => {
    if (next === mode) return;
    setMode(next); setCategoryId(null); setMessage(null); setDate(data.today); setBackdateReason('');
    if (next === 'bill' && !options) void perform(async () => { try { await loadOptions(); } catch (error) { if (alive.current) { setMode('expense'); setMessage({ text: errorText(error), error: true }); } } });
  };
  const pick = async (source: 'camera' | 'library'): Promise<Photo | null> => {
    setMessage(null);
    try { const photo = await pickReceiptPhoto(source, mode === 'bill' ? 'bill' : 'receipt'); return photo && { id: Crypto.randomUUID(), ...photo }; } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); return null; }
  };
  const addPhoto = async (source: 'camera' | 'library') => { const photo = await pick(source); if (photo && alive.current) setPhotos(all => [...all, photo].slice(0, MAX_FINANCE_PHOTOS)); };
  /** ส่งทีละรูป; รูปที่ไม่สำเร็จเก็บไว้ให้กดส่งใหม่ (รายการบันทึกไปแล้ว) */
  const sendPhotos = async (transactionId: string, list: Photo[]): Promise<Message | null> => {
    const failed: Photo[] = []; let reason = '';
    for (const photo of list) { try { await request('finance-photo', { transactionId, imageId: photo.id, imageBase64: photo.base64 }); } catch (error) { failed.push(photo); reason = errorText(error); } }
    if (alive.current) setUnsent(failed.length ? { transactionId, photos: failed } : null);
    return failed.length ? { text: `บันทึกรายการแล้ว แต่รูป ${failed.length} รูปยังไม่ขึ้น: ${reason}`, error: true } : null;
  };
  const save = () => {
    const invalid = entryError({ amount, categoryId }); if (invalid) { setMessage({ text: invalid, error: true }); return; }
    if(needsApproval&&!backdateReason.trim()){setMessage({text:'กรุณาระบุเหตุผลขออนุมัติ',error:true});return;}
    if(needsApproval&&photos.length){setMessage({text:'คำขอย้อนหลังยังรับรูปไม่ได้ กรุณาเอารูปออกก่อนส่ง แล้วแนบใบเสร็จหลังอนุมัติ',error:true});return;}
    const label = mode === 'income' ? 'รายรับ' : 'รายจ่าย'; const list = data.photos ? photos : [];
    void act(async () => {
      const { transactionId, approvalStatus } = await request<{ transactionId: string; approvalStatus?: 'pending'|'approved'|'rejected' }>('finance-record', { requestId: requestId.current, type: mode, categoryId, amountSatang: parseAmount(amount), paymentMethod: pay, note: note.trim(), date, ...(needsApproval ? {backdateReason:backdateReason.trim()} : {}) });
      if(approvalStatus){if(alive.current)reset();return {text:approvalStatus==='pending'?'ส่งคำขอแล้ว รอเจ้าของร้านหรือแอดมินอนุมัติ (ยังไม่ลงบัญชี)':approvalStatus==='approved'?'คำขอนี้ได้รับอนุมัติแล้ว':'คำขอนี้ถูกปฏิเสธแล้ว',error:false};}
      if (alive.current) reset();
      return (await sendPhotos(transactionId, list)) ?? { text: `บันทึก${label}แล้ว${list.length ? ` พร้อมรูป ${list.length} รูป` : ''}`, error: false };
    });
  };
  const attach = (entry: NativeFinanceEntry) => Alert.alert('แนบรูปใบเสร็จ', `${entry.categoryName} ${money(entry.amountSatang)}`, [
    { text: 'ยกเลิก', style: 'cancel' },
    ...(['library', 'camera'] as const).map(source => ({ text: source === 'camera' ? 'ถ่ายรูป' : 'เลือกจากคลังรูป', onPress: () => void pick(source).then(photo => { if (photo) void act(async () => (await sendPhotos(entry.id, [photo])) ?? { text: 'แนบรูปแล้ว', error: false }); }) })),
  ]);
  const view = (entry: NativeFinanceEntry) => { if (viewer?.id === entry.id) { setViewer(null); return; } void perform(async () => { try { const { urls } = await request<{ urls: string[] }>('finance-photos', { transactionId: entry.id }); if (alive.current) setViewer({ id: entry.id, urls }); } catch (error) { if (alive.current) setMessage({ text: errorText(error), error: true }); } }); };

  const uploadBillPhoto = async (photo: Photo): Promise<string> => {
    const done = uploaded.current.get(photo.id); if (done) return done;
    const { imageId } = await request<{ imageId: string }>('finance-bill-photo', { imageBase64: photo.base64 }); uploaded.current.set(photo.id, imageId); return imageId;
  };
  /** ถ่ายบิลใบเดียวหลายรายการ → AI แยกบรรทัดให้ตรวจ · อ่านไม่ได้ รูปยังแนบอยู่ พิมพ์เองต่อได้ */
  const scanBill = async (source: 'camera' | 'library') => {
    if (photos.length >= MAX_FINANCE_PHOTOS) { setMessage({ text: `แนบได้ไม่เกิน ${MAX_FINANCE_PHOTOS} รูป`, error: true }); return; }
    const photo = await pick(source); if (!photo || !alive.current) return;
    setPhotos(all => [...all, photo].slice(0, MAX_FINANCE_PHOTOS));
    void perform(async () => {
      setMessage(null); setScanned(null);
      try {
        const scan = await request<NativeBillScan>('finance-bill-scan', { imageId: await uploadBillPhoto(photo) });
        if (!alive.current) return;
        if (scan.isBill) {
          const first = lines.every(isBlankBillLine); const merged = mergeScan(lines, scan, () => Crypto.randomUUID());
          setLines(merged.lines); setPicking(null);
          if (first) { setEvidence(scan.evidenceKind); if (scan.billDate && shiftFinanceDate(scan.billDate, 0, data.today)) setDate(scan.billDate); }
          if (!supplier.trim()) setSupplier(scan.supplierName); if (!billNo.trim()) setBillNo(scan.billNo); if (scan.unpaid) setBillPay('unpaid');
          setDiscount(value => (first ? scan.discountSatang : Math.max(value, scan.discountSatang))); setVat(value => (first ? scan.vatSatang : Math.max(value, scan.vatSatang)));
          setScanned({ tone: merged.repeated ? 'warn' : scan.tone, note: first ? scan.note : `ต่อจากรูปก่อนหน้า ${scan.lines.length} รายการ${merged.repeated ? ` · ${merged.repeated} รายการซ้ำกับรูปก่อน ลบถ้าเป็นของเดิม` : ''}`, totalSatang: scan.totalSatang });
        } else setScanned({ tone: 'error', note: scan.note, totalSatang: null });
      } catch (error) { if (alive.current) setMessage({ text: `${errorText(error)} · รูปแนบไว้แล้ว พิมพ์รายการเองต่อได้`, error: true }); }
    });
  };

  const gross = billTotalSatang(lines); const total = billNetSatang(lines, discount, vat); const photoNeeded = !!options && billPhotoRequired(options, evidence, total);
  const editLine = (key: string, patch: Partial<BillLine>) => setLines(all => all.map(line => (line.key === key ? { ...line, ...patch } : line)));
  const sendBill = (confirmedWarnings: string[] = []) => {
    if (total < 0) { setMessage({ text: 'ส่วนลดเกินยอดบิล', error: true }); return; }
    const invalid = billError(lines, photos.length, photoNeeded); if (invalid) { setMessage({ text: invalid, error: true }); return; }
    void act(async () => {
      const imageIds: string[] = [];
      for (const photo of photos) imageIds.push(await uploadBillPhoto(photo));
      const result = await request<{ status?: string; warnings?: string[] }>('finance-bill', { supplierName: supplier.trim(), billNo: billNo.trim(), billDate: date, evidenceKind: evidence, pay: billPay, note: note.trim(), imageIds, lines: toBillLines(lines), confirmedWarnings, ...(discount || vat || scanned ? { discountSatang: discount, vatSatang: vat, source: scanned ? 'ai' : 'manual' } : {}) });
      if (!alive.current) return;
      if (result.warnings) { const warnings = result.warnings; Alert.alert('ตรวจบิลอีกครั้ง', warnings.join('\n'), [{ text: 'กลับไปแก้', style: 'cancel' }, { text: 'ถูกต้อง ส่งเลย', onPress: () => sendBill(warnings) }]); return; }
      resetBill();
      return { text: result.status === 'pending' ? 'ส่งบิลแล้ว รอเจ้าของหรือผู้จัดการอนุมัติ' : 'บันทึกบิลแล้ว', error: false };
    });
  };
  const categories = data.categories.filter(category => category.type === mode);

  return <View style={{ gap: 14 }}>
    <Text style={ui.title}>รายรับรายจ่าย</Text>
    {data.canRecord && <View style={ui.card}>
      <Choices items={financeModes(data)} value={mode} onChange={choose} disabled={busy} />
      <DateRow date={date} today={data.today} onChange={setDate} />
      {date!==data.today && <Btn outline label='กลับเป็นวันนี้' disabled={busy} onPress={()=>setDate(data.today)} />}
      {mode !== 'bill' ? <>
        {mode === 'expense' && data.billsRequired && <Text style={ui.small}>ค่าวัตถุดิบต้องลงที่ “บิลซื้อวัตถุดิบ”</Text>}
        <TextInput accessibilityLabel="จำนวนเงิน" keyboardType="decimal-pad" placeholder="จำนวนเงิน" placeholderTextColor={theme.muted} maxLength={12} value={amount} onChangeText={setAmount} style={[ui.input, { fontSize: 22, fontWeight: '700' }]} />
        <Text style={ui.bold}>หมวด</Text>
        {categories.length ? <Choices items={categories.map(category => ({ id: category.id, label: category.name }))} value={categoryId} onChange={setCategoryId} disabled={busy} /> : <Text style={ui.muted}>ยังไม่มีหมวด — เพิ่มที่หน้าบัญชีบนเว็บ</Text>}
        <Text style={ui.bold}>{mode === 'income' ? 'รับเงินทาง' : 'จ่ายด้วย'}</Text>
        <Choices items={(['cash', 'transfer'] as const).map(id => ({ id, label: PAY_LABEL[id] }))} value={pay} onChange={setPay} disabled={busy} />
        <TextInput accessibilityLabel="หมายเหตุ" placeholder="หมายเหตุ (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={note} onChangeText={text => { setNote(text); if (mode === 'expense' && data.bills && !options && text.trim()) void loadOptions().catch(() => undefined); }} style={ui.input} />
        {mode === 'expense' && data.bills && !!ingredientInNote(note, options) && <View style={st.hint}><Text style={ui.text}>{ingredientInNote(note, options)} ลงที่บิลซื้อดีกว่า ยอดจะได้เข้าสต็อกและราคาต้นทุนตรง</Text><Btn outline label="ไปที่บิลซื้อวัตถุดิบ" disabled={busy} onPress={() => choose('bill')} /></View>}
        {needsApproval && <View style={{gap:6}}><Text style={ui.small}>ย้อนหลังตั้งแต่ 1 วัน ต้องขออนุมัติก่อน ยังไม่ลงบัญชี</Text>{pay==='cash'&&<Text style={ui.small}>เงินสดย้อนหลังใช้เฉพาะกรณีพิเศษ เนื่องจากต้องปิดรอบเงินสดทุกวัน</Text>}<TextInput accessibilityLabel='เหตุผลขออนุมัติ' placeholder='เหตุผลขออนุมัติ' maxLength={200} value={backdateReason} onChangeText={setBackdateReason} style={ui.input}/></View>}
        {data.photos ? <Photos photos={photos} busy={busy} onAdd={source => void addPhoto(source)} onRemove={id => setPhotos(all => all.filter(photo => photo.id !== id))} /> : <Text style={ui.small}>ระบบเก็บรูปของรายการทั่วไปยังไม่เปิดใช้</Text>}
        <View style={ui.actions}><Btn label={needsApproval?'ส่งคำขออนุมัติ':mode === 'income' ? 'บันทึกรายรับ' : 'บันทึกรายจ่าย'} disabled={busy} onPress={save} /><Btn outline label="ล้างฟอร์ม" disabled={busy} onPress={reset} /></View>
      </> : !options ? <Text style={ui.muted}>กำลังโหลด…</Text> : <>
        {options.canScan && <><View style={ui.actions}><Btn label="ถ่ายบิลให้ AI อ่าน" disabled={busy} onPress={() => void scanBill('camera')} /><Btn outline label="เลือกรูปบิลให้ AI อ่าน" disabled={busy} onPress={() => void scanBill('library')} /></View><Text style={ui.small}>บิลใบเดียวหลายรายการ ถ่ายครั้งเดียวได้ ระบบแยกเป็นรายการให้ตรวจก่อนส่ง</Text></>}
        {scanned && <Text accessibilityRole="alert" style={scanned.tone === 'ok' ? ui.notice : ui.error}>{scanned.note}</Text>}
        <TextInput accessibilityLabel="ร้านที่ซื้อ" placeholder="ร้านที่ซื้อ" placeholderTextColor={theme.muted} maxLength={120} value={supplier} onChangeText={setSupplier} style={ui.input} />
        <TextInput accessibilityLabel="เลขที่บิล" placeholder="เลขที่บิล (ถ้ามี)" placeholderTextColor={theme.muted} maxLength={60} value={billNo} onChangeText={setBillNo} style={ui.input} />
        <Choices items={(Object.keys(EVIDENCE_LABEL) as BillEvidence[]).map(id => ({ id, label: EVIDENCE_LABEL[id] }))} value={evidence} onChange={setEvidence} disabled={busy} />
        {lines.map((line, index) => { const open = picking?.key === line.key; const chosen = !!(line.ingredientId || line.categoryId); const ingredient = options.ingredients.find(item => item.id === line.ingredientId); const sizeUnits = billSizeUnits(ingredient); const info = billLineInfo(line, ingredient); const odd = billSizeWarning(line, ingredient); return <View key={line.key} style={[st.line, (line.check || (!!line.rawName && !chosen)) && st.lineCheck]}>
          <View style={ui.rowBetween}><Text style={[ui.bold, { flex: 1 }]}>{index + 1}. {chosen ? line.name : line.rawName || 'ยังไม่ได้เลือกรายการ'}</Text>{chosen && !open && <Btn outline label="เปลี่ยน" disabled={busy} onPress={() => setPicking({ key: line.key, text: '' })} />}{lines.length > 1 && <Btn outline danger label="ลบ" disabled={busy} onPress={() => setLines(all => all.filter(item => item.key !== line.key))} />}</View>
          {!!line.rawName && line.rawName !== line.name && chosen && <Text style={ui.small}>บนบิลเขียนว่า {line.rawName}</Text>}
          {(open || !chosen) && <><TextInput accessibilityLabel={`ค้นหารายการที่ ${index + 1}`} placeholder="ค้นหาวัตถุดิบหรือหมวดค่าใช้จ่าย" placeholderTextColor={theme.muted} value={open ? picking.text : ''} onChangeText={text => setPicking({ key: line.key, text })} style={ui.input} />
            {open && <Choices items={searchTargets(options, picking.text).map(target => ({ id: `${target.kind}:${target.id}`, label: target.name }))} value={null} onChange={id => { const target = searchTargets(options, picking.text).find(item => `${item.kind}:${item.id}` === id); if (!target) return; editLine(line.key, pickBillTarget(line, target)); setPicking(null); }} />}</>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput accessibilityLabel={`จำนวน รายการที่ ${index + 1}`} keyboardType="decimal-pad" placeholder="จำนวน" placeholderTextColor={theme.muted} maxLength={10} value={line.qty} onChangeText={qty => editLine(line.key, { qty })} style={[ui.input, st.cell]} />
            <TextInput accessibilityLabel={`หน่วยบนบิล รายการที่ ${index + 1}`} placeholder="หน่วย" placeholderTextColor={theme.muted} maxLength={30} value={line.unit} onChangeText={unit => editLine(line.key, { unit })} style={[ui.input, st.cell]} />
            <TextInput accessibilityLabel={`ยอดเงิน รายการที่ ${index + 1}`} keyboardType="decimal-pad" placeholder="รวมกี่บาท" placeholderTextColor={theme.muted} maxLength={12} value={line.amount} onChangeText={value => editLine(line.key, { amount: value })} style={[ui.input, st.cell]} />
          </View>
          {!!line.ingredientId && <>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><Text style={ui.text}>1 {line.unit || 'หน่วยบนบิล'} =</Text><TextInput accessibilityLabel={`ขนาดบรรจุ รายการที่ ${index + 1}`} keyboardType="decimal-pad" placeholder="ขนาด" placeholderTextColor={theme.muted} maxLength={10} value={billSizeText(line)} onChangeText={text => editLine(line.key, changeBillSize(line, text, line.sizeUnit, ingredient))} style={[ui.input, { width: 100 }]} />
              {sizeUnits.length ? <Choices items={['' as const, ...sizeUnits].map(id => ({ id, label: id || ingredient?.unit || 'หน่วยซื้อ' }))} value={line.sizeUnit} onChange={unit => editLine(line.key, changeBillSize(line, billSizeText(line), unit, ingredient))} disabled={busy} /> : <Text style={ui.text}>{ingredient?.unit || 'หน่วยซื้อ'}</Text>}</View>
            {!!ingredient?.sizes?.length && <View style={{ gap: 4 }}><Text style={ui.small}>ขนาดที่เคยซื้อ</Text><View style={st.choices}>{ingredient.sizes.map(known => <Btn key={`${known.billUnit}-${known.packSize}`} outline label={/\d/.test(known.billUnit) ? known.billUnit : `${known.billUnit} = ${known.packSize} ${ingredient.unit}`} disabled={busy} onPress={() => editLine(line.key, pickBillSize(line, known))} />)}</View></View>}
            {info && <Text style={ui.bold}>{info}</Text>}
            {odd && <Text accessibilityRole="alert" style={{ color: theme.danger }}>{odd}</Text>}
          </>}
          {line.check && chosen && <View style={ui.rowBetween}><Text style={[ui.text, { flex: 1 }]}>ระบบไม่แน่ใจรายการนี้ ตรวจชื่อ จำนวน และยอดกับบิล</Text><Btn outline label="ถูกต้อง" disabled={busy} onPress={() => editLine(line.key, { check: false })} /></View>}
        </View>; })}
        <Btn outline label="＋ เพิ่มรายการ" disabled={busy || lines.length >= 50} onPress={() => setLines(all => [...all, emptyBillLine(Crypto.randomUUID())])} />
        {(discount > 0 || vat > 0) && <View style={ui.rowBetween}><Text style={[ui.small, { flex: 1 }]}>รายการ {money(gross)}{discount > 0 ? ` · ส่วนลด ${money(discount)}` : ''}{vat > 0 ? ` · VAT ${money(vat)}` : ''}</Text><Btn outline label="เอาส่วนลดและ VAT ออก" disabled={busy} onPress={() => { setDiscount(0); setVat(0); }} /></View>}
        <Text style={ui.section}>รวม {money(total)}</Text>
        {scanned && scanned.tone !== 'error' && !!scanTotalWarning(total, scanned.totalSatang) && <Text accessibilityRole="alert" style={ui.error}>{scanTotalWarning(total, scanned.totalSatang)}</Text>}
        <Choices items={(['cash', 'transfer', 'unpaid'] as const).map(id => ({ id, label: PAY_LABEL[id] }))} value={billPay} onChange={setBillPay} disabled={busy} />
        <TextInput accessibilityLabel="หมายเหตุบิล" placeholder="หมายเหตุ (ไม่บังคับ)" placeholderTextColor={theme.muted} maxLength={200} value={note} onChangeText={setNote} style={ui.input} />
        <Text style={ui.small}>{photoNeeded ? 'บิลนี้ต้องแนบรูปอย่างน้อย 1 รูป' : 'รูปบิล (ไม่บังคับสำหรับบิลนี้)'}</Text>
        <Photos photos={photos} busy={busy} onAdd={source => void addPhoto(source)} onRemove={id => setPhotos(all => all.filter(photo => photo.id !== id))} />
        <Btn label="ส่งบิล" disabled={busy} onPress={() => sendBill()} />
      </>}
    </View>}
    {/* ใต้ปุ่มบันทึก: ฟอร์มยาว ถ้าอยู่บนสุดคนกดจะไม่เห็น */}
    {message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>}
    {unsent && <Btn label={`ส่งรูปที่ค้าง ${unsent.photos.length} รูปอีกครั้ง`} disabled={busy} onPress={() => void act(async () => (await sendPhotos(unsent.transactionId, unsent.photos)) ?? { text: 'แนบรูปครบแล้ว', error: false })} />}
    {(data.backdateError || !!data.backdateRequests?.length) && <View style={ui.card}>
      <Text style={ui.section}>คำขอรายรับรายจ่ายย้อนหลัง</Text>
      {data.backdateError && <Text style={ui.error}>{data.backdateError}</Text>}
      {data.backdateRequests?.map(r=><View key={r.id} style={{gap:6}}>
        <Text style={ui.bold}>{r.categoryName} · {money(r.amountSatang)} · {dateTh(r.date)}</Text>
        <Text style={ui.small}>{r.type==='income'?'รายรับ':'รายจ่าย'} · {PAY_LABEL[r.paymentMethod]} · {r.note||''}</Text>
        <Text style={ui.small}>{r.requesterName ? 'ผู้ขอ: '+r.requesterName+' · ' : ''}เหตุผล: {r.reason}</Text>
        <Text style={ui.text}>{r.status==='pending'?'รออนุมัติ (ยังไม่ลงบัญชี)':r.status==='approved'?'อนุมัติแล้ว':'ถูกปฏิเสธ'}{r.decisionNote?' · '+r.decisionNote:''}{r.cashEffect==='historical'?' · เงินสดรับ/จ่ายแล้วในอดีต':r.cashEffect==='current'?' · ปรับเงินสดปัจจุบัน':''}</Text>
        {r.status==='approved'&&data.photos&&data.canRecord&&(r.mine||data.canApproveBackdates)&&<Btn outline label='แนบใบเสร็จหลังอนุมัติ' disabled={busy} onPress={()=>Alert.alert('แนบใบเสร็จ','เลือกวิธีแนบ',[{text:'ยกเลิก',style:'cancel'},...(['library','camera'] as const).map(source=>({text:source==='camera'?'ถ่ายรูป':'เลือกจากคลังรูป',onPress:()=>void pick(source).then(photo=>{if(photo)void act(async()=>await sendPhotos(r.id,[photo])??{text:'แนบรูปแล้ว',error:false});})}))])}/> }
        {data.canApproveBackdates&&r.status==='pending'&&<View style={ui.actions}>
          {(['approve','reject'] as const).map(decision=><Btn key={decision} outline disabled={busy} label={decision==='approve'?'อนุมัติ':'ปฏิเสธ'} onPress={()=>{const submit=(cashEffect?:'current'|'historical')=>void act(async()=>{await request('finance-backdate-decide',{id:r.id,decision,...(cashEffect?{cashEffect}:{})});return {text:decision==='approve'?'อนุมัติแล้ว':'ปฏิเสธแล้ว',error:false};});if(decision==='approve'&&r.paymentMethod==='cash'){Alert.alert('เลือกผลต่อเงินสด','ลงบัญชีย้อนหลังตามวันที่เดิม หากรับ/จ่ายไปแล้วในอดีต ไม่ปรับเงินสดปัจจุบัน',[{text:'ยกเลิก',style:'cancel'},{text:'เงินสดรับ/จ่ายแล้ว',onPress:()=>submit('historical')},{text:'เงินสดรับ/จ่ายตอนนี้',onPress:()=>submit('current')}]);}else{Alert.alert(decision==='approve'?'ยืนยันลงบัญชีจริง':'ยืนยันปฏิเสธ',decision==='approve'?'ลงบัญชีตามวันที่รายการ':'จะไม่มีรายการบัญชี',[{text:'ยกเลิก',style:'cancel'},{text:'ยืนยัน',onPress:()=>submit()}]);}}}/>)}
        </View>}
      </View>)}
    </View>}
    {data.canView && <View style={ui.card}>
      <Text style={ui.section}>7 วันล่าสุด (สูงสุด 30 รายการ)</Text>
      <Btn outline label='รีเฟรชรายการ' disabled={busy} onPress={()=>void perform(async()=>{setMessage(null);try{await load();}catch(error){if(alive.current)setMessage({text:errorText(error),error:true});}})}/>
      {!data.entries.length && <Text style={ui.muted}>ยังไม่มีรายการ</Text>}
      {data.entries.map(entry => <View key={entry.id} style={st.row}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={ui.bold}>{entry.categoryName}</Text><Text style={ui.small}>{dateTh(entry.date)} · {PAY_LABEL[entry.paymentMethod]}{entry.note ? ` · ${entry.note}` : ''}</Text>
          <View style={ui.actions}>{entry.photos > 0 && <Btn outline label={viewer?.id === entry.id ? 'ซ่อนรูป' : `ดูรูป (${entry.photos})`} disabled={busy} onPress={() => view(entry)} />}{data.photos && data.canRecord && entry.mine && entry.photos < MAX_FINANCE_PHOTOS && <Btn outline label="แนบรูป" disabled={busy} onPress={() => attach(entry)} />}</View>
          {viewer?.id === entry.id && viewer.urls.map((url, index) => <Image key={url} accessibilityLabel={`ใบเสร็จรูปที่ ${index + 1}`} source={{ uri: url }} resizeMode="contain" style={st.photo} />)}
        </View>
        <Text style={{ color: entry.type === 'income' ? '#1f7a3d' : theme.danger, fontWeight: '700' }}>{entry.type === 'income' ? '+' : '-'}{money(entry.amountSatang)}</Text>
      </View>)}
    </View>}
  </View>;
}

const st = StyleSheet.create({
  choices: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' }, choice: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface, borderWidth: 2, borderColor: theme.strong }, on: { backgroundColor: theme.strong }, onText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  thumb: { width: 96, height: 96, borderRadius: 10 }, photo: { width: '100%', height: 360, marginTop: 8, borderRadius: 10, backgroundColor: '#f8f4ee' },
  line: { gap: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 }, lineCheck: { backgroundColor: theme.soft, borderRadius: 10, padding: 10 }, hint: { gap: 8, backgroundColor: theme.soft, borderRadius: 10, padding: 12 }, cell: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 },
});
