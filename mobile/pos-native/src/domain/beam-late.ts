/**
 * บิลที่เปลี่ยนวิธีชำระจาก Beam แล้ว: Beam ยกเลิก QR พร้อมเพย์ไม่ได้ ลูกค้าจึงอาจจ่าย QR เดิมทีหลัง
 * ตรวจซ้ำแบบจำกัดครั้ง (ไม่ถามวน): ~2 นาทีหลังเปลี่ยน และ ~1.5 นาทีหลัง QR หมดอายุ · ปิดแอปไปแล้วเปิดใหม่ = ตรวจทันที
 */
export interface LateBeam { storeId: string; userId: string; operationId: string; totalSatang: number; due: number[]; failures: number }
export const LATE_BEAM_KEY = 'storeos.beam-late.v1';
export const LATE_BEAM_MAX = 30;
const FIRST_MS = 2 * 60_000, AFTER_EXPIRY_MS = 90_000, FALLBACK_MS = 10 * 60_000, RETRY_MS = 5 * 60_000, MAX_FAILURES = 6;

export function lateBeam(input: { storeId: string; userId: string; operationId: string; totalSatang: number; expiresAt: string | null | undefined }, now: number): LateBeam {
  const expiry = input.expiresAt ? Date.parse(input.expiresAt) : NaN;
  const last = Number.isFinite(expiry) && expiry > now ? expiry + AFTER_EXPIRY_MS : now + FALLBACK_MS;
  return { storeId: input.storeId, userId: input.userId, operationId: input.operationId, totalSatang: input.totalSatang, due: [now + FIRST_MS, Math.max(last, now + FIRST_MS + AFTER_EXPIRY_MS)], failures: 0 };
}

export function restoreLateBeams(raw: string | null): LateBeam[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(list) ? list.filter((item): item is LateBeam => !!item && typeof item.storeId === 'string' && typeof item.userId === 'string' && typeof item.operationId === 'string' && Number.isSafeInteger(item.totalSatang) && Array.isArray(item.due) && item.due.length > 0 && item.due.every(Number.isFinite) && Number.isSafeInteger(item.failures)).slice(-LATE_BEAM_MAX) : [];
  } catch { return []; }
}

/** รายการถัดไปของร้านและผู้ใช้นี้ (เซิร์ฟเวอร์ยอมให้คนที่สร้าง QR ตรวจเท่านั้น) */
export function nextLateBeam(list: LateBeam[], storeId: string, userId: string): LateBeam | null {
  return list.filter(item => item.storeId === storeId && item.userId === userId).sort((a, b) => a.due[0]! - b.due[0]!)[0] ?? null;
}

/** ผลตรวจ → รายการที่เหลือ: เงินเข้าแล้ว/ครบรอบ = เอาออก · ถามไม่สำเร็จ = ลองใหม่อีก 5 นาที ไม่เกิน 6 ครั้ง */
export function afterLateCheck(list: LateBeam[], operationId: string, result: 'late' | 'clear' | 'failed', now: number): LateBeam[] {
  return list.flatMap(item => {
    if (item.operationId !== operationId) return [item];
    if (result === 'late') return [];
    if (result === 'failed') return item.failures + 1 >= MAX_FAILURES ? [] : [{ ...item, failures: item.failures + 1, due: [now + RETRY_MS, ...item.due.slice(1).map(at => Math.max(at, now + RETRY_MS + AFTER_EXPIRY_MS))] }];
    // เปิดแอปหลังเลยรอบสุดท้ายไปแล้ว: ตรวจครั้งเดียวครอบคลุมทุกรอบที่ผ่านมา
    const due = item.due.slice(1).filter(at => at > now);
    return due.length ? [{ ...item, due }] : [];
  });
}
