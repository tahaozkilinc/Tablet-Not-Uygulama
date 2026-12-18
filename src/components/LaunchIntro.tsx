/**
 * Acilis animasyonu: kisa, sade ve sessiz.
 *
 * Yerel acilis ekranindaki "H." isareti "Hatt" yazisina acilir: harfler H'nin
 * arkasindan kayarak cikar, nokta saga kayar; altina kalemle cizilmis gibi ince
 * bir cizgi gelir ve kisa bir slogan belirir. Uygulama hazir olunca ekran hafifce
 * buyuyerek kaybolur ve alttaki sayfa gorunur. Toplam yaklasik 1,5 saniye;
 * dokununca atlanir. Cihazda "hareketi azalt" aciksa hicbir sey kaymaz.
 */
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { tx } from '@/i18n';

import { BrandDot } from './Header';
import { fonts, useTheme } from './theme';

const SIZE = 56;
// Hizli baslayip sakin oturan egri; cizgi icin bastan sona esit akan egri.
const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);
/** En az bu kadar gorunur; uygulama daha gec hazirlanirsa o zamana kadar bekler. */
const MIN_SHOW_MS = 1500;
const REDUCED_SHOW_MS = 450;

function hideNativeSplash() {
  void SplashScreen.hideAsync().catch(() => {});
}

/** Kalemle cekilmis gibi hafif dalgali bir cizgi (genislige gore). */
function inkPath(w: number): string {
  return `M2 6 C ${w * 0.22} 1.5, ${w * 0.48} 9.5, ${w * 0.72} 5 S ${w - 8} 3, ${w - 2} 4.5`;
}

export function LaunchIntro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [attW, setAttW] = useState(0);
  const [rowW, setRowW] = useState(0);
  const [played, setPlayed] = useState(false);
  const leaving = useRef(false);

  const shown = useSharedValue(0);
  const letters = useSharedValue(0);
  const line = useSharedValue(0);
  const tag = useSharedValue(0);
  const exit = useSharedValue(0);

  const measured = attW > 0 && rowW > 0;

  // Olculer gelince yerel acilis ekrani kalkar ve animasyon baslar.
  useEffect(() => {
    if (!measured) return;
    shown.set(1);
    hideNativeSplash();
    if (reduced) {
      letters.set(1);
      line.set(1);
      tag.set(1);
    } else {
      letters.set(withDelay(120, withTiming(1, { duration: 720, easing: EASE_OUT })));
      line.set(withDelay(560, withTiming(1, { duration: 520, easing: EASE_IN_OUT })));
      tag.set(withDelay(780, withTiming(1, { duration: 520, easing: EASE_OUT })));
    }
    const timer = setTimeout(() => setPlayed(true), reduced ? REDUCED_SHOW_MS : MIN_SHOW_MS);
    return () => clearTimeout(timer);
  }, [measured, reduced, shown, letters, line, tag]);

  // Guvenlik: olcu hic gelmezse (beklenmez) uygulama yine de acilir.
  useEffect(() => {
    const timer = setTimeout(() => {
      hideNativeSplash();
      setPlayed(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Animasyon bitti ve uygulama hazir: ekran yumusakca kaybolur.
  useEffect(() => {
    if (!played || !ready || leaving.current) return;
    leaving.current = true;
    hideNativeSplash();
    exit.set(
      withTiming(1, { duration: reduced ? 220 : 460, easing: EASE_IN_OUT }, (finished) => {
        if (finished) scheduleOnRN(onDone);
      }),
    );
  }, [played, ready, reduced, exit, onDone]);

  const skip = () => {
    letters.set(1);
    line.set(1);
    tag.set(1);
    setPlayed(true);
  };

  const rootStyle = useAnimatedStyle(() => ({ opacity: 1 - exit.get() }));
  const groupStyle = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ scale: 1 + 0.06 * exit.get() }],
  }));
  // "H." ortada baslar; "att" H'nin arkasindan cikarken ikisi birlikte sola kayar.
  const hStyle = useAnimatedStyle(() => ({ transform: [{ translateX: ((1 - letters.get()) * attW) / 2 }] }));
  const clipStyle = useAnimatedStyle(() => ({ transform: [{ translateX: ((1 - letters.get()) * attW) / 2 }] }));
  const attStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, letters.get() * 1.6),
    transform: [{ translateX: -(1 - letters.get()) * attW }],
  }));
  const dotStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (-(1 - letters.get()) * attW) / 2 }] }));
  const lineStyle = useAnimatedStyle(() => ({ width: line.get() * rowW }));
  const tagStyle = useAnimatedStyle(() => ({
    opacity: tag.get(),
    transform: [{ translateY: (1 - tag.get()) * 8 }],
  }));

  const word = { fontFamily: fonts.displayBold, fontSize: SIZE, lineHeight: SIZE * 1.1, letterSpacing: -1, color: t.label };
  const onRow = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setRowW((cur) => cur || w);
  };
  const onAtt = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setAttW((cur) => cur || w);
  };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: t.background }, rootStyle]} pointerEvents={played && ready ? 'none' : 'auto'}>
      <Pressable style={StyleSheet.absoluteFill} onPress={skip} accessibilityRole="button" accessibilityLabel={tx('Geç')} />
      <Animated.View style={[styles.group, groupStyle]} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.row} onLayout={onRow}>
          <Animated.Text style={[word, hStyle]}>H</Animated.Text>
          <Animated.View style={[styles.clip, clipStyle]} onLayout={onAtt}>
            <Animated.Text style={[word, attStyle]} numberOfLines={1}>
              att
            </Animated.Text>
          </Animated.View>
          <Animated.View style={[{ marginLeft: SIZE * 0.16, marginBottom: SIZE * 0.2 }, dotStyle]}>
            <BrandDot size={SIZE * 0.2} color={t.accent} />
          </Animated.View>
        </View>
        <View style={styles.below}>
          {/* Cizgi soldan saga, kalem gibi akar. */}
          <View style={{ width: rowW, marginTop: 4 }}>
            <Animated.View style={[styles.lineClip, lineStyle]}>
              {rowW > 0 ? (
                <Svg width={rowW} height={12}>
                  <Path d={inkPath(rowW)} stroke={t.accent} strokeWidth={2.2} strokeLinecap="round" fill="none" />
                </Svg>
              ) : null}
            </Animated.View>
          </View>
          <Animated.Text style={[styles.tagline, { color: t.secondary, fontFamily: fonts.body }, tagStyle]}>
            {tx('Yazın. Gerisini Hatt halleder.')}
          </Animated.Text>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100, alignItems: 'center', justifyContent: 'center' },
  // Yazi ekranin tam ortasinda (yerel acilis ekranindaki "H." ile ayni yerde);
  // cizgi ve slogan onun altina eklenir, ortayi kaydirmaz.
  group: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  clip: { overflow: 'hidden' },
  below: { position: 'absolute', top: '100%', width: 320, alignItems: 'center' },
  lineClip: { height: 12, overflow: 'hidden' },
  tagline: { marginTop: 18, fontSize: 15, textAlign: 'center' },
});
