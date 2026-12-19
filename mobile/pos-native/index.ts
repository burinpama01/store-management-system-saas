import { registerRootComponent } from 'expo';
import { AppRegistry } from 'react-native';
import { CustomerDisplayScreen } from './src/customer-display/CustomerDisplayScreen';
import { installLatin1TextDecoder } from './src/printers/text-decoder';
import * as SplashScreen from 'expo-splash-screen';
import { Startup } from './src/Startup';
import { MOTION } from './src/domain/motion';

// ค้าง native splash ไว้จนหน้าโหลดของแอป (AppSplash) แสดงแล้วจึงปิด กันจอขาวกระพริบ
// ถ้าแอปโหลดไม่สำเร็จ (Startup แสดงหน้าวินิจฉัย) ตัวจับเวลานี้ปิด splash ให้เสมอ ไม่ให้ค้างจอโลโก้
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
setTimeout(() => { void SplashScreen.hideAsync().catch(() => undefined); }, MOTION.splashFallbackMs);
// fast-png (ภาพใบพิมพ์) ต้องใช้ TextDecoder('latin1') ซึ่ง Expo ไม่มี — ไม่ติดตั้งแอปจะปิดตัวตอนพิมพ์
installLatin1TextDecoder();
registerRootComponent(Startup);
// จอลูกค้าบนจอที่สอง (Android Presentation) — React root แยก ใช้ JS runtime เดียวกับแอป
AppRegistry.registerComponent('CustomerDisplay', () => CustomerDisplayScreen);
