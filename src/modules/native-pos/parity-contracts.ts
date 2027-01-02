// สัญญาข้อมูลระหว่างแอป StoreOS POS (native) กับ mobile API — ฟีเจอร์เทียบเว็บ v2 (N1–N5)
// ตัวเลขเงินเป็นสตางค์ (จำนวนเต็ม) ทั้งหมด

import type { NativeDeliveryApp } from './contracts';

/** สวิตช์ฟีเจอร์ของร้านนี้ (คิดที่เซิร์ฟเวอร์ตามแพ็กเกจ/สิทธิ์/การตั้งค่า เหมือนหน้า POS เว็บ) */
export interface NativeParityConfig {
  promptpay: boolean;
  tables: boolean;
  /** Native table quick print ใหม่; server รุ่นเก่าไม่มี field นี้ */
  tableQuickPrint?: boolean;
  /** ผังโต๊ะที่ publish แล้ว; server รุ่นเก่าไม่มี field นี้ */
  floorPlan?: boolean;
  kitchen: boolean;
  /** ร้านเปิดพิมพ์ตั๋วครัวอัตโนมัติ + มีสถานีผูกเครื่องพิมพ์ */
  stationTickets: boolean;
  online: boolean;
  /** เตือนออเดอร์ QR ใหม่ในแอป (เสียงยาว): ร้านใช้ QR Ordering + มีโต๊ะ + ผู้ใช้มี orders.manage_qr; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  qrAlert?: boolean;
  memberCode: boolean;
  /** หน้าคนส่ง: ร้านเปิดสั่งออนไลน์ส่งถึงบ้าน (Enterprise) + ผู้ใช้มี pos.use; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  rider?: boolean;
  /** ลงเวลาเข้า-ออกงาน: ผู้ใช้มีสิทธิ์ attendance.clock; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  attendance?: boolean;
  /** พนักงานหน้างาน (ต่ำกว่า admin) + attendance.clock: หน้าแรกของแอป = ลงเวลา; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  attendanceHome?: boolean;
  /** ขอลา + คำขอของฉัน: ผู้ใช้มีสิทธิ์ attendance.clock; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  leave?: boolean;
  /** เครื่องเล่นเพลง: orders.manage_qr + แพ็กเกจมีขอเพลง + ใบอนุญาตอนุมัติแล้ว (เหมือน /player); ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  music?: boolean;
  /** หน้าสต็อกวัตถุดิบ + จุดแดงนับรายวัน: แพ็กเกจมีระบบสต็อก และสาขาเปิดคลังแล้ว (ผู้จัดการขึ้นไปเห็นก่อนเปิด); ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  stock?: boolean;
  /** งานหน้าร้าน (เช็กลิสต์) — สาขาเปิดระบบแล้วเท่านั้น */
  ops?: boolean;
  /** ปุ่มใช้เอง (พนักงานหรือเจ้าของกินเอง): สาขาเปิดคลังและเปิดบันทึกการใช้วัตถุดิบแล้ว; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  ownUse?: boolean;
  /** หน้าเบิกเงิน: attendance.clock + ร้านเปิดให้เบิกเงิน (เงื่อนไขเดียวกับเมนูบนเว็บ); ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  advance?: boolean;
  /** หน้ารายรับรายจ่าย: cashflow.record หรือ cashflow.view; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  finance?: boolean;
  /** หน้ารออนุมัติ + จุดแดง: ผู้ใช้มีสิทธิ์ attendance.manage (เจ้าของ/ผู้จัดการ); ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  approvals?: boolean;
  /** คำเตือนแพ็กเกจ (ใกล้หมด/ค้างชำระ) null = ไม่ต้องเตือน; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  billingNotice?: NativeBillingNotice | null;
  /** ผู้ใช้จัดการแพ็กเกจได้ (billing.manage) — ใช้เลือกข้อความ เจ้าของ vs พนักงาน */
  canManageBilling?: boolean;
  /** รุ่นแอป iOS ล่าสุด/ต่ำสุดที่รองรับ — แอปใช้ชวนอัปเดต; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  appUpdate?: NativeAppUpdate;
  /** รุ่นแอป Android (APK แจกผ่านเว็บ) ล่าสุด/ต่ำสุด — แอป Android ใช้ชวนอัปเดต; ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  appUpdateAndroid?: NativeAppUpdate;
  /** หัว/ท้ายใบเสร็จจากตั้งค่าใบเสร็จของร้าน (เหมือนเว็บ); ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  receipt?: NativeReceiptHeader;
  /** ปุ่มหักค่า GP แอปเดลิเวอรีที่ร้านตั้งไว้ (ว่าง = ไม่มีปุ่ม หรือผู้ใช้ไม่มีสิทธิ์ลดราคา); ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  deliveryApps?: NativeDeliveryApp[];
}

export interface NativeAppUpdate {
  /** build ล่าสุดที่ปล่อยแล้ว (iOS CFBundleVersion / Android versionCode) */
  latestBuild: number;
  /** ต่ำกว่านี้ต้องอัปเดต (เตือนทุกครั้ง) */
  minBuild: number;
  version: string;
  notes: string;
  /** https เท่านั้น */
  url: string;
}

