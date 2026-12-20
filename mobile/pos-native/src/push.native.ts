import { PermissionsAndroid, Platform } from 'react-native';
import { AuthorizationStatus, deleteToken, getMessaging, getToken, onTokenRefresh, requestPermission } from '@react-native-firebase/messaging';
import type { SendToken } from './push';
import { ensureOrderAlertChannel } from '../modules/order-alert';

export type { SendToken } from './push';

let current: string | null = null;

/**
 * Android 13+ ต้องขอ POST_NOTIFICATIONS ตอนใช้งาน (ถามได้ไม่กี่ครั้ง ปฏิเสธแล้วต้องเปิดในการตั้งค่า)
 * Android 12 ลงไปได้สิทธิ์ตั้งแต่ติดตั้ง · iOS ใช้ requestPermission ของ Firebase
 */
async function allowed(): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) < 33) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  }
  const status = await requestPermission(getMessaging());
  return status === AuthorizationStatus.AUTHORIZED || status === AuthorizationStatus.PROVISIONAL;
}

/**
 * ขออนุญาตแจ้งเตือนแล้วส่ง FCM token ให้เซิร์ฟเวอร์ (iOS และ Android)
 * ผูกกับผู้ใช้/สาขาที่เข้าอยู่ — เซิร์ฟเวอร์ส่งแจ้งเตือนตาม role และสาขาเหมือนแอปเปลือกเว็บ
 */
export async function startPush(send: SendToken): Promise<() => void> {
  if (!(await allowed())) return () => undefined;
  // ช่องเสียงออเดอร์ต้องมีก่อน push แรกมาถึง (โมดูลสร้างตอนแอปเริ่มแล้ว เรียกซ้ำเผื่อไว้)
  ensureOrderAlertChannel();
  const messaging = getMessaging();
  const token = await getToken(messaging);
  // เซิร์ฟเวอร์ไม่ได้ token = ไม่ถือว่าลงทะเบียนแล้ว (เปิดแอป/เข้าร้านครั้งถัดไปลองใหม่)
  await send(token);
  current = token;
  return onTokenRefresh(messaging, token => { current = token; void send(token).catch(() => undefined); });
}

export async function stopPush(send: SendToken | null): Promise<void> {
  const token = current;
  current = null;
  if (token && send) await send(token).catch(() => undefined);
  // ทิ้ง token ในเครื่อง: ถึงเซิร์ฟเวอร์ลบไม่ทัน ส่งครั้งถัดไปจะได้ UNREGISTERED แล้วลบเอง
  await deleteToken(getMessaging()).catch(() => undefined);
}
