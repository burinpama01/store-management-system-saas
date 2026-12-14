import type { NativeLine } from '../../../../src/modules/native-pos/contracts';
import type { NativeOnlineOrder, NativeOnlineStatus, NativePrepStatus, NativePrinterRef, NativeStationClaim, NativeStationTicket } from '../../../../src/modules/native-pos/parity-contracts';
import { totalSatang, type Draft } from './cart';

export const PARITY_POLL_MS = 15000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** รายการที่ส่งให้เซิร์ฟเวอร์ (ไม่มีราคา — เซิร์ฟเวอร์คิดเอง) พร้อมแพ็กที่เลือก */
export function checkoutLines(lines: NativeLine[]) {
  return lines.map(({ productId, variantId, optionIds, quantity, note, passId }) => ({ productId, variantId, optionIds, quantity, note, ...(passId ? { passId } : {}) }));
}

/** ยอดในเครื่องไม่รวมบรรทัดใช้แพ็ก (ราคาส่วนต่างตัวเลือกคิดที่เซิร์ฟเวอร์ตอนตรวจยอด) */
export function localTotalSatang(draft: Draft) {
  totalSatang(draft); // ตรวจความถูกต้องของทุกบรรทัด (โยน error ถ้าข้อมูลบิลเสีย) ก่อนคิดยอด
  return draft.lines.reduce((sum, line) => sum + (line.passId ? 0 : line.quantity * line.unitSatang), 0);
}

/** ใช้แพ็ก/เลิกใช้แพ็กกับบรรทัดหนึ่ง — คีย์ใหม่กันไปรวมกับบรรทัดราคาเต็มของเมนูเดียวกัน */
export function setLinePass(draft: Draft, key: string, passId: string | null): Draft {
  if (draft.parking || draft.resuming) throw new Error('ตรวจผลบิลพักก่อนแก้รายการ');
  if (passId !== null && !UUID.test(passId)) throw new Error('แพ็กไม่ถูกต้อง');
  const line = draft.lines.find(item => item.key === key);
  if (!line) throw new Error('ไม่พบรายการ');
  // คีย์นี้ใช้ในเครื่องเท่านั้น (กันรวมบรรทัด) ไม่ได้ส่งไปเซิร์ฟเวอร์
  const baseKey = line.key.replace(/^pass:[^|]+\|/, '');
  const nextKey = passId ? `pass:${passId}|${baseKey}` : baseKey;
  if (nextKey !== line.key && draft.lines.some(item => item.key === nextKey)) throw new Error('มีรายการนี้แบบเดียวกันอยู่แล้ว ปรับจำนวนที่รายการเดิมแทน');
  const { passId: _old, ...rest } = line;
  const next: NativeLine = passId ? { ...rest, key: nextKey, passId } : { ...rest, key: nextKey };
  return { ...draft, revision: draft.revision + 1, lines: draft.lines.map(item => item.key === key ? next : item) };
}

export function clearPasses(draft: Draft): Draft {
  if (!draft.lines.some(line => line.passId)) return draft;
  return draft.lines.filter(line => line.passId).reduce((next, line) => setLinePass(next, line.key, null), draft);
}

export function passCreditsUsed(draft: Draft, passId: string) {
  return draft.lines.reduce((sum, line) => sum + (line.passId === passId ? line.quantity : 0), 0);
}

export const PREP_LABEL: Record<NativePrepStatus, string> = { new: 'รอครัวรับ', preparing: 'กำลังทำ', ready: 'พร้อมเสิร์ฟ', served: 'เสิร์ฟแล้ว', done: 'เสร็จ' };
/** ปุ่มถัดไปของคิวครัว (ตามกระดานออเดอร์ QR บนเว็บ) */
export function nextPrep(status: NativePrepStatus): { to: 'preparing' | 'ready' | 'served'; label: string } | null {
  if (status === 'new') return { to: 'preparing', label: 'รับออเดอร์' };
  if (status === 'preparing') return { to: 'ready', label: 'ทำเสร็จ พร้อมเสิร์ฟ' };
  if (status === 'ready') return { to: 'served', label: 'เสิร์ฟแล้ว' };
  return null;
}

export const ONLINE_ACTION_LABEL: Partial<Record<NativeOnlineStatus, string>> = {
  accepted: 'รับออเดอร์', preparing: 'เริ่มทำ', ready: 'พร้อมให้ลูกค้ารับ', out_for_delivery: 'ออกไปส่ง',
  completed: 'สำเร็จ', refund_pending: 'ยกเลิก (คืนเงิน)', refunded: 'คืนเงินแล้ว', delivery_failed: 'ส่งไม่สำเร็จ/ยกเลิก',
};
/** ขั้นที่ต้องถามข้อมูลเพิ่มก่อนกด */
export function onlineActionNeeds(order: Pick<NativeOnlineOrder, 'paymentMethod' | 'status'>, to: NativeOnlineStatus): 'rider' | 'cod' | 'reason' | null {
  if (to === 'out_for_delivery') return 'rider';
  if (to === 'completed' && order.paymentMethod === 'cod' && order.status === 'out_for_delivery') return 'cod';
  if (to === 'refund_pending' || to === 'delivery_failed') return 'reason';
  return null;
}

export function parseBaht(text: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(text.trim())) return null;
  const value = Math.round(Number(text.trim()) * 100);
  return Number.isSafeInteger(value) ? value : null;
}

