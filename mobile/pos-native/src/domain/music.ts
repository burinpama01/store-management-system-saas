/** กติกาเครื่องเล่นเพลง — ตรงกับ /player/[storeSlug] ของเว็บ (PlayerApp.tsx) */
export const MUSIC_POLL_MS = 10_000;
export const MUSIC_ERROR_SKIP_MS = 1_200;
export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
/**
 * แถบเพลงบนหัวจอ: ตัวเครื่องเล่นยังวาดที่ 356×200 (YouTube กำหนดไม่ต่ำกว่า 200×200) แล้วย่อภาพลงให้พอดีแถบ
 * วิดีโอยังมองเห็นอยู่เสมอ ไม่ซ่อนและไม่เล่นเฉพาะเสียง
 */
export const MUSIC_BAR_HEIGHT = 52;
export const PLAYER_WIDTH = 356;
export const PLAYER_HEIGHT = 200;
export const BAR_SCALE = MUSIC_BAR_HEIGHT / PLAYER_HEIGHT;
export const musicBarWidth = (available: number) => Math.round(Math.min(460, Math.max(320, available * 0.6)));
/** พื้นที่ข้างบิลแคบกว่านี้ (มือถือแนวนอน) ใส่ชื่อหน้ากับแถบเพลงบรรทัดเดียวกันไม่พอ */
export const MUSIC_BAR_INLINE_MIN = 440;

export interface SoundState { level: number; max: number; bluetooth: boolean }
/** สาเหตุที่เพลงเล่นอยู่แต่ไม่ได้ยิน · null = ฝั่งแอปปกติ */
export function silentReason(sound: SoundState | null, playerMuted: boolean): 'device' | 'player' | null {
  if (sound && sound.level <= 0) return 'device';
  return playerMuted ? 'player' : null;
}
/** ระดับเสียงถัดไปเมื่อกด − / ＋ (ทีละราว 10%) */
export function stepVolume(sound: SoundState, direction: 1 | -1): number {
  return Math.min(sound.max, Math.max(0, sound.level + direction * Math.max(1, Math.round(sound.max / 10))));
}
/** ปุ่ม "เปิดเสียง" ตอนเครื่องตั้งไว้ 0: ไปที่ครึ่งหนึ่ง ไม่ให้ดังตกใจ */
export const audibleLevel = (sound: SoundState) => Math.max(1, Math.round(sound.max / 2));
export const soundText = (sound: SoundState) => `เสียงเครื่อง ${Math.round((sound.level / Math.max(1, sound.max)) * 100)}% · ออกทาง${sound.bluetooth ? 'ลำโพง Bluetooth' : 'ลำโพงของเครื่อง'}`;

export type PlayerEvent =
  | { type: 'ready' } | { type: 'ended' } | { type: 'error' }
  | { type: 'playing' | 'paused' | 'tick'; videoId: string; position: number; duration: number; muted: boolean };

export function parsePlayerEvent(raw: string): PlayerEvent | null {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (value.type === 'ready' || value.type === 'ended' || value.type === 'error') return { type: value.type };
    if (value.type !== 'playing' && value.type !== 'paused' && value.type !== 'tick') return null;
    if (typeof value.videoId !== 'string' || !VIDEO_ID_RE.test(value.videoId)) return null;
    const position = Number(value.position), duration = Number(value.duration);
    return { type: value.type, videoId: value.videoId, position: Number.isFinite(position) ? position : 0, duration: Number.isFinite(duration) ? duration : 0, muted: value.muted === true };
  } catch { return null; }
}

/** เพลงที่ไม่มีวันจบ (live): ตำแหน่งติดท้ายเพลง 2 รอบติดกัน หรือไม่มีความยาวแต่เล่นมาเกิน 30 วิ */
export function neverEnds(at: { position: number; duration: number } | null, endPolls: number): { live: boolean; endPolls: number } {
  if (!at) return { live: false, endPolls };
  if (at.duration <= 0) return { live: at.position > 30, endPolls };
  if (at.position < at.duration - 2) return { live: false, endPolls: 0 };
  return { live: endPolls + 1 >= 2, endPolls: endPolls + 1 };
}

