import type { NativeAppUpdate } from '../../../../src/modules/native-pos/parity-contracts';

/** วันล่าสุดที่ชวนอัปเดตไปแล้ว (YYYY-MM-DD เวลาเครื่อง) — ชวนแบบไม่บังคับวันละครั้ง */
export const APP_UPDATE_PROMPT_KEY = 'storeos.appUpdate.lastPromptDay';

export interface UpdatePrompt { required: boolean; title: string; body: string; url: string }

/** CFBundleVersion เป็นข้อความ — คืน null เมื่ออ่านไม่ได้ (Expo Go / web) เพื่อไม่ชวนอัปเดตผิด ๆ */
export function parseBuild(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * ต้องชวนอัปเดตไหม: เก่ากว่า minBuild = บังคับ (เตือนทุกครั้ง), เก่ากว่า latestBuild = ชวนวันละครั้ง
 * ข้อมูลไม่ครบหรือลิงก์ไม่ใช่ https = ไม่เตือน (ห้ามขวางการขายเพราะข้อมูลเสีย)
 */
export function updatePrompt(installed: number | null, info: NativeAppUpdate | null | undefined, lastPromptDay: string | null, today: string): UpdatePrompt | null {
  if (installed === null || !info || !/^https:\/\//.test(info.url)) return null;
  const latest = parseBuild(info.latestBuild); const min = parseBuild(info.minBuild) ?? 0;
  if (latest === null || installed >= latest) return null;
  const required = installed < min;
  if (!required && lastPromptDay === today) return null;
  const notes = info.notes?.trim() ? `\n${info.notes.trim()}` : '';
  return required
    ? { required, title: 'ต้องอัปเดต StoreOS POS', body: `รุ่นที่ใช้อยู่เก่าเกินไปและอาจทำรายการไม่สำเร็จ · อัปเดตเป็นรุ่น ${info.version} ก่อนใช้งานต่อ${notes}`, url: info.url }
    : { required, title: 'มี StoreOS POS รุ่นใหม่', body: `รุ่น ${info.version} (build ${latest}) พร้อมให้อัปเดตแล้ว${notes}`, url: info.url };
}

type UpdateConfig = { appUpdate?: NativeAppUpdate; appUpdateAndroid?: NativeAppUpdate } | null | undefined;
type Embedded = { android?: { versionCode?: unknown } | null } | null | undefined;
type InstalledPlatform = { ios?: { buildNumber?: unknown } | null; android?: { versionCode?: unknown } | null } | null | undefined;

/**
 * เลือกข้อมูลรุ่นตามแพลตฟอร์ม: iOS เทียบ CFBundleVersion กับ appUpdate (App Store/TestFlight),
 * Android เทียบ versionCode กับ appUpdateAndroid (APK ผ่านเว็บ) — แพลตฟอร์มอื่น/ข้อมูลไม่ครบ = ไม่ชวน
 * expo-constants รุ่นนี้ส่ง platform.android เป็นค่าว่างเสมอ จึงต้องอ่านจากค่า app.json ที่ฝังใน APK (`embedded`)
 */
export function platformUpdate(os: string, config: UpdateConfig, platform: InstalledPlatform, embedded?: Embedded): { installed: number | null; info: NativeAppUpdate | null } {
  if (os === 'ios') return { installed: parseBuild(platform?.ios?.buildNumber), info: config?.appUpdate ?? null };
  if (os === 'android') return { installed: parseBuild(platform?.android?.versionCode) ?? parseBuild(embedded?.android?.versionCode), info: config?.appUpdateAndroid ?? null };
  return { installed: null, info: null };
}

export const versionLabel = (version: string | null | undefined, build: number | null) => `รุ่น ${version || '-'}${build === null ? '' : ` (build ${build})`}`;
/** ผลปุ่ม "เช็กอัปเดต": ไม่สนว่าวันนี้กด "ไว้ทีหลัง" ไปแล้ว */
export function checkedUpdate(installed: number | null, info: NativeAppUpdate | null | undefined): { text: string; url: string | null } {
  if (installed === null || !info || parseBuild(info.latestBuild) === null || !/^https:\/\//.test(info.url)) return { text: 'ตรวจรุ่นล่าสุดไม่ได้ กรุณาลองใหม่ภายหลัง', url: null };
  const prompt = updatePrompt(installed, info, null, '');
  return prompt ? { text: prompt.body, url: prompt.url } : { text: 'ใช้รุ่นล่าสุดอยู่แล้ว', url: null };
}
