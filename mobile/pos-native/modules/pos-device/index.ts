import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface DeviceVolume { level: number; max: number; bluetooth: boolean }
interface Native {
  volume(): DeviceVolume | null; setVolume(level: number): DeviceVolume | null;
  raster(uri: string, dots: number, cut: boolean): Promise<Uint8Array>;
  thumb?(url: string): Promise<string>;
}
/** Android เท่านั้น — iOS/เว็บ/แอปรุ่นเก่าได้ null แล้วใช้ทางเดิม */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('PosDevice') : null;

export const posDevice = {
  /** null = เครื่องนี้แปลงภาพใน JS */
  raster: native ? (uri: string, dots: number, cut: boolean) => native.raster(uri, dots, cut) : null,
  /** รูปย่อที่เก็บไว้ในเครื่อง (file://) · null = เครื่องนี้ใช้รูปจาก URL ตามเดิม */
  thumb: native?.thumb ? (url: string) => native.thumb!(url) : null,
  volume: (): DeviceVolume | null => { try { return native?.volume() ?? null; } catch { return null; } },
  setVolume: (level: number): DeviceVolume | null => { try { return native?.setVolume(level) ?? null; } catch { return null; } },
};
