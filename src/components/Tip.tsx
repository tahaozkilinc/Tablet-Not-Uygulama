/**
 * Ilk kullanimda ekranin bir yerini gosteren kisa ipucu balonu
 * ("burada bunu yapin"). "Anladim" deyince bir daha cikmaz.
 * after: once baska bir ipucu kapatilmis olmali (sirali anlatim icin).
 */
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { dismissTip, useOnboarding } from '@/lib/onboarding';

import { useTheme } from './theme';
import { Text } from './ui';
import { tx } from '@/i18n';

type Arrow = 'up-right' | 'up-left' | 'right' | 'down-left' | 'none';

export function Tip({ id, after, text, arrow = 'up-right', style }: { id: string; after?: string; text: string; arrow?: Arrow; style?: ViewStyle }) {
  const t = useTheme();
  const ob = useOnboarding();
  if (!ob || !ob.welcomeSeen || ob.tips.includes(id) || (after && !ob.tips.includes(after))) return null;
  const arrowStyle =
    arrow === 'up-right' ? { top: -6, right: 22 } : arrow === 'up-left' ? { top: -6, left: 22 } : arrow === 'right' ? { right: -6, top: 18 } : arrow === 'down-left' ? { bottom: -6, left: 22 } : null;
  return (
    <View style={[styles.wrap, style]} pointerEvents="box-none" accessibilityRole="alert">
      {arrowStyle && <View style={[styles.arrow, arrowStyle, { backgroundColor: t.ink }]} />}
      <View style={[styles.bubble, { backgroundColor: t.ink }]}>
        <Text variant="callout" color={t.onInk}>
          {text}
        </Text>
        <Pressable onPress={() => void dismissTip(id)} accessibilityRole="button" style={styles.ok}>
          <Text variant="subhead" color={t.onInk} style={{ fontWeight: '600' }}>
            {tx('Anladım')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 20, maxWidth: 290 },
  bubble: { borderRadius: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10 },
  arrow: { position: 'absolute', width: 12, height: 12, transform: [{ rotate: '45deg' }], borderRadius: 2 },
  // Metin balonun sag kenarinda hizali kalir, dokunma alani 44 px olur.
  ok: { alignSelf: 'flex-end', minHeight: 44, minWidth: 64, justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: 12, marginRight: -12, marginBottom: -8, marginTop: 2 },
});
