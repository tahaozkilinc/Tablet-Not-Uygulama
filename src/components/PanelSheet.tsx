/**
 * Telefonda (dar ekranda) akilli panel: ekranin altinda hep gorunen bir cubuk.
 * Cubuk yukari kaydirilinca (ya da dokununca) Sorular / Ozet / Hatirlaticilar
 * paneli asagidan acilir; asagi kaydirinca kapanir. Cubuk ayni zamanda bildirim
 * yeridir: soru cevaplanirken yukleniyor isareti, cevap gelince zil gosterir.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from './theme';

/** Kapaliyken gorunen cubugun yuksekligi (alttaki guvenli alan haric). */
export const SHEET_BAR = 64;

export function PanelSheet({
  open,
  onOpenChange,
  bar,
  label,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cubugun icerigi (durum, baslik). */
  bar: ReactNode;
  /** Ekran okuyucu icin cubugun adi. */
  label: string;
  children: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  const barH = SHEET_BAR + insets.bottom;
  const closedY = Math.max(0, height - barH);
  const y = useSharedValue(10_000);
  const closed = useSharedValue(closedY);
  const start = useSharedValue(0);
  // Surukleme bitince ayni dokunus bir de "tiklama" sayilmasin.
  const dragging = useRef(false);

  useEffect(() => {
    closed.set(closedY);
    if (!height) return;
    y.set(withTiming(open ? 0 : closedY, { duration: 260, easing: Easing.out(Easing.cubic) }));
  }, [open, closedY, height, y, closed]);

  const dragStarted = () => {
    dragging.current = true;
  };
  const dragEnded = (toOpen: boolean) => {
    setTimeout(() => {
      dragging.current = false;
    }, 250);
    onOpenChange(toOpen);
  };

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onActivate: () => {
      'worklet';
      start.set(y.value);
      scheduleOnRN(dragStarted);
    },
    onUpdate: (e) => {
      'worklet';
      y.set(Math.min(closed.value, Math.max(0, start.value + e.translationY)));
    },
    onDeactivate: (e) => {
      'worklet';
      const c = closed.value;
      // Hizli bir kaydirma yonu belirler; yavas birakista yarinin ustu acik sayilir.
      const toOpen = e.velocityY < -400 ? true : e.velocityY > 400 ? false : y.value < c / 2;
      y.set(withTiming(toOpen ? 0 : c, { duration: 220, easing: Easing.out(Easing.cubic) }));
      scheduleOnRN(dragEnded, toOpen);
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const shadeStyle = useAnimatedStyle(() => ({ opacity: closed.value > 0 ? 0.25 * (1 - y.value / closed.value) : 0 }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, shadeStyle]} pointerEvents={open ? 'auto' : 'none'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onOpenChange(false)} accessibilityElementsHidden importantForAccessibility="no" />
      </Animated.View>
      <Animated.View style={[styles.sheet, { height: height || 1, backgroundColor: t.background, borderColor: t.separator, shadowColor: '#000' }, sheetStyle]}>
        <GestureDetector gesture={pan}>
          <Pressable
            onPress={() => {
              if (!dragging.current) onOpenChange(!open);
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            aria-expanded={open}
            style={[styles.bar, { height: open ? SHEET_BAR : barH, paddingBottom: open ? 0 : insets.bottom, backgroundColor: t.surface, borderBottomColor: t.separator }]}>
            <View style={[styles.handle, { backgroundColor: t.border }]} />
            {bar}
          </Pressable>
        </GestureDetector>
        <View style={{ flex: 1 }} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
          {children}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  bar: { paddingHorizontal: 16, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  handle: { position: 'absolute', top: 6, alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
});