export interface StationPrintDeps {
  claim: (sourceKey: string) => Promise<NativeStationClaim>;
  /** วาด+ส่งตั๋วไปเครื่องหนึ่ง — failed = ยังไม่ได้ส่งอะไรออกไป, unknown = ต่อได้แล้วแต่ไม่รู้ว่าออกครบไหม */
  print: (ticket: NativeStationTicket, printer: NativePrinterRef, backup: boolean) => Promise<{ outcome: 'printed' | 'failed' | 'unknown'; error: string | null }>;
  report: (sourceKey: string, outcome: 'printed' | 'failed' | 'unknown', error: string | null, failover: boolean) => Promise<void>;
}
export interface StationPrintSummary { printed: number; skipped: number; failover: string[]; uncertain: string[]; failed: Array<{ station: string; error: string }> }

/**
 * ตั๋วครัวทีละสถานี: จองที่เซิร์ฟเวอร์ก่อน (จออื่นจองแล้ว = ไม่พิมพ์ซ้ำ) → พิมพ์เครื่องสถานี →
 * ไม่ติด = เครื่องสำรองหน้าร้าน (ถ้าร้านเปิด) → รายงานผลให้เซิร์ฟเวอร์ปลดหรือปิดการจอง
 * ไม่ทราบผล (ส่งไปแล้วแต่ไม่รู้ว่าออก) ห้ามส่งซ้ำอัตโนมัติ — ให้คนดูที่ครัวก่อน
 */
export async function printStationTickets(tickets: NativeStationTicket[], deps: StationPrintDeps): Promise<StationPrintSummary> {
  const summary: StationPrintSummary = { printed: 0, skipped: 0, failover: [], uncertain: [], failed: [] };
  for (const ticket of tickets) {
    let claim: NativeStationClaim;
    try { claim = await deps.claim(ticket.sourceKey); }
    catch (error) { summary.failed.push({ station: ticket.stationName, error: error instanceof Error ? error.message : 'จองตั๋วครัวไม่สำเร็จ' }); continue; }
    if (claim.mode === 'hub') { summary.failed.push({ station: ticket.stationName, error: 'ร้านใช้ Print Hub — ตั๋วครัวจากแอปพิมพ์ไม่ได้' }); continue; }
    if (claim.claim === 'skip' || claim.claim === 'taken') { if (claim.status === 'unknown') summary.uncertain.push(ticket.stationName); else summary.skipped++; continue; }
    if (claim.claim !== 'mine' || !claim.printer) { summary.failed.push({ station: ticket.stationName, error: claim.error ?? 'จองตั๋วครัวไม่สำเร็จ' }); continue; }
    let outcome = await safePrint(deps, ticket, claim.printer, false);
    let failover = false;
    if (outcome.outcome === 'failed' && claim.fallbackPrinter) {
      failover = true;
      const backup = await safePrint(deps, ticket, claim.fallbackPrinter, true);
      outcome = backup.outcome === 'printed' ? backup : { outcome: backup.outcome, error: `เครื่องครัว: ${outcome.error ?? '-'} · เครื่องสำรอง: ${backup.error ?? '-'}` };
    }
    await deps.report(ticket.sourceKey, outcome.outcome, outcome.error, failover).catch(() => undefined);
    if (outcome.outcome === 'printed') { summary.printed++; if (failover) summary.failover.push(ticket.stationName); }
    else if (outcome.outcome === 'unknown') summary.uncertain.push(ticket.stationName);
    else summary.failed.push({ station: ticket.stationName, error: outcome.error ?? 'พิมพ์ไม่สำเร็จ' });
  }
  return summary;
}
async function safePrint(deps: StationPrintDeps, ticket: NativeStationTicket, printer: NativePrinterRef, backup: boolean): Promise<{ outcome: 'printed' | 'failed' | 'unknown'; error: string | null }> {
  if (!printer.host || !printer.port) return { outcome: 'failed', error: 'เครื่องพิมพ์ USB ต่อกับคอมพิวเตอร์ร้าน แอปพิมพ์ตรงไม่ได้' };
  try { return await deps.print(ticket, printer, backup); }
  catch (error) { return { outcome: 'failed', error: error instanceof Error ? error.message : 'พิมพ์ไม่สำเร็จ' }; }
}

export function stationSummaryText(summary: StationPrintSummary, unrouted = 0): string {
  const parts: string[] = [];
  if (summary.printed) parts.push(`พิมพ์ตั๋วครัวแล้ว ${summary.printed} สถานี`);
  if (summary.failover.length) parts.push(`เครื่อง ${summary.failover.join(', ')} ไม่ตอบ — ตั๋วออกที่เครื่องหน้าร้านแทน ส่งเข้าครัวด้วย`);
  if (summary.skipped) parts.push(`อีก ${summary.skipped} สถานีมีจออื่นพิมพ์แล้ว`);
  if (summary.uncertain.length) parts.push(`ตั๋ว ${summary.uncertain.join(', ')} ไม่ทราบผล — ตรวจที่ครัวก่อนพิมพ์ซ้ำ`);
  if (summary.failed.length) parts.push(`พิมพ์ไม่สำเร็จ: ${summary.failed.map(f => `${f.station} (${f.error})`).join(', ')}`);
  if (unrouted) parts.push(`${unrouted} ชิ้นไม่มีสถานีครัว`);
  return parts.join(' · ');
}
