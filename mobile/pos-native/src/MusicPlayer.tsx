import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type { NativeMusicHistoryItem, NativeMusicOpen, NativeMusicSearchResult, NativeMusicState, NativeMusicTrack } from '../../../src/modules/native-pos/parity-contracts';
import { posDevice } from '../modules/pos-device';
import { BAR_SCALE, MUSIC_BAR_HEIGHT, PLAYER_HEIGHT, PLAYER_WIDTH, audibleLevel, silentReason, soundText, stepVolume, type SoundState, MUSIC_ERROR_SKIP_MS, MUSIC_POLL_MS, VIDEO_ID_RE, allowedPlayerUrl, durationText, neverEnds, parsePlayerEvent, playbackReport, playerCommand, playerDecision, playerHtml, thumbnail, type PlaybackReport } from './domain/music';
import { Btn, ui } from './ParityUi';
import { theme } from './theme';

type Request = <T>(operation: string, body?: unknown) => Promise<T>;
type Panel = 'queue' | 'base' | 'history' | 'search';
type Props = { request: Request; base: string; storeName: string; /** true = อยู่หน้าเพลง · false = ย่อเป็นแถบบนหัวจอ */ open: boolean; onOpen: () => void;
  /** ระยะจากขอบบนของหน้าเพลง และตำแหน่งแถบเพลง */ pageTop: number; bar: { top: number; left?: number; right: number; width?: number }; /** แถบเพลงแสดงอยู่ไหม (ให้หัวจอเว้นที่) */ onBar: (visible: boolean) => void };
/** ไอคอนวาดเอง — ฟอนต์ของเครื่องเก่าไม่มีสัญลักษณ์เพลง ขึ้นเป็นกล่อง */
function Icon({ name, color = '#fff' }: { name: 'play' | 'pause' | 'next' | 'close'; color?: string }) {
  const triangle = <View style={{ width: 0, height: 0, borderTopWidth: 8, borderBottomWidth: 8, borderLeftWidth: 13, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: color }} />;
  const stick = <View style={{ width: 4, height: 16, backgroundColor: color }} />;
  if (name === 'close') return <View style={{ width: 18, height: 18, alignItems: 'center', justifyContent: 'center' }}>{['45deg', '-45deg'].map(rotate => <View key={rotate} style={{ position: 'absolute', width: 18, height: 3, backgroundColor: color, transform: [{ rotate }] }} />)}</View>;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: name === 'pause' ? 5 : 1 }}>{name === 'pause' ? <>{stick}{stick}</> : name === 'next' ? <>{triangle}{stick}</> : triangle}</View>;
}
const KEEP_AWAKE = 'storeos-music';
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');

/**
 * เครื่องเล่นเพลงร้าน — กติกาเดียวกับ /player ของเว็บ
 * WebView ตัวเดียวอยู่ที่เดิมเสมอ เปลี่ยนแค่ขนาดและตำแหน่ง เพลงจึงไม่สะดุดเมื่อสลับไปหน้าขาย
 * แอปไปอยู่ข้างหลังหรือปิดจอ = หยุดเพลง (YouTube ไม่ให้เล่นเบื้องหลัง) กลับมาแล้วเล่นต่อ
 */
