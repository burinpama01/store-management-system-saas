import { AuthorizationStatus, deleteToken, getMessaging, getToken, onTokenRefresh, requestPermission } from '@react-native-firebase/messaging';
import type { SendToken } from './push';

export type { SendToken } from './push';

let current: string | null = null;

/**
 * ขออนุญาตแจ้งเตือน (iOS ถามครั้งเดียว ปฏิเสธแล้วต้องเปิดเองในการตั้งค่า) แล้วส่ง FCM token ให้เซิร์ฟเวอร์
 * ผูกกับผู้ใช้/สาขาที่เข้าอยู่ — เซิร์ฟเวอร์ส่งแจ้งเตือนตาม role และสาขาเหมือนแอป Android
 */
export async function startPush(send: SendToken): Promise<() => void> {
  const messaging = getMessaging();
  const status = await requestPermission(messaging);
  if (status !== AuthorizationStatus.AUTHORIZED && status !== AuthorizationStatus.PROVISIONAL) return () => undefined;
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
