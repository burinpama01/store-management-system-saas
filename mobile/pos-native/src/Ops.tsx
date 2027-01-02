import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeBuyList, NativeOpsAnswer, NativeOpsItem, NativeOpsRun, NativeOpsTask, NativeOpsToday } from '../../../src/modules/native-pos/ops-contracts';
import { BuyList } from './BuyList';
import { buyFor } from './domain/buy';
import { ANSWER_LABEL, OPS_POLL_MS, answeredText, needsPhoto, opsGroups, prepareAnswer, rangeText, runProgress, taskLine } from './domain/ops';
import { Btn, ui } from './ParityUi';
import { pickReceiptPhoto } from './receipt-photo';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Props = { request: Request; busy: boolean; perform: (work: () => Promise<void>) => Promise<void>; onChanged: () => void; onOpenAttendance?: () => void };
type Draft = { value?: string; note?: string; error?: string };
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/** งานหน้าร้าน — เช็กลิสต์รอบเดียวกับเว็บ: ทุกคนในสาขาเห็นรอบเดียวกัน ทำต่อจากกันได้ */
export function Ops({ request, busy, perform, onChanged, onOpenAttendance }: Props) {
  const alive = useRef(true); const version = useRef(0); const openRun = useRef<string | null>(null);
  const [data, setData] = useState<NativeOpsToday | null>(null); const [run, setRun] = useState<NativeOpsRun | null>(null); const [buy, setBuy] = useState<NativeBuyList | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  // ค่าที่พิมพ์ค้างอยู่ใน drafts ไม่ได้อยู่ใน run การโหลดใหม่จึงไม่ลบสิ่งที่กำลังพิมพ์
  async function load() {
    const generation = ++version.current; const runId = openRun.current;
    // รายการซื้อเป็นส่วนเสริม: เซิร์ฟเวอร์รุ่นเก่าหรือโหลดไม่ได้ เช็กลิสต์ยังใช้ได้ตามปกติ
    void request<NativeBuyList>('ops-buy').then(next => { if (alive.current && generation === version.current) setBuy(next); }).catch(() => undefined);
    if (runId) { const next = await request<NativeOpsRun>('ops-run', { runId }); if (alive.current && generation === version.current) setRun(next); return; }
    const next = await request<NativeOpsToday>('ops'); if (alive.current && generation === version.current) setData(next);
  }
  useEffect(() => {
    alive.current = true;
    void load().catch(error => { if (alive.current) setMessage({ text: errorText(error), error: true }); });
    const quiet = () => { if (AppState.currentState === 'active') void load().catch(() => undefined); };
    const timer = setInterval(quiet, OPS_POLL_MS); const sub = AppState.addEventListener('change', quiet);
    return () => { alive.current = false; version.current++; clearInterval(timer); sub.remove(); };
  }, []);
  // โหลดใหม่แม้ไม่สำเร็จ: เน็ตอาจหลุดหลังเซิร์ฟเวอร์บันทึกไปแล้ว จะได้เห็นสถานะจริงก่อนกดซ้ำ
  const act = (work: () => Promise<string>, onError?: (text: string) => void) => perform(async () => {
    setMessage(null);
    try { const text = await work(); if (alive.current && text) setMessage({ text, error: false }); }
    catch (error) { if (alive.current) { const text = errorText(error); if (onError) onError(text); else setMessage({ text, error: true }); } }
    await load().catch(() => undefined); onChanged();
  });
  const show = (next: NativeOpsRun) => { openRun.current = next.id; version.current++; if (alive.current) { setDrafts({}); setRun(next); } };
  const close = () => { openRun.current = null; version.current++; setRun(null); setDrafts({}); setMessage(null); void load().catch(() => undefined); };
  const open = (task: NativeOpsTask) => void act(async () => { show(task.run ? await request<NativeOpsRun>('ops-run', { runId: task.run.id }) : await request<NativeOpsRun>('ops-start', { templateId: task.templateId })); return ''; });
  const edit = (id: string, patch: Draft) => setDrafts(all => ({ ...all, [id]: { ...all[id], error: undefined, ...patch } }));

  const today = data?.tasks.map(task => task.templateId) ?? [];
  const buyCard = (templateId: string | null, templates = today) => {
    const { items, bought } = buyFor(buy, templateId, templates);
    return buy?.enabled && items.length + bought.length > 0 && <BuyList list={buy} items={items} bought={bought} request={request} busy={busy} perform={perform} reload={async () => { await load(); onChanged(); }} />;
  };
  const notice = message && <Text accessibilityRole="alert" style={message.error ? ui.error : ui.notice}>{message.text}</Text>;
  if (run) {
    const progress = runProgress(run.items);
    const answer = (item: NativeOpsItem, choice: NativeOpsAnswer) => {
      const draft = drafts[item.id]; const ready = prepareAnswer(item, choice, draft?.value ?? (item.value === null ? '' : String(item.value)), draft?.note ?? item.note ?? '');
      if ('error' in ready) { edit(item.id, { error: ready.error, note: draft?.note ?? item.note ?? '' }); return; }
      void act(async () => {
        const saved = await request<{ outOfRange: boolean }>('ops-answer', { runId: run.id, itemId: item.id, ...ready });
        if (alive.current) setDrafts(all => Object.fromEntries(Object.entries(all).filter(([id]) => id !== item.id)));
        return saved.outOfRange ? `${item.label}: ค่าเกินช่วงที่ร้านกำหนด บันทึกเป็นไม่ผ่าน` : '';
      }, text => edit(item.id, { error: text, note: draft?.note ?? item.note ?? '' }));
    };
    const attach = (item: NativeOpsItem) => Alert.alert('แนบรูป', item.label, [{ text: 'ยกเลิก', style: 'cancel' }, ...(['library', 'camera'] as const).map(source => ({
      text: source === 'camera' ? 'ถ่ายรูป' : 'เลือกจากคลังรูป',
      onPress: () => void act(async () => { const photo = await pickReceiptPhoto(source); if (!photo) return ''; await request('ops-photo', { runId: run.id, itemId: item.id, imageBase64: photo.base64 }); return 'แนบรูปแล้ว'; }, text => edit(item.id, { error: text })),
    }))]);
    return <View style={{ gap: 14 }}>
      <View style={ui.rowBetween}><View style={{ flexShrink: 1 }}><Text style={ui.title}>{run.name}</Text><Text style={ui.small}>{run.phaseLabel} · {run.area} · {run.dateLabel}</Text></View><Btn outline label="กลับไปรายการ" disabled={busy} onPress={close} /></View>
      {notice}
      {run.submitted && <Text style={ui.notice}>ส่งแล้ว{run.submittedTime ? ` ${run.submittedTime} น.` : ''}{run.submittedByName ? ` โดย${run.submittedByName}` : ''} · ต้องแก้ให้เจ้าของหรือแอดมินเปิดรอบใหม่บนเว็บ</Text>}
      {buyCard(run.templateId, [run.templateId])}
      {run.items.map((item, index) => <Item key={item.id} index={index + 1} item={item} draft={drafts[item.id]} editable={!run.submitted} busy={busy} onEdit={patch => edit(item.id, patch)} onAnswer={choice => answer(item, choice)} onPhoto={() => attach(item)} />)}
      {!run.submitted && <View style={ui.card}>
        <Text style={ui.bold}>ตอบแล้ว {progress.answered}/{run.items.length} ข้อ{progress.photos ? ` · ขาดรูป ${progress.photos} ข้อ` : ''}</Text>
        <Btn label="ส่งเช็กลิสต์" disabled={busy || !progress.ready} onPress={() => void act(async () => { await request('ops-submit', { runId: run.id }); openRun.current = null; version.current++; if (alive.current) { setRun(null); setDrafts({}); } return `ส่ง ${run.name} แล้ว`; })} />
      </View>}
    </View>;
  }

  const head = <View style={ui.rowBetween}><View><Text style={ui.title}>งานหน้าร้าน</Text>{!!data?.dateLabel && <Text style={ui.small}>{data.dateLabel}</Text>}</View><Btn outline label="รีเฟรช" disabled={busy} onPress={() => void act(async () => { await load(); return ''; })} /></View>;
  if (!data) return <View style={{ gap: 14 }}>{head}{notice || <Text style={ui.muted}>กำลังโหลด…</Text>}</View>;
  if (!data.enabled) return <View style={{ gap: 14 }}>{head}{notice}<Text style={ui.notice}>สาขานี้ยังไม่ได้เปิดระบบงานหน้าร้าน</Text></View>;
  const required = data.tasks.filter(task => task.beforeClockOut); const left = required.filter(task => !task.run?.submitted).length;
  return <View style={{ gap: 14 }}>
    {head}{notice}
    {left > 0 ? <Text style={st.warn}>ต้องส่งอีก {left} ชุดก่อนลงเวลาออก</Text> : required.length > 0 && <View style={{ gap: 8 }}><Text style={ui.notice}>ส่งครบแล้ว ลงเวลาออกได้</Text>{onOpenAttendance && <Btn outline label="ไปหน้าลงเวลา" disabled={busy} onPress={onOpenAttendance} />}</View>}
    {!data.tasks.length && <Text style={ui.muted}>วันนี้ไม่มีเช็กลิสต์ที่ต้องทำ</Text>}
    {buyCard(null)}
    {opsGroups(data).map(group => <View key={group.area} style={ui.card}>
      <View style={ui.rowBetween}><Text accessibilityRole="header" style={ui.section}>{group.area}</Text>{group.state && <Text style={[ui.chip, group.state.readiness === 'NOT_READY' && { color: theme.danger }]}>{group.state.label}</Text>}</View>
      {group.tasks.map(task => <View key={task.templateId} style={{ gap: 10 }}><View style={st.task}>
        <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
          <Text style={ui.bold}>{task.name}</Text>
          <Text style={[ui.small, task.overdue && { color: theme.danger, fontWeight: '700' }]}>{task.phaseLabel}{task.dueTime ? ` · กำหนด ${task.dueTime} น.${task.overdue ? ' เลยกำหนด' : ''}` : ''}</Text>
          {!!task.assignees.length && <Text style={ui.small}>รับผิดชอบ: {task.assignees.join(', ')}</Text>}
          <Text style={ui.small}>{taskLine(task)}</Text>
        </View>
        <Btn outline={!!task.run?.submitted} label={!task.run ? 'เริ่ม' : task.run.submitted ? 'ดู' : 'ทำต่อ'} disabled={busy} onPress={() => open(task)} />
      </View>{buyCard(task.templateId)}</View>)}
    </View>)}
  </View>;
}

