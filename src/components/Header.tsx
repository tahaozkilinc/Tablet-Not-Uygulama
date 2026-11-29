/** Buyuk baslikli, sade ekran basligi. */
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from './theme';
import { IconButton, Text } from './ui';

export function Header({
  title,
  subtitle,
  onBack,
  right,
  compact,
  maxWidth,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
  compact?: boolean;
  /** Icerik ortalanmis bir sutundaysa baslik da ayni sutuna hizalanir. */
  maxWidth?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: t.background }}>
    <View style={[styles.wrap, { paddingTop: insets.top + 6 }, maxWidth ? { maxWidth: maxWidth + 8, width: '100%', alignSelf: 'center' } : null]}>
      <View style={styles.bar}>
        {onBack ? (
          <IconButton name="chevronLeft" label="Geri" onPress={onBack} color={t.accent} size={26} />
        ) : (
          <View style={{ width: 4 }} />
        )}
        {compact && (
          <Text variant="headline" numberOfLines={1} style={styles.compactTitle}>
            {title}
          </Text>
        )}
        <View style={styles.right}>{right}</View>
      </View>
      {!compact && (
        <View style={styles.titleWrap}>
          <Text variant="largeTitle" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="subhead" color={t.secondary} style={{ marginTop: 2 }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      )}
    </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto' },
  titleWrap: { paddingHorizontal: 8, paddingBottom: 10 },
  compactTitle: { position: 'absolute', left: 60, right: 60, textAlign: 'center' },
});
