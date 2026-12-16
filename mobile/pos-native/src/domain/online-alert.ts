/**
 * แจ้งเตือนออเดอร์ออนไลน์ในแอป (แอปเปิดอยู่หน้าจอ) — ถาม `online-pending` ทุก 15 วิ เหมือนหน้า POS เว็บ
 * ออเดอร์ใหม่ = เสียง + สั่น + แถบแจ้ง · ยังไม่มีใครเปิดดู = เตือนซ้ำทุก 60 วิ
 * แตะ "เปิดดู"/"ปิดเสียง" หรืออยู่หน้าออนไลน์ = รับรู้แล้ว เงียบจนกว่าจะมีออเดอร์ใหม่
 */
export const ONLINE_ALERT_POLL_MS = 15_000;
export const ONLINE_ALERT_REMIND_MS = 60_000;

export type OnlinePendingSnapshot = { waiting: number; codes: string[] };
export type OnlineAlertState = {
  /** รหัสออเดอร์รอรับที่เห็นรอบก่อน (null = ยังไม่เคยถาม) */
  known: string[] | null;
  knownWaiting: number;
  /** รหัสที่ผู้ใช้รับรู้แล้ว */
  acked: string[];
  /** จำนวนรอรับตอนกดรับรู้ — ใช้กับออเดอร์ที่เกิน 5 ใบแรก (เซิร์ฟเวอร์ส่งรหัสมาแค่ 5) */
  ackedWaiting: number;
  lastChimeAt: number;
};
export type OnlineAlertBanner = { waiting: number; codes: string[] };

export const initialOnlineAlert = (): OnlineAlertState => ({ known: null, knownWaiting: 0, acked: [], ackedWaiting: 0, lastChimeAt: 0 });

/** ผลการถาม 1 รอบ → state ใหม่ + ควรส่งเสียงไหม + แถบที่ต้องแสดง */
export function onlineAlertStep(state: OnlineAlertState, pending: OnlinePendingSnapshot, now: number, viewingOnline: boolean): { state: OnlineAlertState; chime: boolean; banner: OnlineAlertBanner | null } {
  const codes = pending.codes;
  const waiting = Math.max(pending.waiting, codes.length);
  const seen: OnlineAlertState = { ...state, known: codes, knownWaiting: waiting };
  if (waiting === 0) return { state: { ...seen, acked: [], ackedWaiting: 0 }, chime: false, banner: null };
  if (viewingOnline) return { state: { ...seen, acked: codes, ackedWaiting: waiting }, chime: false, banner: null };
  const newCodes = state.known === null ? codes : codes.filter(code => !state.known!.includes(code));
  const grew = state.known === null || waiting > state.knownWaiting;
  // จำนวนไม่เพิ่ม แต่มีรหัสใหม่โผล่ใน 5 ใบแรก = ใบเก่าที่เลื่อนขึ้นมาแทนใบที่รับไปแล้ว — รับรู้แล้วถ้ารอบก่อนรับรู้ครบ
  const shifted = !grew && state.ackedWaiting >= state.knownWaiting ? newCodes : [];
  const acked = [...state.acked, ...shifted].filter(code => codes.includes(code));
  const ackedWaiting = Math.min(state.ackedWaiting, waiting);
  const unacked = codes.filter(code => !acked.includes(code));
  const hidden = Math.max(0, (waiting - codes.length) - Math.max(0, ackedWaiting - acked.length));
  const fresh = grew || newCodes.length > shifted.length;
  const open = unacked.length > 0 || hidden > 0;
  const chime = open && (fresh || now - state.lastChimeAt >= ONLINE_ALERT_REMIND_MS);
  return {
    state: { ...seen, acked, ackedWaiting, lastChimeAt: chime ? now : state.lastChimeAt },
    chime,
    banner: open ? { waiting, codes: unacked.length ? unacked : codes } : null,
  };
}

/** ผู้ใช้กดเปิดดู/ปิดเสียง — รับรู้ทุกใบที่รออยู่ตอนนี้ */
export function acknowledgeOnlineAlert(state: OnlineAlertState): OnlineAlertState {
  return { ...state, acked: state.known ?? [], ackedWaiting: state.knownWaiting };
}