export interface NativeReceiptHeader {
  storeName: string;
  /** https เท่านั้น */
  logoUrl: string | null;
  /** ที่อยู่ / โทร / เลขผู้เสียภาษี / ข้อความหัวใบ ตามลำดับเดียวกับเว็บ */
  lines: string[];
  footerText: string | null;
}

/** คำขอ 1 รายการ — ข้อความจัดรูปแบบจากเซิร์ฟเวอร์แล้ว (ตัวเดียวกับหน้า /approvals และ /my-leave ของเว็บ) */
export interface NativeApprovalItem {
  kind: 'backdate' | 'advance' | 'leave';
  id: string;
  employeeName: string;
  state: 'pending' | 'approved' | 'rejected' | 'cancelled';
  title: string;
  highlight: string;
  subtitle: string;
  fields: Array<{ label: string; value: string }>;
  decisionNote: string | null;
  /** คำขอของผู้ใช้เอง — อนุมัติเองไม่ได้ */
  isOwn: boolean;
  amountSatang?: number;
  payMethod?: 'cash' | 'transfer';
  hasImage?: boolean;
  overlap?: string | null;
}
export interface NativeApprovals { pending: NativeApprovalItem[]; done: NativeApprovalItem[]; errors: string[]; kinds: Array<NativeApprovalItem['kind']> }
export interface NativeApprovalsCount { pending: number }
export interface NativeAdvanceCap { availableSatang: number | null; cashShort: boolean }
export interface NativeMyRequests {
  today: string;
  requests: NativeApprovalItem[];
  /** เวลาเข้างานวันนี้ (HH:mm ตามเวลาร้าน) เมื่อยังไม่ได้กดออกงาน — เซิร์ฟเวอร์รุ่นเก่าไม่ส่งมา */
  workingSince?: string | null;
}

export interface NativeMyAdvanceRow {
  id: string;
  status: 'pending' | 'paid' | 'rejected' | 'cancelled';
  requestedSatang: number;
  approvedSatang: number | null;
  deductedSatang: number;
  reason: string | null;
  decisionNote: string | null;
  payMethod: 'cash' | 'transfer' | null;
  paidDate: string | null;
  createdDate: string;
}
/** หน้าเบิกเงินของฉัน (เหมือน /my-advance) — ไม่ส่งยอดเงินสดเต็มในลิ้นชักออกไป */
export type NativeMyAdvance = { enabled: false } | {
  enabled: true;
  cycle: { kind: 'monthly' | 'weekly'; start: string; end: string };
  hasProfile: boolean;
  workedDays: number;
  earnedSatang: number;
  weeklyPaidSatang: number;
  availableSatang: number;
  cashMaxSatang: number;
  cashSessionOpen: boolean;
  blockedReason: string | null;
  advances: NativeMyAdvanceRow[];
};