export type PlayerDecision = 'interrupt' | 'next' | 'check-live' | 'none';
export function playerDecision(state: { interrupt: boolean; waitingOnBase: boolean; upcoming: unknown[] }, playing: boolean): PlayerDecision {
  if (state.interrupt) return 'interrupt';
  if (!playing && state.upcoming.length > 0) return 'next';
  return state.waitingOnBase ? 'check-live' : 'none';
}

export interface PlaybackReport { videoId: string; state: 'playing' | 'paused'; position: number; at: number }
/** รายงานจอลูกค้าเฉพาะตอนหยุด/เล่นต่อ/เลื่อนเพลง — เล่นต่อเนื่องตามปกติไม่ยิงเซิร์ฟเวอร์ */
export function playbackReport(last: PlaybackReport | null, next: PlaybackReport): { send: boolean; last: PlaybackReport } {
  if (last && last.videoId === next.videoId && last.state === next.state) {
    const expected = next.state === 'playing' ? last.position + (next.at - last.at) / 1000 : last.position;
    if (Math.abs(expected - next.position) < 2) return { send: false, last };
  }
  const fresh = !last || last.videoId !== next.videoId;
  return { send: !(fresh && next.state === 'playing' && next.position < 3), last: next };
}

export function durationText(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
export const thumbnail = (videoId: string | null | undefined) => videoId && VIDEO_ID_RE.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : null;

/** หน้าเว็บของเครื่องเล่นเปิดได้เฉพาะหน้าเปล่าของเราและกรอบฝังของ YouTube — แตะลิงก์ในวิดีโอแล้วไม่พาออกจากเครื่องเล่น */
export function allowedPlayerUrl(url: string, base: string, topFrame = true): boolean {
  if (url === 'about:blank' || url === base || url === `${base}/`) return true;
  return !topFrame || /^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test(url);
}

/** คำสั่งไปหน้าเครื่องเล่น — ค่าที่ส่งผ่าน JSON.stringify และตรวจรหัสวิดีโอก่อนเสมอ */
export function playerCommand(command: 'load' | 'play' | 'pause' | 'unmute', videoId?: string): string {
  if (command === 'load' && (!videoId || !VIDEO_ID_RE.test(videoId))) throw new Error('รหัสวิดีโอไม่ถูกต้อง');
  return `window.storeosMusic&&window.storeosMusic(${JSON.stringify(command)},${JSON.stringify(videoId ?? null)});true;`;
}

export function playerHtml(base: string): string {
  return `<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><style>html,body,#p{margin:0;width:100%;height:100%;background:#000;overflow:hidden}iframe{border:0}</style></head><body><div id="p"></div><script>
(function(){
var player=null,send=function(m){window.ReactNativeWebView.postMessage(JSON.stringify(m));};
function at(type){try{var d=player.getVideoData()||{};send({type:type,videoId:d.video_id||'',position:player.getCurrentTime()||0,duration:player.getDuration()||0,muted:!!(player.isMuted&&player.isMuted())||player.getVolume()===0});}catch(e){}}
function loud(){player.unMute();player.setVolume(100);}
window.storeosMusic=function(c,id){if(!player)return;if(c==='load'){loud();player.loadVideoById(id);}else if(c==='play')player.playVideo();else if(c==='unmute'){loud();at('tick');}else player.pauseVideo();};
window.onYouTubeIframeAPIReady=function(){player=new YT.Player('p',{width:'100%',height:'100%',playerVars:{autoplay:1,controls:1,rel:0,playsinline:1,fs:0,origin:${JSON.stringify(base)}},events:{
onReady:function(){send({type:'ready'});},
onStateChange:function(e){if(e.data===0)send({type:'ended'});else if(e.data===1)at('playing');else if(e.data===2)at('paused');},
onError:function(){send({type:'error'});}}});};
setInterval(function(){if(player&&player.getVideoData)at('tick');},5000);
var s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';s.onerror=function(){setTimeout(function(){location.reload();},15000);};document.body.appendChild(s);
})();
</script></body></html>`;
}
