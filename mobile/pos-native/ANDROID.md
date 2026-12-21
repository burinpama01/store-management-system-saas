# StoreOS POS — ฉบับ Android

แอปเดียวกับ iOS (`mobile/pos-native`, Expo SDK 57 / RN 0.86) — package **`com.burin.storeos.pos`**
แยกจากแอป Android ตัวเดิม (`com.storeos.app`, เปลือก Capacitor ที่เปิดเว็บ) จึงติดตั้งคู่กันได้

## แจกอย่างไร
- ไม่ขึ้น Google Play (decisions.md 2026-09-21) — แจก **APK ผ่านเว็บ**
- ลิงก์สาธารณะ `https://store-os-manage.vercel.app/download/android-pos`
  → Supabase storage bucket `app` ไฟล์ `storeos-pos-android.apk` (อัปโหลดทับ path เดิม)
- แอปชวนอัปเดตเองวันละครั้งจาก `parity-config.appUpdateAndroid`
  (`src/modules/native-pos/android-pos-version.ts`)

### ลำดับออกรุ่นใหม่ (ห้ามสลับ)
1. ขึ้น `expo.android.versionCode` ใน `app.json` (ใช้เลขเดียวกับ iOS buildNumber ได้)
2. build APK ที่ **เซ็นด้วย keystore ตัวเดิมเสมอ** (เปลี่ยน keystore = ติดตั้งทับไม่ได้ ต้องถอนแอปก่อน)
3. อัปโหลด APK ทับ `app/storeos-pos-android.apk` แล้วตรวจ sha256
4. **หลังจากนั้น** ค่อยขึ้น `ANDROID_POS_LATEST_BUILD` เป็น versionCode ใหม่ แล้ว deploy เว็บ
   (`tests/unit/native-android-version.test.ts` กันประกาศเลขที่ใหม่กว่าในโปรเจค)

## สิ่งที่ต้องมีก่อน build จริง
| อย่าง | สถานะ | ใช้ทำอะไร |
|---|---|---|
| `google-services.json` ของ `com.burin.storeos.pos` (Firebase `storeos-9d84d`) | มีแล้ว | push แจ้งเตือน (build ล้มถ้าไม่มีไฟล์) |
| keystore สำหรับเซ็น APK | **ใช้ upload key เดิมของ StoreOS** (ผู้ใช้เลือก 2026-12-21) ตัวเดียวกับ `com.storeos.app` อ่านจาก `mobile/android/keystore.properties` (gitignored) | ติดตั้ง/อัปเดตทับได้ — ห้ามเปลี่ยน |
| Google Maps API key (Maps SDK for Android) | ไม่มี — ไม่บังคับ | แผนที่ในโหมดขับ (ตอนนี้ Android แสดงรายการขั้นตอน + ปุ่มเปิด Google Maps) |

## build
- **EAS (แนะนำ):** `npx eas-cli build --platform android --profile production` — ใช้โควตา EAS ต้องได้คำสั่งจากผู้ใช้ก่อนทุกครั้ง
  profile production ของ Android ตั้ง `buildType: apk` แล้ว (ไม่ขึ้น Play จึงไม่ต้องใช้ AAB) · build แรก EAS จะสร้าง keystore เก็บไว้ให้ (สำรองด้วย `eas credentials`)
- **ในเครื่อง Windows (ทดสอบ):**
  - ห้าม build ผ่าน `node_modules` ที่เป็น junction — Gradle included build พัง ให้ copy โปรเจคไปโฟลเดอร์อื่นแล้ว `npm ci`
  - Gradle 9.3.1 Kotlin DSL พังกับ cache ใน `~/.gradle` ของเครื่องนี้ → ตั้ง `GRADLE_USER_HOME` เป็นโฟลเดอร์ใหม่
  - `JAVA_HOME=C:\Program Files\Android\Android Studio\jbr`
  - `npx expo prebuild --platform android` แล้ว `android\gradlew.bat assembleRelease`
    (release ของ template เซ็นด้วย debug keystore — ใช้ทดสอบเท่านั้น ห้ามแจก)
  - ตัวจริง: build แบบ arm64-v8a เท่านั้น (bucket จำกัดไฟล์ ~50MB) แล้วเซ็นทับด้วย `apksigner sign` + keystore ข้างบน (ส่งรหัสผ่าน env ห้ามพิมพ์) และตรวจ cert SHA-256 = `bfb45398…7828`
  - Gradle ต้องใช้ locale en (`-Duser.language=en -Duser.country=US`) ไม่งั้นปี พ.ศ. ทำให้ mergeReleaseJavaResource ล้ม

## ต่างจาก iOS
- push: ขอสิทธิ์ `POST_NOTIFICATIONS` ตอนเข้าร้าน (Android 13+); ไอคอนแจ้งเตือนสีขาว `assets/notification-icon.png`
  เซิร์ฟเวอร์ส่งแบบมี notification block (แอปนี้ไม่ส่ง User-Agent `StoreOSApp/x` จึงไม่ได้ data-only แบบแอปเปลือกเว็บ)
- ส่งใบเสร็จเป็นไฟล์ผ่าน `expo-sharing` (Share ของ RN บน Android ส่งได้แค่ข้อความ)
- ปุ่มย้อนกลับ: ปิดค้นหา → แท็บหลัก → หน้าแรกของร้าน → ปิดแอป (`src/domain/back.ts`)
- ระบบพิมพ์ของอุปกรณ์แทน AirPrint; Bluetooth ขอ `BLUETOOTH_SCAN/CONNECT` (Android 12+) หรือตำแหน่ง (Android 11-)
