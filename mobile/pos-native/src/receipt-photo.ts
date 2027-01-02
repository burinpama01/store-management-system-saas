import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { MAX_FINANCE_IMAGE_BASE64 } from './domain/finance';

export interface ReceiptPhoto { uri: string; base64: string }
/** บิลซื้อมีตัวหนังสือเล็กและต้องให้ AI อ่าน จึงคมกว่าใบเสร็จทั่วไป (ยังต้องไม่เกินเพดานส่ง) */
const QUALITY = { receipt: 0.4, bill: 0.6 };
const options = (kind: keyof typeof QUALITY): ImagePicker.ImagePickerOptions => ({ mediaTypes: ['images'], quality: QUALITY[kind], base64: true, exif: false });

/** ถ่ายรูปหรือเลือกจากคลัง — null = ผู้ใช้ยกเลิก; เซิร์ฟเวอร์เข้ารหัสใหม่และตัดพิกัดออก */
export async function pickReceiptPhoto(source: 'camera' | 'library', kind: 'receipt' | 'bill' = 'receipt'): Promise<ReceiptPhoto | null> {
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('ยังไม่ได้อนุญาตให้ใช้กล้อง เปิดสิทธิ์กล้องในการตั้งค่าเครื่อง หรือเลือกรูปจากคลังแทน');
    try { result = await ImagePicker.launchCameraAsync(options(kind)); } catch {
      throw new Error(Platform.OS === 'web' ? 'เบราว์เซอร์นี้เปิดกล้องไม่ได้' : 'เครื่องนี้เปิดกล้องไม่ได้ (อาจไม่มีกล้อง) เลือกรูปจากคลังแทน');
    }
  } else result = await ImagePicker.launchImageLibraryAsync(options(kind));
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  if (!asset.base64) throw new Error('อ่านรูปไม่ได้ ลองรูปอื่น');
  if (asset.base64.length > MAX_FINANCE_IMAGE_BASE64) throw new Error('รูปใหญ่เกินไป ลองถ่ายใหม่ด้วยความละเอียดต่ำลง หรือครอปรูปก่อน');
  return { uri: asset.uri, base64: asset.base64 };
}