function Item({ index, item, draft, editable, busy, onEdit, onAnswer, onPhoto }: { index: number; item: NativeOpsItem; draft: Draft | undefined; editable: boolean; busy: boolean; onEdit: (patch: Draft) => void; onAnswer: (answer: NativeOpsAnswer) => void; onPhoto: () => void }) {
  const note = draft?.note ?? item.note; const range = rangeText(item); const answered = answeredText(item); const number = item.valueType === 'number';
  return <View style={[ui.card, item.answer === 'pass' && { borderColor: theme.success }, item.answer === 'fail' && { borderColor: theme.danger }]}>
    <View style={ui.rowBetween}><Text style={[ui.bold, { flexShrink: 1 }]}>{index}. {item.label}{item.critical ? ' (สำคัญ)' : ''}</Text>{item.answer && <Text style={[ui.chip, item.answer === 'fail' && { color: theme.danger }]}>{ANSWER_LABEL[item.answer]}</Text>}</View>
    {!!item.description && <Text style={ui.small}>{item.description}</Text>}
    {range && <Text style={ui.small}>{range}</Text>}
    {editable ? <>
      {number && <View style={{ gap: 4 }}><Text style={ui.small}>ค่าที่วัดได้{item.unit ? ` (${item.unit})` : ''}</Text><TextInput accessibilityLabel={`ค่าที่วัดได้ ${item.label}`} keyboardType="numbers-and-punctuation" maxLength={13} value={draft?.value ?? (item.value === null ? '' : String(item.value))} onChangeText={value => onEdit({ value })} style={ui.input} /></View>}
      <View style={ui.actions}>
        <Btn outline={item.answer !== 'pass'} label={number ? 'บันทึกค่า' : 'ผ่าน'} disabled={busy} onPress={() => onAnswer('pass')} />
        <Btn outline danger label="ไม่ผ่าน" disabled={busy} onPress={() => onAnswer('fail')} />
        <Btn outline label="ไม่เกี่ยว" disabled={busy} onPress={() => onAnswer('na')} />
        {(item.photoRule !== 'never' || item.hasPhoto) && <Btn outline label={item.hasPhoto ? 'ถ่ายใหม่' : 'แนบรูป'} disabled={busy} onPress={onPhoto} />}
      </View>
      {note === null || note === undefined ? <Pressable accessibilityRole="button" onPress={() => onEdit({ note: '' })} style={{ minHeight: 40, justifyContent: 'center' }}><Text style={{ color: theme.primary, fontWeight: '600' }}>+ หมายเหตุ</Text></Pressable> : <TextInput accessibilityLabel={`หมายเหตุ ${item.label}`} placeholder="เกิดอะไรขึ้น / ทำอะไรไปแล้ว" placeholderTextColor={theme.muted} multiline maxLength={1000} value={note} onChangeText={text => onEdit({ note: text })} style={ui.input} />}
      {needsPhoto(item) && !item.hasPhoto && <Text style={[ui.small, { color: theme.danger }]}>ข้อนี้ต้องแนบรูป</Text>}
    </> : <>
      {number && item.value !== null && <Text style={ui.text}>ค่าที่วัด {item.value}{item.unit ? ` ${item.unit}` : ''}</Text>}
      {!!item.note && <Text style={ui.text}>หมายเหตุ: {item.note}</Text>}
    </>}
    {item.photoUrl && <Image accessibilityLabel={`รูปหลักฐาน ${item.label}`} source={{ uri: item.photoUrl }} resizeMode="contain" style={st.photo} />}
    {answered && <Text style={ui.small}>{answered}</Text>}
    {draft?.error && <Text accessibilityRole="alert" style={ui.error}>{draft.error}</Text>}
  </View>;
}

const st = StyleSheet.create({
  warn: { color: '#78350f', backgroundColor: '#fef3c7', padding: 12, borderRadius: 10, fontWeight: '700', lineHeight: 22 },
  task: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.border },
  photo: { width: '100%', height: 220, borderRadius: 10, backgroundColor: theme.background },
});