export interface NativeFinanceEntry {
  id: string;
  type: 'income' | 'expense';
  categoryName: string;
  amountSatang: number;
  paymentMethod: 'cash' | 'transfer';
  note: string | null;
  date: string;
  photos: number;
  mine: boolean;
}
/** หน้ารายรับรายจ่าย — ค่าเช่าถูกตัดออกจากหมวดและรายการแล้วถ้าผู้ใช้ไม่ใช่เจ้าของ/แอดมิน */
export interface NativeFinanceBackdateRequest {
  id: string; type: 'income' | 'expense'; categoryName: string; amountSatang: number;
  paymentMethod: 'cash' | 'transfer'; note: string | null; date: string; reason: string;
  status: 'pending' | 'approved' | 'rejected'; decisionNote: string | null; cashEffect?: 'current' | 'historical' | null; requesterName?: string; mine?: boolean;
}
export interface NativeFinance {
  today: string;
  canRecord: boolean;
  canView: boolean;
  /** ระบบเก็บรูปของรายการทั่วไปพร้อมใช้ */
  photos: boolean;
  /** สาขาเปิดแนบบิลหรือเปิดคลัง: ส่งบิลซื้อวัตถุดิบได้ */
  bills: boolean;
  /** รายจ่ายวัตถุดิบต้องลงผ่านบิลเท่านั้น */
  billsRequired: boolean;
  categories: Array<{ id: string; name: string; type: 'income' | 'expense' }>;
  entries: NativeFinanceEntry[];
  backdateRequests?: NativeFinanceBackdateRequest[];
  canApproveBackdates?: boolean;
  backdateError?: string | null;
}
export interface NativeFinanceBillOptions {
  stockOn: boolean;
  /** บิลเกินยอดนี้ต้องแนบรูป · null = บังคับเฉพาะบิลเขียนมือ */
  photoOverSatang: number | null;
  /** unit = หน่วยซื้อ · 1 หน่วยซื้อ = usagePerPurchase หน่วยใช้ · sizes = ขนาดที่เคยซื้อ ใหม่ → เก่า (เซิร์ฟเวอร์รุ่นเก่าไม่มีสามช่องหลัง) */
  ingredients: Array<{ id: string; name: string; unit: string; usageUnit?: string; usagePerPurchase?: number; sizes?: Array<{ billUnit: string; packSize: number }> }>;
  categories: Array<{ id: string; name: string }>;
  /** ให้ AI อ่านรูปบิลได้ (แพ็กเกจมี AI อ่านรูป และระบบ AI เปิดอยู่) */
  canScan?: boolean;
}
/** ผล AI อ่านบิลหนึ่งรูป — เป็นร่างให้คนตรวจ ยังไม่บันทึกอะไร */
export interface NativeBillScan {
  isBill: boolean;
  tone: 'ok' | 'warn' | 'error';
  note: string;
  supplierName: string;
  billNo: string;
  billDate: string | null;
  evidenceKind: 'receipt' | 'handwritten' | 'tax_invoice';
  /** บิลเงินเชื่อ */
  unpaid: boolean;
  discountSatang: number;
  vatSatang: number;
  /** ยอดรวมที่เขียนบนรูปนี้ null = อ่านไม่ได้ */
  totalSatang: number | null;
  lines: Array<{
    ingredientId: string | null; categoryId: string | null; name: string; rawName: string;
    qty: string; unit: string; packSize: string; size: string; sizeUnit: string; amount: string;
    /** ตัวเลขไม่ตรง หรือจับคู่จากชื่อคล้าย ต้องให้คนกดยืนยัน */
    check: boolean;
  }>;
}

