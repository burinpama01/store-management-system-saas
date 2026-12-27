import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface SunmiInfo { state: number | null; paper: number | null }
interface Native { info(): Promise<SunmiInfo | null>; print(bytes: Uint8Array): Promise<void> }

/** เครื่องพิมพ์ในตัวของ SUNMI (Android เท่านั้น) — เครื่องอื่นหรือแอปรุ่นเก่าได้ null */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('SunmiPrinter') : null;

export const sunmiNative = {
  info: (): Promise<SunmiInfo | null> => native ? native.info() : Promise.resolve(null),
  print: (bytes: Uint8Array): Promise<void> => native ? native.print(bytes) : Promise.reject(new Error('เครื่องนี้ไม่มีเครื่องพิมพ์ในตัวของ SUNMI')),
};
