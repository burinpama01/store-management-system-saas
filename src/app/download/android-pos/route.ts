import { NextResponse } from "next/server";
import { ANDROID_POS_APK_OBJECT, ANDROID_POS_LATEST_BUILD } from "@/modules/native-pos/android-pos-version";

/**
 * ดาวน์โหลดแอป StoreOS POS ฉบับ Android (APK) — redirect ไปยัง Supabase public storage
 * (bucket `app`, path `storeos-pos-android.apk`) แยกจาก `/download/android` ของแอปเปลือกเว็บตัวเดิม
 * อัปเดตแอป = อัปโหลดไฟล์ทับ path เดิม แล้วขึ้นเลขใน android-pos-version.ts
 */
export const dynamic = "force-dynamic";

export function GET() {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) {
    return NextResponse.json({ error: "download unavailable" }, { status: 503 });
  }
  return NextResponse.redirect(`${base}/storage/v1/object/public/app/${ANDROID_POS_APK_OBJECT}?v=${ANDROID_POS_LATEST_BUILD}`, { status: 307 });
}
