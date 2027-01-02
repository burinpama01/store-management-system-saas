import type { StoreSetupProfile } from "@/modules/onboarding/setup-profile";
import type { ServiceButtonConfig } from "@/modules/qr-ordering/types";

export type QrOrderingMode = "table_bound" | "session_printed";

export type TableOpenPolicy = "staff_only" | "customer_self";

export type MusicLicenseStatus =
  | "not_requested"
  | "pending"
  | "approved"
  | "rejected"
  | "expired";

export interface Store {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  address?: string;
  phone?: string;
  logoUrl?: string;
  currencyCode: string;
  timezone: string;
  locale: string;
  isActive: boolean;
  buffetEnabled: boolean;
  qrOrderingEnabled: boolean;
  /** U2: Unified POS flags — optional เพื่อ backward compat กับ Store literal เดิม (DB มี DEFAULT false) */
  unifiedPosEnabled?: boolean;
  kitchenQueueEnabled?: boolean;
  voiceCommandEnabled?: boolean;
  /** Phase 1 AI Voice: ทางสำรอง AI (ต้องเปิดคู่กับ voiceCommandEnabled) */
  voiceAiFallbackEnabled?: boolean;
  /** อ่านออกเสียงแจ้งเตือน (TTS ไทย) แทน beep — ค่าเริ่มต้นของร้าน แต่ละเครื่องปรับทับได้ */
  notificationVoiceEnabled?: boolean;
  /** ให้ร้านนี้อยู่ในอีเมลสรุปยอดรายวันที่ส่งถึงเจ้าขององค์กร (ค่าเริ่มต้นเปิด) */
  dailySummaryEmailEnabled?: boolean;
  /** เวลาปิดร้าน "HH:MM" (เวลาสาขา) — เลยไป 1 ชม. ยังไม่มีสรุปยอด ระบบส่งให้เอง; ไม่ตั้ง = ไม่ใช้ */
  closingTime?: string;
  /** ชั่วโมงเริ่มวันใหม่ของรายงานยอดขาย (0 = เที่ยงคืน) */
  reportDayStartHour?: number;
  /** บังคับเลือกเหตุผลก่อนลบบิลพักที่มีรายการ (ค่าเริ่มต้นปิด) */
  requireTicketDeleteReason?: boolean;
  /** บังคับเลือกเหตุผลเมื่อพนักงานให้ส่วนลดเอง (ค่าเริ่มต้นปิด) */
  requireDiscountReason?: boolean;
  qrOrderingMode: QrOrderingMode;
  tableOpenPolicy: TableOpenPolicy;
  serviceButtons: ServiceButtonConfig[];
  musicRequestEnabled: boolean;
  musicLicenseStatus: MusicLicenseStatus;
  musicLicenseApprovedAt?: string;
  musicLicenseNote?: string;
  dineInDurationMinutes: number;
  /** เปิดโต๊ะแบบไม่จับเวลาโดยดีฟอลต์ */
  dineInNoExpiry: boolean;
  /** เปิดโต๊ะที่ POS แล้วเปิดตั๋วของโต๊ะรอไว้ (ออเดอร์ QR แสดงในตั๋ว) */
  tableOpenAutoTicket: boolean;
  themePresetId: string;
  themePrimaryColor: string;
  themePrimaryStrongColor: string;
  themePrimarySoftColor: string;
  themeAccentColor: string;
  /** F1: โปรไฟล์ตอบ 3 คำถาม setup — null = legacy (ยังไม่ตอบ) ห้ามตีความเป็น false */
  setupProfile?: StoreSetupProfile | null;
  createdAt: string;
  updatedAt: string;
}

export interface Table {
  id: string;
  storeId: string;
  organizationId: string;
  number: string;
  label?: string;
  seats?: number;
  isActive: boolean;
  qrEnabled: boolean;
  currentSessionId?: string;
  sessionStartedAt?: string;
  sessionExpiresAt?: string;
  status: TableStatus;
  createdAt: string;
  updatedAt: string;
}

export type TableStatus = "available" | "occupied" | "reserved" | "cleaning";

export interface ReceiptSettings {
  id: string;
  storeId: string;
  organizationId: string;
  storeName: string;
  address?: string;
  phone?: string;
  taxId?: string;
  showTaxId: boolean;
  showQrPayment: boolean;
  promptpayId?: string;
  headerText?: string;
  footerText?: string;
  logoUrl?: string;
  footerImageUrl?: string;
  /** ข้อความกำกับใต้รูป QR ท้ายใบเสร็จ */
  footerImageLabel?: string;
  /** ซ่อนรูปท้ายใบเมื่อใบนั้นมี QR ของระบบ (ไม่ระบุ = true, ปลอดภัยไว้ก่อน) */
  hideFooterImageWithSystemQr?: boolean;
  autoPrintReceipt: boolean;
  autoPrintStationTickets: boolean;
  paperWidth: "58mm" | "80mm";
  printCopies: number;
  /** พิมพ์บรรทัดแยกมูลค่าสินค้า/VAT ท้ายใบเสร็จ (VAT รวมในราคาแล้ว) */
  showVatBreakdown: boolean;
  vatRate: number;
  updatedAt: string;
}

export type PrinterType = "browser" | "usb" | "bluetooth" | "ip" | "escpos";

export interface Printer {
  id: string;
  storeId: string;
  organizationId: string;
  name: string;
  type: PrinterType;
  isDefault: boolean;
  ipAddress?: string;
  port?: number;
  usbVendorId?: string;
  usbProductId?: string;
  bluetoothDeviceId?: string;
  /** Cashier-PC Bluetooth SPP COM port (e.g. "COM5") for Hub-routed BT printing. */
  hubBluetoothPort?: string;
  /**
   * true = เครื่องพิมพ์ USB ตัวนี้เสียบกับพีซีแคชเชียร์และพิมพ์ผ่าน Print Hub
   * (false = ของเดิมที่พิมพ์ตรงด้วย WebUSB จากเบราว์เซอร์เครื่องนั้น)
   */
  hubUsbEnabled?: boolean;
  /**
   * ชื่อเครื่องพิมพ์ของ Windows บนพีซีแคชเชียร์ สำหรับเครื่องพิมพ์ USB ที่พิมพ์ผ่าน Hub
   * (undefined = ให้ Hub ตรวจจับเครื่องพิมพ์ USB ที่เสียบอยู่เอง)
   */
  hubUsbName?: string;
  /**
   * ระดับที่อนุญาตให้ Hub เลือกเครื่องพิมพ์ USB เอง
   * auto_single = เครื่องเดียวผูกให้เลย / confirm_multi = ต้องยืนยันก่อน / manual = เฉพาะที่ระบุ
   */
  hubUsbBindingPolicy?: "auto_single" | "confirm_multi" | "manual";
  /** identity ที่เสถียรของเครื่องที่เคยพิมพ์สำเร็จ (ใช้ reconnect เมื่อชื่อคิว/พอร์ตเปลี่ยน) */
  hubUsbIdentityQueueName?: string;
  /** บรรทัดว่างเพิ่มก่อนตัดกระดาษ 0–10 (ไม่ตั้ง = ไม่เพิ่ม) — R3d */
  feedLines?: number | null;
  /** จำนวนสำเนาตั๋วครัวที่เครื่องนี้พิมพ์ 1–5 (ไม่ตั้ง = 1) — R3d */
  ticketCopies?: number | null;
  paperWidth: "58mm" | "80mm";
  createdAt: string;
  updatedAt: string;
}
