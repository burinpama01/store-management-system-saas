import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type Native = { ensureChannel(): boolean };
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('OrderAlert') : null;

/** ช่องแจ้งเตือนออเดอร์ใหม่ของ Android (สร้างเองตอนแอปเริ่มอยู่แล้ว เรียกซ้ำได้) · iOS ไม่มีช่อง คืน false */
export function ensureOrderAlertChannel(): boolean {
  try { return native?.ensureChannel() ?? false; } catch { return false; }
}
