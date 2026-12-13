// ค่าแอนิเมชันกลางของแอป (pure — ทดสอบได้โดยไม่ต้องโหลด react-native)
export type MotionVariant = 'page' | 'pop' | 'toast';

export const MOTION = {
  pageMs: 220,
  popMs: 200,
  toastMs: 180,
  reducedMs: 120,
  pressScale: 0.97,
  splashMinMs: 900,
  splashExitMs: 320,
  splashFallbackMs: 5000,
} as const;

/** ค่าตั้งต้นของแต่ละแบบ — ถ้าผู้ใช้เปิด "ลดการเคลื่อนไหว" ใช้แค่จางเข้า ไม่เลื่อน/ไม่ขยาย */
export function motionFrom(variant: MotionVariant, reduced: boolean) {
  const duration = reduced ? MOTION.reducedMs : variant === 'page' ? MOTION.pageMs : variant === 'pop' ? MOTION.popMs : MOTION.toastMs;
  if (reduced) return { duration, translateY: 0, scale: 1 };
  if (variant === 'pop') return { duration, translateY: 0, scale: 0.96 };
  if (variant === 'toast') return { duration, translateY: -6, scale: 1 };
  return { duration, translateY: 10, scale: 1 };
}

/** เวลาที่หน้าโหลดยังต้องค้างไว้ เพื่อไม่ให้โลโก้กะพริบหายเมื่อแอปพร้อมเร็วมาก */
export function splashHoldMs(elapsedMs: number, reduced: boolean) {
  if (reduced) return 0;
  return Math.max(0, MOTION.splashMinMs - Math.max(0, elapsedMs));
}