export interface NativeMusicTrack { videoId: string; title: string; source: 'base' | 'request' }
export interface NativeMusicOpen { playerEnabled: boolean }
export interface NativeMusicQueueItem { id: string; title: string; videoId: string; durationSeconds?: number; isDonation: boolean; playNow: boolean }
export interface NativeMusicState {
  upcoming: NativeMusicQueueItem[];
  basePlaylist: Array<{ videoId: string; title: string }>;
  interrupt: boolean;
  waitingOnBase: boolean;
  interruptBaseOnRequest: boolean;
  customerScreenEnabled: boolean;
}
export interface NativeMusicHistoryItem { id: string; videoId: string | null; title: string; source: 'base' | 'request'; playedAt: string }
export interface NativeMusicSearchResult { videoId: string; title: string; thumbnailUrl?: string; durationSeconds?: number }

export interface NativePromptPayQr { imageUri: string; totalSatang: number }

export interface NativeTable {
  id: string;
  label: string;
  occupied: boolean;
  noExpiry: boolean;
  expiresAt: string | null;
  unpaidCount: number;
  unpaidSatang: number;
  status?: 'available' | 'occupied' | 'reserved' | 'cleaning';
  seats?: number | null;
  sessionStartedAt?: string | null;
}

export interface NativeTableOpen { tableId: string; label: string; qrUrl: string | null; qrImageUri: string | null; expiresAt: string | null }

export interface NativeTableBillLine { id: string; name: string; detail: string; quantity: number; totalSatang: number; voided: boolean }
export interface NativeTableBillOrder { id: string; number: string; prepStatus: string; totalSatang: number; lines: NativeTableBillLine[] }
export interface NativeTableBill {
  tableId: string;
  label: string;
  orders: NativeTableBillOrder[];
  /** ตั๋ว POS ที่ผูกโต๊ะ (สร้างจากเว็บ) — แสดงยอดรวมให้รู้ว่าจะถูกเก็บเงินด้วย */
  ticketSatang: number;
  ticketCount: number;
  grandTotalSatang: number;
  /** ยังมีออเดอร์ที่ครัวยังไม่รับ — เก็บเงินไม่ได้จนกว่าครัวรับ/ปฏิเสธ */
  waitingKitchen: number;
}

/** เอกสารที่ยังไม่ชำระหรือสำเนาเท่านั้น — ไม่มีการสร้าง/ชำระออเดอร์ด้วย operation นี้ */
export type NativeQuickPrintKind = 'table-qr' | 'prebill' | 'kitchen-copy';
export interface NativeTableQuickPrintInput {
  tableId: string;
  kind: NativeQuickPrintKind;
  orderId?: string;
  dots: 384 | 576;
  expectedFingerprint?: string;
}
export interface NativeQuickPrintLine {
  text: string;
  align?: 'left' | 'center';
  right?: string;
  bold?: boolean;
  emphasis?: 'item';
  framed?: boolean;
  logoUrl?: string;
  qrImageUri?: string;
  qrDots?: number;
}
export interface NativeTableQuickPrintSnapshot {
  tableId: string;
  tableLabel: string;
  orderId?: string;
  kind: NativeQuickPrintKind;
  dots: 384 | 576;
  fingerprint: string;
  lines: NativeQuickPrintLine[];
}

export interface NativeTableSendResult { orderId: string; orderNumber: string }
export interface NativeTableSettleResult { settledCount: number; totalSatang: number; closed: boolean }

export type NativePrepStatus = 'new' | 'preparing' | 'ready' | 'served' | 'done';
export interface NativeKitchenOrder {
  id: string;
  number: string;
  tableLabel: string | null;
  prepStatus: NativePrepStatus;
  createdAt: string;
  note: string | null;
  lines: Array<{ id: string; name: string; detail: string; quantity: number; station: string | null; voided: boolean }>;
}
export interface NativeKitchenQueue { orders: NativeKitchenOrder[]; canChangeWholeOrder: boolean }

