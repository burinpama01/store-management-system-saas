// Build-time feature set. Never read these from the server or OTA: App Review treats
// remotely unlocked functionality as hidden features (guidelines 2.3.1 / 2.5.2).
// Enabling a feature means shipping a new build through review.
export const FEATURES = {
  ai: false,
  delivery: false,
  bluetoothPrinter: true,
  lanPrinter: true,
  demoMode: false,
  // ปุ่มเปลี่ยนวิธีชำระของบิล Beam ที่ QR ใช้ไม่ได้: ปิดไว้จนกว่าเจ้าของเลือกแนวทางเรื่องจ่ายซ้ำ
  beamChangeMethod: false,
  // debug build เท่านั้น (ทดสอบกับ dev server ในเครื่อง) — release = false เสมอ
  serverOverride: typeof __DEV__ !== 'undefined' && __DEV__,
} as const;

export const LEGAL_LINKS = [
  ['นโยบายความเป็นส่วนตัว', 'https://www.store-os.online/privacy-policy'],
  ['ข้อกำหนดการใช้งาน', 'https://www.store-os.online/terms-of-service'],
  ['ขอลบบัญชีและข้อมูล', 'https://www.store-os.online/account-deletion'],
] as const;
