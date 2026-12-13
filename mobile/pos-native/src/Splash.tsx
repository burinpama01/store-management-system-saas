import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { theme } from './theme';
import { useReducedMotion } from './Motion';
import { MOTION, splashHoldMs } from './domain/motion';

const native = Platform.OS !== 'web';

/**
 * หน้าโหลดที่ต่อจาก native splash: พื้นขาวและโลโก้กว้าง 220 ตรงกลาง เท่ากับ app.json
 * จึงสลับจาก native splash มาหน้านี้โดยไม่กระพริบ แล้วค่อยมีแอนิเมชันระหว่างเตรียมแอป
 * เมื่อ ready แล้วจะจางหายเผยหน้าถัดไปที่อยู่ข้างใต้
 */
export function AppSplash({ ready, onFinish }: { ready: boolean; onFinish: () => void }) {
  const reduced = useReducedMotion();
  const started = useRef(Date.now());
  const breathe = useRef(new Animated.Value(0)).current;
  const extra = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const dots = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    Animated.timing(extra, { toValue: 1, duration: 420, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
    if (reduced) return;
    const loops = [
      Animated.loop(Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(breathe, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ])),
      ...dots.map((dot, index) => Animated.loop(Animated.sequence([
        Animated.delay(index * 160),
        Animated.timing(dot, { toValue: 1, duration: 320, useNativeDriver: native }),
        Animated.timing(dot, { toValue: 0, duration: 320, useNativeDriver: native }),
        Animated.delay((2 - index) * 160),
      ]))),
    ];
    loops.forEach(loop => loop.start());
    return () => loops.forEach(loop => loop.stop());
  }, [reduced]);

  useEffect(() => {
    if (!ready || leaving) return;
    const hold = setTimeout(() => {
      setLeaving(true);
      Animated.timing(exit, { toValue: 1, duration: reduced ? MOTION.reducedMs : MOTION.splashExitMs, easing: Easing.in(Easing.cubic), useNativeDriver: native })
        .start(({ finished }) => { if (finished) onFinish(); });
    }, splashHoldMs(Date.now() - started.current, reduced));
    return () => clearTimeout(hold);
  }, [ready, leaving, reduced]);

  const logoScale = Animated.multiply(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }),
    exit.interpolate({ inputRange: [0, 1], outputRange: [1, reduced ? 1 : 1.08] }),
  );
  return <Animated.View pointerEvents={leaving ? 'none' : 'auto'} accessibilityViewIsModal style={[styles.fill, { opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
    // แสดงหน้านี้แล้วจึงปิด native splash — กันจอขาวว่างตอนสลับ
    onLayout={() => { void SplashScreen.hideAsync().catch(() => undefined); }}>
    {/* โลโก้จางหายก่อนพื้นหลัง — รูปมีพื้นขาวของตัวเอง ถ้าจางพร้อมกันจะเห็นเป็นกรอบสี่เหลี่ยมทับหน้าถัดไป */}
    <Animated.View style={{ opacity: exit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 0] }), transform: [{ scale: logoScale }] }}>
      <Image accessibilityLabel="โลโก้ StoreOS" source={require('../assets/storeos-logo.png')} style={styles.logo} resizeMode="contain" />
    </Animated.View>
    <Animated.View style={[styles.below, { opacity: Animated.multiply(extra, exit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 0] })), transform: [{ translateY: extra.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
      <Text style={styles.name}>StoreOS POS</Text>
      <View style={styles.dots} accessibilityLabel="กำลังเตรียมแอป" accessibilityRole="progressbar">
        {dots.map((dot, index) => <Animated.View key={index} style={[styles.dot, { opacity: reduced ? 1 : dot.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }), transform: [{ scale: dot.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.15] }) }] }]} />)}
      </View>
    </Animated.View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  // ขนาดโลโก้ต้องเท่ากับ expo-splash-screen imageWidth ใน app.json
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  logo: { width: 220, height: 220 },
  below: { position: 'absolute', bottom: '18%', alignItems: 'center', gap: 14 },
  name: { fontSize: 17, fontWeight: '700', color: theme.text, letterSpacing: 0.4 },
  dots: { flexDirection: 'row', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: theme.primary },
});