/** ตั๋วครัว 1 สถานี — แอปวาดเป็นภาพ แล้วจองที่ server (กันพิมพ์ซ้ำข้ามจอ) ก่อนพิมพ์เข้าเครื่องของสถานี */
export interface NativeStationTicket {
  sourceKey: string;
  stationName: string;
  orderNumber: string;
  tableLabel: string | null;
  printedAt: string;
  items: Array<{ name: string; detail: string; quantity: number; note: string }>;
}
export interface NativeStationTickets {
  mode: 'direct' | 'hub' | 'off';
  dots: 384 | 576;
  tickets: NativeStationTicket[];
  /** จำนวนชิ้นที่ไม่มีสถานี/สถานีไม่มีเครื่องพิมพ์ */
  unrouted: number;
}
export interface NativePrinterRef { id: string; host?: string; port?: number; usb?: unknown; feedLines?: number; ticketCopies?: number }
export interface NativeStationClaim {
  mode?: 'hub' | 'direct';
  claim?: 'mine' | 'taken' | 'skip';
  status?: string;
  printer?: NativePrinterRef;
  fallbackPrinter?: NativePrinterRef;
  error?: string;
}

export type NativeOnlineStatus =
  | 'awaiting_payment' | 'paid' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'completed'
  | 'expired' | 'refund_pending' | 'refunded' | 'cod_pending' | 'delivery_failed';
export interface NativeOnlineOrder {
  id: string;
  code: string;
  status: NativeOnlineStatus;
  statusLabel: string;
  fulfillment: 'pickup' | 'delivery';
  paymentMethod: 'beam' | 'cod';
  customerName: string;
  customerPhone: string;
  address: string | null;
  addressNote: string | null;
  mapUrl: string | null;
  pickupAt: string | null;
  note: string | null;
  items: Array<{ name: string; detail: string; quantity: number; totalSatang: number }>;
  totalSatang: number;
  billClosed: boolean;
  riderName: string | null;
  codCashPendingSatang: number | null;
  createdAt: string;
  /** สถานะถัดไปที่กดได้ (รวม accepted = รับออเดอร์) */
  next: NativeOnlineStatus[];
}
export interface NativeCodHeld { id: string; code: string; riderUserId: string | null; riderName: string | null; amountSatang: number }
export interface NativeOnlineQueue { orders: NativeOnlineOrder[]; cashHeld: NativeCodHeld[] }
/** ออเดอร์ QR ที่ครัวยังไม่รับ (ไม่รวมบุฟเฟต์) — codes = เลขออเดอร์ 5 ใบแรก */
export interface NativeQrPending { waiting: number; codes: string[] }
export interface NativeOnlinePending { waiting: number; codes: string[]; cashHeld: NativeCodHeld[] }
export interface NativeRider { userId: string; name: string; onShift: boolean }

/** งานของคนส่ง (หน้า /rider บนเว็บ) */
export interface NativeRiderJob {
  id: string;
  code: string;
  status: string;
  statusLabel: string;
  customerName: string;
  customerPhone: string;
  address: string | null;
  addressNote: string | null;
  note: string | null;
  /** ลิงก์นำทาง Google Maps (null = ลูกค้าไม่ได้ปักหมุด) */
  navUrl: string | null;
  /** หมุดจุดส่ง (โหมดขับในแอป) — ไม่มีในเซิร์ฟเวอร์รุ่นเก่า */
  dest?: { lat: number; lng: number } | null;
  items: string[];
  totalSatang: number;
  paymentMethod: 'beam' | 'cod';
  /** เงินสดเก็บปลายทางที่ฉันถือไว้ยังไม่คืนร้าน */
  cashHeldSatang: number | null;
  riderPaySatang: number | null;
  mine: boolean;
}
export interface NativeRiderJobs { available: NativeRiderJob[]; mine: NativeRiderJob[] }
export interface NativeRiderCodQr { gatewayPaymentId: string; totalSatang: number; status: string; imageUri: string | null; expiresAt: string | null }
export interface NativeRiderCodCheck { status: string; done: boolean; error: string | null }
/** เส้นทางโหมดขับ (ORS) — polyline แบบ encoded precision 5, ขั้นตอนเป็นภาษาไทย */
export interface NativeRiderRoute {
  distanceM: number;
  durationS: number;
  polyline: string;
  steps: Array<{ instruction: string; maneuver: string | null; distanceM: number; end: { lat: number; lng: number } }>;
}

