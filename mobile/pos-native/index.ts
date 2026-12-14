import { registerRootComponent } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { Startup } from './src/Startup';
import { MOTION } from './src/domain/motion';

// ค้าง native splash ไว้จนหน้าโหลดของแอป (AppSplash) แสดงแล้วจึงปิด กันจอขาวกระพริบ
// ถ้าแอปโหลดไม่สำเร็จ (Startup แสดงหน้าวินิจฉัย) ตัวจับเวลานี้ปิด splash ให้เสมอ ไม่ให้ค้างจอโลโก้
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
setTimeout(() => { void SplashScreen.hideAsync().catch(() => undefined); }, MOTION.splashFallbackMs);
registerRootComponent(Startup);
