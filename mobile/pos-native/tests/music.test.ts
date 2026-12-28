import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { PLAYER_HEIGHT, PLAYER_WIDTH, allowedPlayerUrl, audibleLevel, musicBarWidth, silentReason, stepVolume, durationText, neverEnds, parsePlayerEvent, playbackReport, playerCommand, playerDecision, playerHtml, thumbnail } from '../src/domain/music';

const read = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const id = 'dQw4w9WgXcQ', base = 'https://www.store-os.online';

describe('เครื่องเล่นเพลง', () => {
  it('ตัดสินใจเปลี่ยนเพลงเหมือนเว็บ', () => {
    const state = { interrupt: false, waitingOnBase: false, upcoming: [] as unknown[] };
    expect(playerDecision({ ...state, interrupt: true }, true)).toBe('interrupt');
    expect(playerDecision({ ...state, upcoming: [1] }, false)).toBe('next');
    expect(playerDecision({ ...state, upcoming: [1] }, true)).toBe('none');
    expect(playerDecision({ ...state, waitingOnBase: true, upcoming: [1] }, true)).toBe('check-live');
  });
  it('เพลง live ต้องติดท้ายสองรอบ เพลงปกติที่ใกล้จบไม่ถูกตัด', () => {
    expect(neverEnds(null, 1).live).toBe(false);
    const first = neverEnds({ position: 199, duration: 200 }, 0); expect(first).toEqual({ live: false, endPolls: 1 });
    expect(neverEnds({ position: 209, duration: 210 }, first.endPolls).live).toBe(true);
    expect(neverEnds({ position: 10, duration: 210 }, 1)).toEqual({ live: false, endPolls: 0 });
    expect(neverEnds({ position: 31, duration: 0 }, 0).live).toBe(true); expect(neverEnds({ position: 5, duration: 0 }, 0).live).toBe(false);
  });
  it('รายงานจอลูกค้าเฉพาะหยุด/เล่นต่อ/เลื่อน', () => {
    const start = playbackReport(null, { videoId: id, state: 'playing', position: 1, at: 0 }); expect(start.send).toBe(false);
    expect(playbackReport(start.last, { videoId: id, state: 'playing', position: 11, at: 10_000 }).send).toBe(false);
    expect(playbackReport(start.last, { videoId: id, state: 'playing', position: 60, at: 10_000 }).send).toBe(true);
    expect(playbackReport(start.last, { videoId: id, state: 'paused', position: 11, at: 10_000 }).send).toBe(true);
    expect(playbackReport(null, { videoId: id, state: 'playing', position: 40, at: 0 }).send).toBe(true);
  });
  it('ไม่รับข้อความหรือรหัสวิดีโอแปลกปลอม', () => {
    expect(parsePlayerEvent('x')).toBeNull(); expect(parsePlayerEvent('null')).toBeNull(); expect(parsePlayerEvent('{"type":"playing","videoId":"bad"}')).toBeNull();
    expect(parsePlayerEvent(JSON.stringify({ type: 'tick', videoId: id, position: 3, duration: null }))).toEqual({ type: 'tick', videoId: id, position: 3, duration: 0, muted: false });
    expect(() => playerCommand('load', '");alert(1)//')).toThrow(); expect(playerCommand('load', id)).toContain(`"${id}"`);
    expect(thumbnail('../../x')).toBeNull(); expect(durationText(3725)).toBe('1:02:05'); expect(durationText(65)).toBe('1:05');
  });
  it('หน้าเครื่องเล่นไม่พาออกไปเว็บอื่น และใช้ iframe API ของ YouTube', () => {
    expect(allowedPlayerUrl(`${base}/`, base)).toBe(true); expect(allowedPlayerUrl('about:blank', base)).toBe(true);
    expect(allowedPlayerUrl(`https://www.youtube.com/watch?v=${id}`, base)).toBe(false); expect(allowedPlayerUrl(`${base}/dashboard`, base)).toBe(false);
    expect(allowedPlayerUrl(`https://www.youtube.com/embed/${id}`, base)).toBe(true);
    const html = playerHtml(base); expect(html).toContain('https://www.youtube.com/iframe_api'); expect(html).toContain('playsinline:1'); expect(html).toContain('charset="UTF-8"');
  });
  it('แถบเพลงวาดเครื่องเล่นไม่ต่ำกว่า 200×200 แล้วย่อภาพ และไม่ซ่อนวิดีโอ', () => { expect(PLAYER_WIDTH).toBeGreaterThanOrEqual(200); expect(PLAYER_HEIGHT).toBeGreaterThanOrEqual(200); expect(musicBarWidth(1192)).toBe(460); expect(musicBarWidth(770)).toBe(460); expect(musicBarWidth(500)).toBe(320); });
  it('บอกสาเหตุที่เพลงไม่มีเสียง และเปิดเสียงให้พอดี', () => {
    const sound = { level: 0, max: 15, bluetooth: true };
    expect(silentReason(sound, false)).toBe('device'); expect(silentReason({ ...sound, level: 5 }, true)).toBe('player'); expect(silentReason({ ...sound, level: 5 }, false)).toBeNull(); expect(silentReason(null, false)).toBeNull();
    expect(audibleLevel(sound)).toBe(8); expect(stepVolume(sound, -1)).toBe(0); expect(stepVolume({ ...sound, level: 14 }, 1)).toBe(15);
    const html = playerHtml(base); expect(html).toContain('unMute()'); expect(html.indexOf('loud();player.loadVideoById')).toBeGreaterThan(0);
    expect(parsePlayerEvent(JSON.stringify({ type: 'playing', videoId: id, position: 1, duration: 2, muted: true }))).toMatchObject({ muted: true });
  });
  it('แถบเพลงอยู่ในหัวจอ ไม่ทับหน้าขาย และไม่ใช้สัญลักษณ์ที่เครื่องเก่าแสดงเป็นกล่อง', () => {
    const view = read('../src/MusicPlayer.tsx'), app = read('../App.tsx');
    expect(view).not.toMatch(/[⤢✥⏸⏭⏮▶]/); expect(app).toContain('reserve={musicBar && barInHeader'); expect(app).toContain('{musicBar && !barInHeader && <View style={{ height: MUSIC_BAR_HEIGHT }} />}');
  });
  it('มี WebView ตัวเดียว อยู่นอกแท็บ เพลงจึงเล่นต่อเมื่อกลับหน้าขาย และหยุดเมื่อแอปอยู่เบื้องหลัง', () => {
    const view = read('../src/MusicPlayer.tsx'), app = read('../App.tsx');
    expect(view.match(/<WebView /g)).toHaveLength(1); expect(view).toContain("next === 'background'"); expect(view).toContain('activateKeepAwakeAsync');
    expect(app.match(/<MusicPlayer /g)).toHaveLength(1); expect(app).toContain("open={tab === 'music'}"); expect(app).toContain('{parity?.music && !isDemo && session && <MusicPlayer');
    expect(app).not.toContain("tab === 'music' && parity?.music");
    expect(app.match(/parity\?\.music && !isDemo && <(Entry)?Button /g)).toHaveLength(1); expect(read('../src/domain/more-menu.ts')).toContain("[real('music'), { id: 'music'");
  });
});