export interface NativeMemberTierCoupon { code: string; name: string; remaining: number; minSubtotalSatang: number; label: string }
export interface NativeMemberVerification {
  customer: { id: string; name: string; phoneHint: string };
  verificationId: string;
  expiresAt: string;
  tier: { name: string; color: string } | null;
  tierCoupons: NativeMemberTierCoupon[];
}
export interface NativeMemberPass {
  id: string;
  planName: string;
  creditsRemaining: number;
  creditsTotal: number;
  expiresAt: string | null;
  usableHere: boolean;
  productIds: string[];
}

/** สถานะรายวันบนปฏิทินลงเวลา (ชุดเดียวกับ DayStatus ของ modules/attendance/calendar) */
export type NativeAttendanceDayStatus = 'completed' | 'late' | 'half_day' | 'in_no_out' | 'leave' | 'absent' | 'holiday' | 'holiday_open' | 'off';

/** หน้าลงเวลาส่วนตัวในแอป — เวลาเป็น "HH:mm" ตามเขตเวลาร้าน (เซิร์ฟเวอร์แปลงให้) */
export interface NativeAttendanceView {
  today: string;
  month: string;
  timezone: string;
  active: { id: string; clockInAt: string; clockInTime: string; otherBranch: boolean } | null;
  todayShifts: Array<{ in: string; out: string | null }>;
  gps: { required: boolean; center: { lat: number; lng: number } | null; radiusM: number | null };
  /** ไม่มี off (เซิร์ฟเวอร์ตัดทิ้ง) */
  days: Record<string, Exclude<NativeAttendanceDayStatus, 'off'>>;
  backdate: { rights: number; used: number };
  openRecords: Array<{ id: string; date: string; clockInAt: string; clockInTime: string }>;
  requests: Array<{ id: string; date: string; inTime: string; outTime: string; status: string; forgotOut: boolean }>;
}

/** แถบเป้ายอดขาย/โบนัสวันนี้ (เหมือน SalesTargetBar ของเว็บ) — เงินเป็นบาท ไม่ใช่สตางค์ */
export interface NativeSalesTarget {
  enabled: boolean;
  sales?: number;
  currentBonus?: number;
  nextTier?: { minSales: number; amount: number } | null;
  remaining?: number;
  topTier?: { minSales: number; amount: number } | null;
  isRecord?: boolean;
  recordBonus?: number;
  bonusMode?: 'per_person' | 'split';
}

export interface NativeBillingNotice {
  kind: 'expiring' | 'past_due';
  /** วันที่เหลือ (ปัดขึ้น) — null เมื่อไม่มีกำหนดหมดอายุ */
  daysLeft: number | null;
}

/** จอลูกค้าในแอป: ปิดตามแพ็กเกจ หรือเปิดพร้อมโฆษณาตอนว่าง (ads null = ไม่แสดงโฆษณา) */
/** จอลูกค้าผ่านเครือข่ายที่เครื่องขายนี้ผูกไว้ (E3) — topic = ชื่อช่อง Realtime ลับที่ต้องส่งบิลไป */
export interface NativeDisplayLink {
  id: string;
  label: string | null;
  topic: string;
  status: 'approved' | 'paired';
  pairedAt: string | null;
  lastSeenAt: string | null;
}
export interface NativeDisplayLinks { links: NativeDisplayLink[] }

export interface NativeCustomerDisplayConfig {
  enabled: boolean;
  ads?: { intervalSeconds: number; slides: Array<{ id: string; mediaType: 'image' | 'video'; url: string; fit: 'cover' | 'contain' }> } | null;
}
