// ตั้งค่าต่อเครื่องพิมพ์ (แผน Print Hub Reduction v1 — R3d) — ใช้ได้ทั้ง client และ server
//
// feedLines    = บรรทัดว่างเพิ่มก่อนตัดกระดาษ (0–10) — แทรก ESC d n หน้าคำสั่งตัด GS V ท้ายงาน
// ticketCopies = จำนวนสำเนาตั๋วครัว (1–5) — ทำซ้ำทั้งงาน (รวมคำสั่งตัด) แบบเดียวกับ print_copies ของใบเสร็จ
//
// ต้องใช้กับ "งาน 1 ชุด" เท่านั้น: ไบต์รูปภาพ raster อาจมีลำดับ 1D 56 41 ปนอยู่ จึงไม่ค้นคำสั่งตัดกลางงาน
// ดูเฉพาะ 4 ไบต์ท้าย (ตัวสร้างทุกตัวจบด้วย GS V A 3 — escpos.ts CMD.CUT / escpos-raster.ts wrapRasterJob)

export const MAX_FEED_LINES = 10;
export const MAX_TICKET_COPIES = 5;

export interface PrinterLayout {
  readonly feedLines?: number | null;
  readonly ticketCopies?: number | null;
}

export function normalizeFeedLines(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX_FEED_LINES, Math.max(0, Math.floor(n)));
}

export function normalizeTicketCopies(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_TICKET_COPIES, Math.max(1, Math.floor(n)));
}

const GS = 0x1d;
const ESC = 0x1b;

/** แทรกบรรทัดว่างก่อนคำสั่งตัดท้ายงาน (ไม่มีคำสั่งตัด = ต่อท้าย) */
export function withExtraFeed(job: Uint8Array, feedLines: unknown): Uint8Array {
  const lines = normalizeFeedLines(feedLines);
  if (lines === 0) return job;
  const feed = [ESC, 0x64, lines];
  const n = job.length;
  // ตัวสร้างของเราจบด้วย GS V A 3 เท่านั้น — เช็คครบ 4 ไบต์ กันแทรกกลางข้อมูลรูปที่บังเอิญตรง 3 ไบต์
  const endsWithCut = n >= 4 && job[n - 4] === GS && job[n - 3] === 0x56 && job[n - 2] === 0x41 && job[n - 1] === 0x03;
  const at = endsWithCut ? n - 4 : n;
  const out = new Uint8Array(n + feed.length);
  out.set(job.subarray(0, at), 0);
  out.set(feed, at);
  out.set(job.subarray(at), at + feed.length);
  return out;
}

export function repeatJob(job: Uint8Array, copies: number): Uint8Array {
  if (copies <= 1) return job;
  const out = new Uint8Array(job.length * copies);
  for (let i = 0; i < copies; i += 1) out.set(job, i * job.length);
  return out;
}

/** ตั๋วครัว 1 ใบ → บรรทัดว่าง + จำนวนสำเนาตามเครื่องพิมพ์ */
export function applyTicketLayout(job: Uint8Array, layout: PrinterLayout | null | undefined): Uint8Array {
  if (!layout) return job;
  return repeatJob(withExtraFeed(job, layout.feedLines), normalizeTicketCopies(layout.ticketCopies));
}

function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** ตั๋วครัว base64 1 ใบ → base64 ที่ใส่บรรทัดว่าง/สำเนาแล้ว (ไม่ได้ตั้งค่า = คืนตัวเดิม) */
export function applyTicketLayoutBase64(b64: string, layout: PrinterLayout | null | undefined): string {
  if (!layout || (normalizeFeedLines(layout.feedLines) === 0 && normalizeTicketCopies(layout.ticketCopies) === 1)) return b64;
  return encodeBase64(applyTicketLayout(decodeBase64(b64), layout));
}
