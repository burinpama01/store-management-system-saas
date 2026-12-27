import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { LATE_BEAM_MAX, afterLateCheck, lateBeam, nextLateBeam, restoreLateBeams } from '../src/domain/beam-late';

const T = 1_800_000_000_000, MIN = 60_000;
const input = { storeId: 's', userId: 'u', operationId: 'op', totalSatang: 6500 };

describe('เฝ้าเงิน Beam ที่เข้าทีหลัง', () => {
  it('ตรวจสองรอบ: 2 นาทีหลังเปลี่ยน และหลัง QR หมดอายุ', () => {
    expect(lateBeam({ ...input, expiresAt: new Date(T + 8 * MIN).toISOString() }, T).due).toEqual([T + 2 * MIN, T + 9.5 * MIN]);
    expect(lateBeam({ ...input, expiresAt: new Date(T - MIN).toISOString() }, T).due).toEqual([T + 2 * MIN, T + 10 * MIN]);
    expect(lateBeam({ ...input, expiresAt: null }, T).due).toEqual([T + 2 * MIN, T + 10 * MIN]);
    expect(lateBeam({ ...input, expiresAt: new Date(T + 1000).toISOString() }, T).due[1]).toBeGreaterThan(T + 2 * MIN);
  });
  it('จบเมื่อเงินเข้าหรือครบรอบ ไม่ถามวนไม่รู้จบ', () => {
    const list = [lateBeam({ ...input, expiresAt: null }, T)];
    expect(afterLateCheck(list, 'op', 'late', T + 2 * MIN)).toEqual([]);
    const second = afterLateCheck(list, 'op', 'clear', T + 2 * MIN);
    expect(second[0]!.due).toEqual([T + 10 * MIN]);
    expect(afterLateCheck(second, 'op', 'clear', T + 10 * MIN)).toEqual([]);
    expect(afterLateCheck(list, 'op', 'clear', T + 60 * MIN)).toEqual([]);
    let failing = list; let tries = 0;
    while (failing.length && tries < 50) { failing = afterLateCheck(failing, 'op', 'failed', failing[0]!.due[0]!); tries++; }
    expect(tries).toBe(6);
    expect(afterLateCheck(list, 'other', 'late', T)).toEqual(list);
  });
  it('อ่านรายการที่เก็บไว้ และตรวจเฉพาะร้านและผู้ใช้เดียวกัน', () => {
    const item = lateBeam({ ...input, expiresAt: null }, T);
    expect(restoreLateBeams(JSON.stringify([item, { bad: true }, null]))).toEqual([item]);
    expect(restoreLateBeams('{')).toEqual([]); expect(restoreLateBeams(null)).toEqual([]);
    expect(restoreLateBeams(JSON.stringify(Array(LATE_BEAM_MAX + 5).fill(item)))).toHaveLength(LATE_BEAM_MAX);
    expect(nextLateBeam([item], 's', 'u')).toBe(item);
    expect(nextLateBeam([item], 'x', 'u')).toBeNull(); expect(nextLateBeam([item], 's', 'x')).toBeNull();
  });
  it('แอปจดรายการก่อนปล่อยบิล และเรียกเฉพาะเมื่อเซิร์ฟเวอร์ปล่อยแล้ว', () => {
    const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    const body = app.slice(app.indexOf('async function changeBeamMethod'), app.indexOf('async function checkout('));
    expect(body.indexOf("'beam-cancel'")).toBeLessThan(body.indexOf('watchLateBeam('));
    expect(body.indexOf('!result.released')).toBeLessThan(body.indexOf('watchLateBeam('));
    expect(body.indexOf('watchLateBeam(')).toBeLessThan(body.indexOf('change(cart,null)'));
  });
});