export function MusicPlayer({ request, base, storeName, open, onOpen, pageTop, bar, onBar }: Props) {
  const { width, height } = useWindowDimensions();
  const alive = useRef(true); const web = useRef<WebView>(null); const requestRef = useRef(request); requestRef.current = request;
  const [allowed, setAllowed] = useState<boolean | null>(null); const [started, setStarted] = useState(false); const startedRef = useRef(false);
  const [webKey, setWebKey] = useState(0); const ready = useRef(false);
  const [now, setNow] = useState<NativeMusicTrack | null>(null); const nowRef = useRef<NativeMusicTrack | null>(null);
  const [paused, setPaused] = useState(false); const pausedRef = useRef(false); const pausedByApp = useRef(false);
  const [state, setState] = useState<NativeMusicState | null>(null); const stateRef = useRef<NativeMusicState | null>(null);
  const [history, setHistory] = useState<NativeMusicHistoryItem[]>([]); const [results, setResults] = useState<NativeMusicSearchResult[]>([]);
  const [panel, setPanel] = useState<Panel>('queue'); const [query, setQuery] = useState(''); const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [sound, setSound] = useState<SoundState | null>(null); const [playerMuted, setPlayerMuted] = useState(false);
  const advancing = useRef(false); const polling = useRef(false); const endPolls = useRef(0); const position = useRef<{ position: number; duration: number } | null>(null); const lastReport = useRef<PlaybackReport | null>(null);
  const skipTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wide = width >= 900;

  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(skipTimer.current); }; }, []);
  const send = (command: 'load' | 'play' | 'pause' | 'unmute', videoId?: string) => { if (ready.current) web.current?.injectJavaScript(playerCommand(command, videoId)); };
  const setPlaying = (track: NativeMusicTrack | null) => { nowRef.current = track; setNow(track); };
  const markPaused = (value: boolean) => { pausedRef.current = value; setPaused(value); };

  function play(track: NativeMusicTrack | null) {
    if (!alive.current || !startedRef.current) return;
    if (!track || !VIDEO_ID_RE.test(track.videoId)) { setPlaying(null); send('pause'); return; }
    endPolls.current = 0; position.current = null; setPlaying(track); markPaused(false);
    if (AppState.currentState === 'background') pausedByApp.current = true; else send('load', track.videoId);
  }
  async function control(body: Record<string, unknown>) { return requestRef.current<{ next?: NativeMusicTrack | null }>('music-control', body); }
  async function advance(interrupted = false) {
    if (advancing.current) return; advancing.current = true; endPolls.current = 0; clearTimeout(skipTimer.current);
    try { const result = await control({ action: 'next', interrupted }); if (alive.current) { setError(null); play(result.next ?? null); } }
    catch (cause) { if (alive.current) { setError(errorText(cause)); setPlaying(null); } }
    finally { advancing.current = false; }
  }
  async function refresh() {
    setSound(posDevice.volume());
    if (polling.current) return; polling.current = true;
    try {
      const next = await requestRef.current<NativeMusicState>('music-state');
      if (!alive.current || !startedRef.current) return;
      stateRef.current = next; setState(next);
      if (!ready.current) return;
      const decision = playerDecision(next, !!nowRef.current);
      if (decision === 'interrupt') await advance(true);
      else if (decision === 'next') await advance();
      else if (decision === 'check-live') { const live = neverEnds(position.current, endPolls.current); endPolls.current = live.endPolls; if (live.live) await advance(true); }
    } catch { /* เน็ตสะดุด: เพลงเดิมเล่นต่อ รอบหน้าถามใหม่ */ }
    finally { polling.current = false; }
  }
  /** ปุ่มของพนักงาน: ทำทีละคำสั่ง แล้วโหลดคิวใหม่ */
  async function act(work: () => Promise<void>) {
    if (busy) return; setBusy(true); setError(null);
    try { await work(); } catch (cause) { if (alive.current) setError(errorText(cause)); }
    finally { if (alive.current) setBusy(false); }
    if (startedRef.current) await refresh();
  }
  const pick = (body: Record<string, unknown>) => act(async () => { const result = await control(body); if (result.next) play(result.next); });
  async function check() {
    setError(null);
    try { const result = await requestRef.current<NativeMusicOpen>('music-open'); if (alive.current) setAllowed(result.playerEnabled); }
    catch (cause) { if (alive.current) setError(errorText(cause)); }
  }
  useEffect(() => { if (open && allowed !== true) void check(); if (open) setSound(posDevice.volume()); }, [open]);
  const barVisible = started && !open;
  useEffect(() => { onBar(barVisible); return () => onBar(false); }, [barVisible]);

  function start() { startedRef.current = true; setStarted(true); setError(null); }
  function stop() {
    startedRef.current = false; ready.current = false; clearTimeout(skipTimer.current); pausedByApp.current = false; markPaused(false);
    lastReport.current = null; position.current = null; setPlaying(null); setPlayerMuted(false); setStarted(false);
  }
  useEffect(() => {
    if (!started) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    void refresh();
    const timer = setInterval(() => { if (AppState.currentState !== 'background') void refresh(); }, MUSIC_POLL_MS);
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'background') { if (nowRef.current && !pausedRef.current) { pausedByApp.current = true; send('pause'); } }
      else if (next === 'active' && pausedByApp.current) { pausedByApp.current = false; if (nowRef.current) { if (position.current) send('play'); else send('load', nowRef.current.videoId); } void refresh(); }
    });
    return () => { clearInterval(timer); subscription.remove(); void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined); };
  }, [started]);

  function onPlayerMessage(raw: string) {
    const event = parsePlayerEvent(raw); if (!event || !startedRef.current) return;
    if (event.type === 'ready') { ready.current = true; if (nowRef.current) send('load', nowRef.current.videoId); else void advance(); return; }
    if (event.type === 'ended') { void advance(); return; }
    if (event.type === 'error') { clearTimeout(skipTimer.current); skipTimer.current = setTimeout(() => void advance(), MUSIC_ERROR_SKIP_MS); return; }
    if (event.videoId !== nowRef.current?.videoId) return;
    setPlayerMuted(event.muted);
    position.current = { position: event.position, duration: event.duration };
    if (event.type === 'tick') return;
    if (!pausedByApp.current) markPaused(event.type === 'paused');
    if (!stateRef.current?.customerScreenEnabled) return;
    const report = playbackReport(lastReport.current, { videoId: event.videoId, state: event.type, position: event.position, at: Date.now() });
    lastReport.current = report.last;
    if (report.send) void control({ action: 'report', videoId: event.videoId, state: event.type, positionSeconds: Math.min(21600, Math.max(0, event.position)) }).catch(() => undefined);
  }
  function reloadPlayer() { ready.current = false; setWebKey(key => key + 1); }
  function openPanel(next: Panel) {
    setPanel(next);
    if (next === 'history') void act(async () => { const result = await requestRef.current<{ history: NativeMusicHistoryItem[] }>('music-history'); if (alive.current) setHistory(result.history); });
  }
  function search() {
    const text = query.trim(); if (!text || searching) return;
    setPanel('search'); setSearching(true); setError(null);
    void requestRef.current<{ results: NativeMusicSearchResult[] }>('music-search', { query: text }).then(result => { if (alive.current) setResults(result.results); }, cause => { if (alive.current) setError(errorText(cause)); }).finally(() => { if (alive.current) setSearching(false); });
  }

  if (!started) {
    if (!open) return null;
    return <View style={[StyleSheet.absoluteFill, st.page, { top: pageTop }]}><View style={st.intro}>
      <Text style={ui.title}>เพลงในร้าน</Text><Text style={ui.muted}>{storeName}</Text>
      {error && <><Text accessibilityRole="alert" style={ui.error}>{error}</Text>{allowed === null && <Btn secondary label="ลองใหม่" onPress={() => void check()} />}</>}
      {allowed === null && !error && <ActivityIndicator color={theme.primary} />}
      {allowed === false && <Text style={ui.notice}>เครื่องเล่นเพลงยังไม่เปิดใช้งาน — เปิดได้ที่เว็บ StoreOS เมนู ตั้งค่า &gt; เครื่องเล่นเพลง</Text>}
      {allowed && <><Btn label="เริ่มเล่น" onPress={start} /><Text style={ui.small}>เล่นต่อเมื่อไปหน้าอื่นในแอป โดยย่อเป็นแถบด้านบน · ปิดจอหรือออกจากแอปแล้วเพลงหยุด กลับมาแล้วเล่นต่อ · เปิดเครื่องเล่นเครื่องเดียวต่อร้าน</Text></>}
    </View></View>;
  }

  const videoWidth = wide ? Math.min(width * 0.5, 720) : width;
  const pageVideoHeight = Math.max(200, Math.min(videoWidth * 9 / 16, height * 0.45));
  const silent = now && !paused ? silentReason(sound, playerMuted) : null;
  const makeAudible = () => { if (sound && sound.level <= 0) setSound(posDevice.setVolume(audibleLevel(sound)) ?? sound); send('unmute'); };
  const toggle = () => { if (paused) send('play'); else send('pause'); };
  const row = (key: string, item: { videoId: string | null; title: string; meta: string; duration?: number }, onPlay?: () => void, action?: { label: string; text: string; run: () => void }) => <View key={key} style={[st.row, !!item.videoId && now?.videoId === item.videoId && panel === 'base' && { backgroundColor: theme.soft }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`เล่น ${item.title}`} disabled={!onPlay || busy} onPress={onPlay} style={st.rowMain}>
      {thumbnail(item.videoId) ? <Image source={{ uri: thumbnail(item.videoId)! }} style={st.thumb} /> : <View style={st.thumb} />}
      <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={2} style={ui.text}>{item.title}</Text><Text style={ui.small}>{[item.meta, durationText(item.duration)].filter(Boolean).join(' · ')}</Text></View>
    </Pressable>
    {action && <Pressable accessibilityRole="button" accessibilityLabel={action.label} disabled={busy} onPress={action.run} style={st.rowAction}><Text style={{ color: theme.primary, fontSize: 20, fontWeight: '700' }}>{action.text}</Text></Pressable>}
  </View>;
  const empty = (text: string) => <Text style={[ui.muted, { textAlign: 'center', paddingVertical: 20 }]}>{text}</Text>;
  const lists: Record<Panel, () => React.ReactNode> = {
    queue: () => state?.upcoming.length ? state.upcoming.map(item => row(item.id, { ...item, meta: `ลูกค้าขอ${item.playNow ? ' · เปิดทันที' : item.isDonation ? ' · โดเนท' : ''}`, duration: item.durationSeconds }, () => void pick({ action: 'play-request', id: item.id }), { label: `ลบ ${item.title} ออกจากคิว`, text: '✕', run: () => void pick({ action: 'remove-request', id: item.id }) })) : empty('ยังไม่มีเพลงที่ลูกค้าขอ — ระหว่างนี้จะเล่นเพลงของร้าน'),
    base: () => state?.basePlaylist.length ? state.basePlaylist.map(item => row(item.videoId, { ...item, meta: 'เพลงของร้าน' }, () => void pick({ action: 'play-song', videoId: item.videoId, title: item.title.slice(0, 300) }), { label: `ลบ ${item.title} ออกจากเพลงของร้าน`, text: '✕', run: () => void pick({ action: 'remove-song', videoId: item.videoId }) })) : empty('ยังไม่มีเพลงของร้าน — ค้นหาแล้วกด ＋ เพื่อเพิ่ม'),
    history: () => history.length ? history.map(item => row(item.id, { ...item, meta: `${item.source === 'base' ? 'เพลงของร้าน' : 'ลูกค้าขอ'} · ${new Date(item.playedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}` })) : empty('ยังไม่มีประวัติ'),
    search: () => searching ? <ActivityIndicator color={theme.primary} style={{ margin: 20 }} /> : results.length ? results.map(item => row(item.videoId, { ...item, meta: 'แตะเพื่อเล่นทันที', duration: item.durationSeconds }, () => void pick({ action: 'play-song', videoId: item.videoId, title: item.title.slice(0, 300) }), { label: `เพิ่ม ${item.title} เข้าเพลงของร้าน`, text: '＋', run: () => void pick({ action: 'add-song', videoId: item.videoId, title: item.title.slice(0, 300) }) })) : empty('พิมพ์ชื่อเพลงหรือศิลปินแล้วกดค้นหา'),
  };
  const tabs: Array<[Panel, string]> = [['queue', `ถัดไป${state?.upcoming.length ? ` (${state.upcoming.length})` : ''}`], ['base', `เพลงของร้าน${state?.basePlaylist.length ? ` (${state.basePlaylist.length})` : ''}`], ['history', 'ประวัติ'], ['search', 'ค้นหา']];
  const miniButton = (label: string, icon: 'play' | 'pause' | 'next' | 'close', onPress: () => void) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress} style={st.miniButton}><Icon name={icon} /></Pressable>;

  // โครงต้นไม้เหมือนกันทั้งหน้าเต็มและจอเล็ก (WebView อยู่ลำดับเดิม) — ห้ามแยกเป็นสองกิ่ง ไม่งั้นเพลงเริ่มใหม่
  return <View style={open ? [StyleSheet.absoluteFill, st.page, { top: pageTop }, wide && { flexDirection: 'row' }] : [st.mini, bar]}>
    <View style={open ? wide ? { flex: 1, padding: 14, gap: 12 } : { gap: 10 } : st.miniRow}>
      <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, open ? { width: '100%', height: pageVideoHeight } : { width: PLAYER_WIDTH * BAR_SCALE, height: MUSIC_BAR_HEIGHT }]}>
        <View style={open ? { flex: 1 } : { width: PLAYER_WIDTH, height: PLAYER_HEIGHT, transformOrigin: 'top left', transform: [{ scale: BAR_SCALE }] }}>
        <WebView key={webKey} ref={web} source={{ html: playerHtml(base), baseUrl: base }} originWhitelist={['https://*', 'http://*', 'about:*']} style={{ flex: 1, backgroundColor: '#000' }}
          javaScriptEnabled domStorageEnabled allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} setSupportMultipleWindows={false} scrollEnabled={false}
          onShouldStartLoadWithRequest={event => allowedPlayerUrl(event.url, base, event.isTopFrame)}
          onMessage={event => onPlayerMessage(event.nativeEvent.data)} onRenderProcessGone={reloadPlayer} onContentProcessDidTerminate={reloadPlayer} />
        </View>
        {!now && <View pointerEvents="none" style={[StyleSheet.absoluteFill, st.idle]}>{open && <Text style={{ color: '#fff', textAlign: 'center' }}>รอเพลงในคิว</Text>}</View>}
        {!open && <Pressable accessibilityRole="button" accessibilityLabel="เปิดหน้าเพลง" onPress={onOpen} style={StyleSheet.absoluteFill} />}
      </View>
      {open ? <View style={{ gap: 10, paddingHorizontal: wide ? 0 : 14 }}>
        <Text numberOfLines={2} style={ui.section}>{now?.title || 'ยังไม่มีเพลงที่กำลังเล่น'}</Text>
        {now && <Text style={ui.small}>{now.source === 'base' ? 'เพลงของร้าน' : 'ลูกค้าขอ'}{state ? state.interruptBaseOnRequest ? ' · เพลงที่ลูกค้าขอจะแทรกเพลงของร้านทันที' : ' · รอเพลงของร้านจบก่อนแล้วเล่นคิวถัดไป' : ''}</Text>}
        <View style={ui.actions}><Btn secondary label="ก่อนหน้า" disabled={busy} onPress={() => void pick({ action: 'previous' })} />{now && <Btn secondary label={paused ? 'เล่นต่อ' : 'หยุดชั่วคราว'} onPress={toggle} />}<Btn secondary label="ถัดไป" disabled={busy} onPress={() => void act(() => advance())} /><Btn secondary danger label="ปิดเครื่องเล่น" onPress={stop} /></View>
        {sound && <View style={[ui.actions, { alignItems: 'center' }]}><Btn secondary label="เสียง −" disabled={sound.level <= 0} onPress={() => setSound(posDevice.setVolume(stepVolume(sound, -1)) ?? sound)} /><Btn secondary label="เสียง +" disabled={sound.level >= sound.max} onPress={() => setSound(posDevice.setVolume(stepVolume(sound, 1)) ?? sound)} /><Text style={ui.small}>{soundText(sound)}</Text></View>}
        {silent && <><Text accessibilityRole="alert" style={ui.error}>{silent === 'device' ? 'เสียงของเครื่องปิดอยู่ (0%) เพลงจึงเล่นแต่ไม่มีเสียง' : 'เครื่องเล่น YouTube ปิดเสียงอยู่'}</Text><Btn label="เปิดเสียง" onPress={makeAudible} /></>}
        {error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      </View> : <View style={st.miniBar}>
        {silent ? <Pressable accessibilityRole="button" accessibilityLabel="เปิดเสียงเพลง" onPress={makeAudible} style={st.miniTitle}><Text numberOfLines={1} style={{ color: '#ffd2a8', fontWeight: '700' }}>เสียงปิดอยู่ · แตะเพื่อเปิด</Text></Pressable>
          : <Pressable accessibilityRole="button" accessibilityLabel="เปิดหน้าเพลงจากชื่อเพลง" onPress={onOpen} style={st.miniTitle}><Text numberOfLines={1} style={{ color: '#fff', fontWeight: '600' }}>{error ?? now?.title ?? 'รอเพลงในคิว'}</Text></Pressable>}
        {miniButton(paused ? 'เล่นเพลงต่อ' : 'หยุดเพลงชั่วคราว', paused ? 'play' : 'pause', toggle)}{miniButton('เพลงถัดไป', 'next', () => void act(() => advance()))}{miniButton('ปิดเครื่องเล่นเพลง', 'close', stop)}
      </View>}
    </View>
    {open && <View style={{ flex: 1, minWidth: 0, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}><TextInput accessibilityLabel="ค้นหาเพลง" placeholder="ค้นหาเพลง / ศิลปิน" placeholderTextColor={theme.muted} maxLength={100} returnKeyType="search" value={query} onChangeText={setQuery} onSubmitEditing={search} style={[ui.input, { flex: 1 }]} /><Btn label="ค้นหา" disabled={searching || !query.trim()} onPress={search} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>{tabs.map(([id, label]) => <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: panel === id }} onPress={() => openPanel(id)} style={[st.tab, panel === id && { backgroundColor: theme.primary }]}><Text style={{ color: panel === id ? '#fff' : theme.primary, fontWeight: '600' }}>{label}</Text></Pressable>)}</ScrollView>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ gap: 6, paddingBottom: 20 }}>{lists[panel]()}</ScrollView>
    </View>}
  </View>;
}

const st = StyleSheet.create({
  page: { backgroundColor: theme.background, zIndex: 5 }, intro: { padding: 22, gap: 14, maxWidth: 560 }, idle: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  mini: { position: 'absolute', height: MUSIC_BAR_HEIGHT, borderRadius: 10, overflow: 'hidden', backgroundColor: '#1d1713', zIndex: 5 }, miniRow: { flex: 1, flexDirection: 'row' },
  miniBar: { flex: 1, minWidth: 0, flexDirection: 'row' }, miniTitle: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: 10 }, miniButton: { width: 48, alignItems: 'center', justifyContent: 'center' },
  tab: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: theme.soft, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: 6 }, rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }, rowAction: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 96, height: 54, borderRadius: 8, backgroundColor: theme.border },
});
