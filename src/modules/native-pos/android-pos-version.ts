import type { NativeAppUpdate } from "./parity-contracts";

/**
 * รุ่นล่าสุดของแอป StoreOS POS ฉบับ Android (React Native, package `com.burin.storeos.pos`)
 *
 * ไม่ใช่แอป Android ตัวเดิม (`com.storeos.app` เปลือก Capacitor — ดู `src/modules/mobile/android-version.ts`)
 * แอปนี้ไม่ได้อยู่บน Google Play (decisions.md 2026-09-21): แจก APK ผ่าน `/download/android-pos`
 * → Supabase storage `app/storeos-pos-android.apk` (อัปโหลดทับ path เดิม)
 *
 * แอปเทียบ versionCode ของตัวเองกับ `ANDROID_POS_LATEST_BUILD` แล้วเด้งชวนอัปเดตวันละครั้ง
 * — **ลำดับห้ามสลับ: อัปโหลด APK ก่อน แล้วค่อยขึ้นเลขนี้** ไม่งั้นเครื่องถูกชวนไปโหลดไฟล์รุ่นเก่า
 * 0 = ยังไม่มี APK ให้โหลด ⇒ ไม่มีใครถูกชวน
 */
export const ANDROID_POS_LATEST_BUILD = 37;
export const ANDROID_POS_MIN_BUILD = 0;
export const ANDROID_POS_VERSION_NAME = "1.1.0";
export const ANDROID_POS_NOTES = "พิมพ์ใบเสร็จเร็วขึ้น, เปลี่ยนวิธีชำระได้ระหว่างรอ Beam, หน้าเพิ่มเติมแยกหมวด, การ์ดเลือกตัวเลือกสินค้าพอดีจอ และปุ่มหน้ารายรับรายจ่ายชัดขึ้น";
/** ลิงก์ดาวน์โหลดสาธารณะ (https) — redirect ไปไฟล์ APK ใน Supabase storage */
export const ANDROID_POS_UPDATE_URL = "https://store-os-manage.vercel.app/download/android-pos";
/** ชื่อไฟล์ใน bucket `app` */
export const ANDROID_POS_APK_OBJECT = "storeos-pos-android.apk";

export function nativeAndroidAppUpdate(): NativeAppUpdate {
  return {
    latestBuild: ANDROID_POS_LATEST_BUILD,
    minBuild: ANDROID_POS_MIN_BUILD,
    version: ANDROID_POS_VERSION_NAME,
    notes: ANDROID_POS_NOTES,
    url: ANDROID_POS_UPDATE_URL,
  };
}
