/**
 * Tek satirlik ekran basligi: geri, serif baslik ve sagda eylemler ayni
 * satirda; altinda ince bir cizgi. Tablette dikey alan kazandirir.
 */
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from './theme';
import { IconButton, Text } from './ui';
import { tx } from '@/i18n';

export function Header({
  title,
  subtitle,
  onBack,
  right,
  maxWidth,
  brand,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
  compact?: boolean;
  /** Icerik ortalanmis bir sutundaysa baslik da ayni sutuna hizalanir. */
  maxWidth?: number;
  /** Basligin yaninda Hatt'in nokta isareti */
  brand?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: t.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }}>
      <View style={[styles.wrap, { paddingTop: insets.top + 10 }, maxWidth ? { maxWidth: maxWidth + 8, width: '100%', alignSelf: 'center' } : null]}>
        <View style={styles.bar}>
          {onBack ? <IconButton name="chevronLeft" label={tx('Geri')} onPress={onBack} color={t.label} size={24} style={{ marginLeft: -6 }} /> : null}
          <View style={{ flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text variant="largeTitle" numberOfLines={1}>
                {title}
              </Text>
              {brand ? <View style={[styles.dot, { backgroundColor: t.accent }]} /> : null}
            </View>
            {subtitle ? (
              <Text variant="footnote" color={t.secondary}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <View style={styles.right}>{right}</View>
        </View>
      </View>
    </View>
  );
}

/** Hatt'in isareti: hat sanatindaki olcu birimi olan kare nokta (45 derece donuk). */
export function BrandDot({ size = 10, color }: { size?: number; color: string }) {
  return <View style={{ width: size, height: size, backgroundColor: color, transform: [{ rotate: '45deg' }], borderRadius: 1.5 }} />;
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 52, paddingBottom: 10 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  dot: { width: 9, height: 9, transform: [{ rotate: '45deg' }], borderRadius: 1.5, marginTop: 6 },
});
