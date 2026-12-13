import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { motionFrom, MOTION, type MotionVariant } from './domain/motion';

// เว็บ (โหมดตรวจใน browser) ไม่มี native animated module
const native = Platform.OS !== 'web';

/** เคารพการตั้งค่า "ลดการเคลื่อนไหว" ของ iOS/Android */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (alive) setReduced(value); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { alive = false; subscription.remove(); };
  }, []);
  return reduced;
}

/**
 * จางเข้า + เลื่อน/ขยายเล็กน้อยทุกครั้งที่ motionKey เปลี่ยน
 * ไม่ remount ลูก — state ของหน้า (ตะกร้า ช่องค้นหา) อยู่ครบ แค่เล่นแอนิเมชันใหม่
 */
export function ScreenTransition({ motionKey, variant = 'page', style, children }: React.PropsWithChildren<{ motionKey: string; variant?: MotionVariant; style?: StyleProp<ViewStyle> }>) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: 1, duration: motionFrom(variant, reduced).duration, easing: Easing.out(Easing.cubic), useNativeDriver: native });
    animation.start();
    return () => animation.stop();
  }, [motionKey, variant, reduced, progress]);
  const from = motionFrom(variant, reduced);
  const transform = [
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [from.translateY, 0] }) },
    { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [from.scale, 1] }) },
  ];
  return <Animated.View style={[style, { opacity: progress, transform }]}>{children}</Animated.View>;
}

/** ปุ่มยุบตัวเล็กน้อยตอนกด ให้รู้สึกว่ากดติด */
export function PressScale({ containerStyle, onPressIn, onPressOut, ...props }: React.ComponentProps<typeof Pressable> & { containerStyle?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  function to(value: number) { Animated.spring(scale, { toValue: value, speed: 40, bounciness: 4, useNativeDriver: native }).start(); }
  return <Animated.View style={[containerStyle, { transform: [{ scale }] }]}>
    <Pressable {...props}
      onPressIn={event => { if (!reduced && !props.disabled) to(MOTION.pressScale); onPressIn?.(event); }}
      onPressOut={event => { to(1); onPressOut?.(event); }} />
  </Animated.View>;
}
