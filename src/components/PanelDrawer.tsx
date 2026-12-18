/**
 * Telefonda (dar ekranda) akilli panel: sagdan acilan bir cekmece.
 *
 * Kapaliyken ekranin sag kenarinda kucuk bir sekme gorunur. Sekme sola
 * kaydirilinca (ya da dokununca) Sorular / Ozet / Hatirlaticilar paneli
 * yandan acilir; saga kaydirinca, sekmeye ya da bosluga dokununca kapanir.
 * Sekme ayni zamanda bildirim yeridir: okunurken ve soru cevaplanirken
 * yukleniyor isareti, cevap gelince kirmizi rozet gosterir; yaninda kisa bir
 * aciklama ("Okunuyor", "Cevap geldi") belirir.
 */
import { type ReactNode, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from './theme';

/** Kenardaki sekmenin genisligi. */
export const DRAWER_TAB = 44;
/** Sekmenin cizim alaninin ustunden uzakligi. */
export const DRAWER_TAB_TOP = 14;

export function PanelDrawer({
  open,
  onOpenChange,
  tab,
  label,
  note,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sekmenin icerigi (durum ikonu, rozet). */
  tab: ReactNode;
  /** Ekran okuyucu icin sekmenin adi. */
  label: string;
  /** Kapaliyken sekmenin yaninda gorunen kisa durum yazisi (yoksa bos). */
  note?: ReactNode;
  children: ReactNode;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  // Solda bir serit acik kalir: sekme orada durur, dokununca panel kapanir.
  const drawerW = Math.min(420, Math.max(260, width - 52));
  const x = useSharedValue(drawerW);
  const closed = useSharedValue(drawerW);
  const start = useSharedValue(0);
  // Surukleme bitince ayni dokunus bir de "tiklama" sayilmasin.
  const dragging = useRef(false);

  useEffect(() => {
    closed.set(drawerW);
    x.set(withTiming(open ? 0 : drawerW, { duration: 260, easing: Easing.out(Easing.cubic) }));
  }, [open, drawerW, x, closed]);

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
    activeOffsetX: [-8, 8],
    failOffsetY: [-24, 24],
    onActivate: () => {
      'worklet';
      start.set(x.value);
      scheduleOnRN(dragStarted);
    },
    onUpdate: (e) => {
      'worklet';
      x.set(Math.min(closed.value, Math.max(0, start.value + e.translationX)));
    },
    onDeactivate: (e) => {
      'worklet';
      const c = closed.value;
      // Hizli bir kaydirma yonu belirler; yavas birakista yarinin solu acik sayilir.
      const toOpen = e.velocityX < -400 ? true : e.velocityX > 400 ? false : x.value < c / 2;
      x.set(withTiming(toOpen ? 0 : c, { duration: 220, easing: Easing.out(Easing.cubic) }));
      scheduleOnRN(dragEnded, toOpen);
    },
  });

  const drawerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const shadeStyle = useAnimatedStyle(() => ({ opacity: closed.value > 0 ? 0.25 * (1 - x.value / closed.value) : 0 }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, shadeStyle]} pointerEvents={open ? 'auto' : 'none'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onOpenChange(false)} accessibilityElementsHidden importantForAccessibility="no" />
      </Animated.View>
      <Animated.View style={[styles.drawer, { width: drawerW }, drawerStyle]} pointerEvents="box-none">
        {!open && note ? (
          <Pressable onPress={() => onOpenChange(true)} style={styles.note} accessibilityElementsHidden importantForAccessibility="no">
            {note}
          </Pressable>
        ) : null}
        <GestureDetector gesture={pan}>
          <Pressable
            onPress={() => {
              if (!dragging.current) onOpenChange(!open);
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            aria-expanded={open}
            style={[styles.tab, { backgroundColor: t.surface, borderColor: t.border, shadowColor: '#000' }]}>
            {tab}
          </Pressable>
        </GestureDetector>
        <View
          style={[styles.content, { backgroundColor: t.background, borderColor: t.separator, shadowColor: '#000' }]}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
          {children}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: { position: 'absolute', top: 0, bottom: 0, right: 0 },
  content: {
    flex: 1,
    borderLeftWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: -4, height: 0 },
    elevation: 12,
  },
  tab: {
    position: 'absolute',
    left: -DRAWER_TAB,
    top: DRAWER_TAB_TOP,
    width: DRAWER_TAB,
    minHeight: 88,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 14,
    borderBottomLeftRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRightWidth: 0,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: -2, height: 2 },
    elevation: 6,
  },
  // Sekmenin hemen solunda, ayni hizada.
  note: { position: 'absolute', right: '100%', marginRight: DRAWER_TAB + 8, top: DRAWER_TAB_TOP + 24 },
});
