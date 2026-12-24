/**
 * หน้ารออนุมัติ (A1) — รวมคำขอหลายแบบเป็นรายการเดียว
 * ไฟล์นี้เป็น pure function ล้วน (ทดสอบได้ ไม่แตะฐานข้อมูล)
 */

export type ApprovalKind = "backdate" | "advance" | "leave";
export type ApprovalState = "pending" | "approved" | "rejected" | "cancelled";

export interface ApprovalField {
  label: string;
  value: string;
}

export interface ApprovalItem {
  kind: ApprovalKind;
  id: string;
  userId: string;
  employeeName: string;
  state: ApprovalState;
  /** หัวรายการ เช่น "เบิกเงิน" */
  title: string;
  /** ตัวเลขเด่นด้านขวา เช่น ฿500 หรือ 09:00–18:00 */
  highlight: string;
  /** บรรทัดเล็กใต้ชื่อ */
  subtitle: string;
  fields: ApprovalField[];
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  /** คำขอของผู้ที่กำลังเปิดดูเอง — อนุมัติเองไม่ได้ */
  isOwn: boolean;
  /** เบิกเงิน: ยอดและวิธีรับ ใช้ถามย้ำก่อนยืนยัน */
  amount?: number;
  payMethod?: "cash" | "transfer";
  /** ลา: มีรูปแนบให้เปิดดู */
  hasImage?: boolean;
  /** ลา: คนอื่นที่ลาทับช่วงเดียวกัน */
  overlap?: string | null;
}

export const APPROVAL_KIND_LABEL: Record<ApprovalKind, string> = {
  backdate: "ลงเวลาย้อนหลัง",
  advance: "เบิกเงิน",
  leave: "ลา",
};

export type LeaveType = "sick" | "personal" | "vacation";

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  sick: "ลาป่วย",
  personal: "ลากิจ",
  vacation: "ลาพักร้อน",
};

export const APPROVAL_STATE_LABEL: Record<ApprovalState, string> = {
  pending: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  rejected: "ปฏิเสธ",
  cancelled: "ยกเลิก",
};

