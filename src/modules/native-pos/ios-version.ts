import type { NativeAppUpdate } from "./parity-contracts";

/**
 * รุ่นล่าสุดของแอป StoreOS POS (iOS, React Native) ที่ปล่อยให้ร้านใช้แล้ว
 *
 * แอปเทียบ CFBundleVersion ของตัวเองกับค่านี้ (ผ่าน parity-config) แล้วเด้งชวนอัปเดตวันละครั้ง
 * — ขึ้นเลขนี้ **หลัง** build ใหม่พร้อมให้โหลดแล้วเท่านั้น (TestFlight/App Store) ไม่งั้นทุกเครื่องถูกชวนไปหา build ที่ยังไม่มี
 *
 * `IOS_MIN_BUILD` = build ต่ำสุดที่ยังใช้กับ API ได้ ต่ำกว่านี้แอปเตือนทุกครั้งที่เข้าร้าน (ใช้เมื่อเปลี่ยน API แบบไม่ย้อนหลัง)
 */
export const IOS_LATEST_BUILD = 30;
export const IOS_MIN_BUILD = 0;
export const IOS_VERSION_NAME = "1.1.0";
/** ข้อความสั้น ๆ ของรุ่นล่าสุด (โชว์ใน dialog ชวนอัปเดต) */
export const IOS_NOTES = "แจ้งเตือนแพ็กเกจ, บังคับเปิดกะเงินสดก่อนขาย, ใบเสร็จเว้นบรรทัด";
/** หน้าแอปบน App Store (ascAppId ใน mobile/pos-native/eas.json) — เครื่องที่ลงจาก TestFlight ใช้แอป TestFlight อัปเดต */
export const IOS_UPDATE_URL = "https://apps.apple.com/app/id6819038725";

export function nativeAppUpdate(): NativeAppUpdate {
  return { latestBuild: IOS_LATEST_BUILD, minBuild: IOS_MIN_BUILD, version: IOS_VERSION_NAME, notes: IOS_NOTES, url: IOS_UPDATE_URL };
}
