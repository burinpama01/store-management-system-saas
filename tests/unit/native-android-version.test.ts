import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ANDROID_POS_APK_OBJECT,
  ANDROID_POS_LATEST_BUILD,
  ANDROID_POS_MIN_BUILD,
  ANDROID_POS_UPDATE_URL,
  ANDROID_POS_VERSION_NAME,
} from "@/modules/native-pos/android-pos-version";
import { ANDROID_DOWNLOAD_PATH } from "@/modules/mobile/android-version";

const app = JSON.parse(readFileSync("mobile/pos-native/app.json", "utf8")) as {
  expo: { version: string; android: { package: string; versionCode: number } };
};

describe("รุ่นแอป StoreOS POS Android ที่เว็บประกาศ", () => {
  it("ไม่ประกาศ versionCode ที่ใหม่กว่าในโปรเจค (ไม่งั้นทุกเครื่องถูกชวนไปโหลด APK ที่ยังไม่มี)", () => {
    expect(ANDROID_POS_LATEST_BUILD).toBeLessThanOrEqual(app.expo.android.versionCode);
    expect(ANDROID_POS_MIN_BUILD).toBeLessThanOrEqual(ANDROID_POS_LATEST_BUILD);
    expect(ANDROID_POS_VERSION_NAME).toBe(app.expo.version);
  });
  it("เป็นแอปคนละตัวกับแอปเปลือกเว็บ (package/ลิงก์/ไฟล์ APK ไม่ชนกัน)", () => {
    expect(app.expo.android.package).toBe("com.burin.storeos.pos");
    expect(ANDROID_POS_UPDATE_URL.startsWith("https://")).toBe(true);
    expect(ANDROID_POS_UPDATE_URL.endsWith("/download/android-pos")).toBe(true);
    expect(ANDROID_POS_UPDATE_URL.endsWith(ANDROID_DOWNLOAD_PATH)).toBe(false);
    expect(ANDROID_POS_APK_OBJECT).not.toBe("storeos-android.apk");
  });
  it("ปุ่มโหลดบนหน้าแรกแสดงชื่อเวอร์ชันเผยแพร่ ไม่ใช่เลข build ภายใน (ไม่พิมพ์เลขตายตัว)", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain("แอปขายหน้าร้าน StoreOS POS (Android 64 บิต · v{ANDROID_POS_VERSION_NAME})");
    expect(page).not.toContain("ANDROID_POS_LATEST_BUILD");
  });
  it("route ดาวน์โหลด redirect ไปไฟล์ APK ของแอปนี้", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    const { GET } = await import("@/app/download/android-pos/route");
    const res = GET();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`https://example.supabase.co/storage/v1/object/public/app/storeos-pos-android.apk?v=${ANDROID_POS_LATEST_BUILD}`);
  });
});