export function formatBahtShort(n: number): string {
  return `฿${n.toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

const formatterCache = new Map<string, ReturnType<typeof buildFormatters>>();

function makeFormatters(timezone: string) {
  const tz = timezone || "Asia/Bangkok";
  let f = formatterCache.get(tz);
  if (!f) {
    f = buildFormatters(tz);
    formatterCache.set(tz, f);
  }
  return f;
}

function buildFormatters(tz: string) {
  const time = new Intl.DateTimeFormat("th-TH", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  const dateTime = new Intl.DateTimeFormat("th-TH", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const dayOnly = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return {
    time: (iso: string) => time.format(new Date(iso)),
    dateTime: (iso: string) => dateTime.format(new Date(iso)),
    /** วันที่แบบ YYYY-MM-DD (ไม่มีเวลา) */
    day: (ymd: string) => dayOnly.format(new Date(`${ymd}T00:00:00Z`)),
  };
}

export interface BackdateInput {
  id: string;
  userId: string;
  employeeName: string;
  attendanceRecordId: string | null;
  date: string;
  clockInAt: string;
  clockOutAt: string;
  note: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export function backdateToItem(r: BackdateInput, viewerUserId: string, timezone: string): ApprovalItem {
  const f = makeFormatters(timezone);
  const forgotOut = r.attendanceRecordId !== null;
  const inT = f.time(r.clockInAt);
  const outT = f.time(r.clockOutAt);
  return {
    kind: "backdate",
    id: r.id,
    userId: r.userId,
    employeeName: r.employeeName || "พนักงาน",
    state: r.status,
    title: APPROVAL_KIND_LABEL.backdate,
    highlight: forgotOut ? `ออก ${outT}` : `${inT}–${outT}`,
    subtitle: `${f.day(r.date)} · ${forgotOut ? "ลืมกดออกงาน" : "ไม่ได้ลงเวลาทั้งวัน"}`,
    fields: [
      { label: "วันที่", value: f.day(r.date) },
      ...(forgotOut ? [] : [{ label: "เข้างาน", value: inT }]),
      { label: "ออกงาน", value: outT },
      { label: "ประเภท", value: forgotOut ? "ลืมกดออกงาน (ขอเฉพาะเวลาออก)" : "ไม่ได้ลงเวลาทั้งวัน" },
      { label: "เหตุผล", value: r.note?.trim() || "—" },
      { label: "ส่งเมื่อ", value: f.dateTime(r.createdAt) },
    ],
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    isOwn: r.userId === viewerUserId,
  };
}

export interface AdvanceInput {
  id: string;
  userId: string;
  status: "pending" | "paid" | "rejected" | "cancelled";
  requestedAmount: number;
  approvedAmount: number | null;
  reason: string | null;
  payMethod: "cash" | "transfer" | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export function advanceToItem(r: AdvanceInput, employeeName: string, viewerUserId: string, timezone: string): ApprovalItem {
  const f = makeFormatters(timezone);
  const method = r.payMethod ?? "cash";
  const methodLabel = method === "cash" ? "เงินสด" : "โอน";
  const shown = r.status === "paid" && r.approvedAmount !== null ? r.approvedAmount : r.requestedAmount;
  return {
    kind: "advance",
    id: r.id,
    userId: r.userId,
    employeeName: employeeName || "พนักงาน",
    state: r.status === "paid" ? "approved" : r.status,
    title: APPROVAL_KIND_LABEL.advance,
    highlight: formatBahtShort(shown),
    subtitle: `${methodLabel} · ส่งเมื่อ ${f.dateTime(r.createdAt)}`,
    fields: [
      { label: "ยอดที่ขอ", value: formatBahtShort(r.requestedAmount) },
      ...(r.status === "paid" && r.approvedAmount !== null && r.approvedAmount !== r.requestedAmount
        ? [{ label: "ยอดที่จ่าย", value: formatBahtShort(r.approvedAmount) }]
        : []),
      { label: "รับเงินแบบ", value: methodLabel },
      { label: "เหตุผล", value: r.reason?.trim() || "—" },
      { label: "ส่งเมื่อ", value: f.dateTime(r.createdAt) },
    ],
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    isOwn: r.userId === viewerUserId,
    amount: r.requestedAmount,
    payMethod: method,
  };
}

export interface LeaveInput {
  id: string;
  userId: string;
  employeeName: string;
  leaveType: LeaveType;
  dateFrom: string;
  dateTo: string;
  reason: string | null;
  hasImage: boolean;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

/** จำนวนวันรวมวันแรกและวันสุดท้าย */
export function leaveDayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function leaveToItem(r: LeaveInput, viewerUserId: string, timezone: string, overlap: string | null = null, worked: LeaveWorkedInfo | null = null): ApprovalItem {
  const f = makeFormatters(timezone);
  const days = leaveDayCount(r.dateFrom, r.dateTo);
  const range = r.dateFrom === r.dateTo ? f.day(r.dateFrom) : `${f.day(r.dateFrom)} – ${f.day(r.dateTo)}`;
  return {
    kind: "leave",
    id: r.id,
    userId: r.userId,
    employeeName: r.employeeName || "พนักงาน",
    state: r.status,
    title: LEAVE_TYPE_LABEL[r.leaveType],
    highlight: `${days} วัน`,
    subtitle: `${range}${r.hasImage ? " · มีรูปแนบ" : ""}${worked?.today ? ` · วันนี้เข้างาน ${worked.today}` : ""}`,
    fields: [
      { label: "วันที่ลา", value: `${range} (${days} วัน)` },
      ...(worked?.today ? [{ label: "วันนี้เข้างาน", value: worked.today }] : []),
      ...(worked?.earlier ? [{ label: "วันที่มาทำงาน", value: worked.earlier }] : []),
      { label: "เหตุผล", value: r.reason?.trim() || "—" },
      { label: "ส่งเมื่อ", value: f.dateTime(r.createdAt) },
    ],
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    isOwn: r.userId === viewerUserId,
    hasImage: r.hasImage,
    overlap,
  };
}

export interface LeaveWorkedInfo {
  /** เช่น "09:02 ยังไม่ออกงาน" หรือ "09:02–12:30" */
  today: string | null;
  /** วันก่อนหน้านี้ในช่วงที่ขอลา ซึ่งมีการเข้างาน */
  earlier: string | null;
}

/** วันที่ขอลาแต่มีการเข้างานอยู่แล้ว — ผู้อนุมัติต้องรู้ก่อนกด (null = ไม่มี) */
export function describeLeaveWorked(
  request: Pick<LeaveInput, "userId" | "dateFrom" | "dateTo">,
  records: { userId: string; date: string; clockInAt: string; clockOutAt: string | null }[],
  today: string,
  timezone: string,
): LeaveWorkedInfo | null {
  const f = makeFormatters(timezone);
  const mine = records
    .filter((r) => r.userId === request.userId && r.date >= request.dateFrom && r.date <= request.dateTo && r.date <= today)
    .sort((a, b) => a.clockInAt.localeCompare(b.clockInAt));
  if (mine.length === 0) return null;
  const span = (r: (typeof mine)[number]) =>
    r.clockOutAt ? `${f.time(r.clockInAt)}–${f.time(r.clockOutAt)}` : `${f.time(r.clockInAt)} ${r.date === today ? "ยังไม่ออกงาน" : "ไม่ได้กดออกงาน"}`;
  const todayText = mine.filter((r) => r.date === today).map(span).join(", ");
  const earlierText = mine.filter((r) => r.date < today).map((r) => `${f.day(r.date)} ${span(r)}`).join(", ");
  return { today: todayText || null, earlier: earlierText || null };
}

/**
 * คนอื่นที่ลาทับช่วงของคำขอนี้ — บอกผู้อนุมัติก่อนกดยืนยัน (null = ไม่มี)
 * แยกคนที่อนุมัติแล้วกับคนที่ยังรออนุมัติ เพราะผู้อนุมัติยังเลือกได้ว่าจะให้ใครลา
 */
export function describeLeaveOverlap(
  request: Pick<LeaveInput, "userId" | "dateFrom" | "dateTo">,
  approved: { userId: string; employeeName: string; date: string }[],
  pending: Pick<LeaveInput, "userId" | "employeeName" | "dateFrom" | "dateTo">[] = [],
): string | null {
  const onLeave = new Map<string, string>();
  for (const l of approved) {
    if (l.userId !== request.userId && l.date >= request.dateFrom && l.date <= request.dateTo) onLeave.set(l.userId, l.employeeName);
  }
  const waiting = new Map<string, string>();
  for (const r of pending) {
    if (r.userId !== request.userId && r.dateFrom <= request.dateTo && r.dateTo >= request.dateFrom) waiting.set(r.userId, r.employeeName);
  }
  const text = (label: string, names: Map<string, string>) => {
    const list = [...names.values()];
    return `${label} ${list.length} คน: ${list.slice(0, 3).join(", ")}${list.length > 3 ? " และคนอื่น" : ""}`;
  };
  const parts = [
    ...(onLeave.size ? [text("ช่วงนี้มีคนลาอยู่แล้ว", onLeave)] : []),
    ...(waiting.size ? [text("ขอลาช่วงเดียวกันและยังรออนุมัติ", waiting)] : []),
  ];
  return parts.length ? parts.join(" · ") : null;
}

/** รอ: เก่าสุดก่อน (ค้างนานสุดอยู่บน) · เสร็จแล้ว: ล่าสุดก่อน */
export function sortApprovalItems(items: ApprovalItem[], tab: "pending" | "done"): ApprovalItem[] {
  const key = (i: ApprovalItem) => (tab === "pending" ? i.createdAt : i.decidedAt ?? i.createdAt);
  return [...items].sort((a, b) => (tab === "pending" ? key(a).localeCompare(key(b)) : key(b).localeCompare(key(a))));
}
