/**
 * Ucretsiz planda reklam alani: not listesinin altinda ve akilli panelin
 * sonunda. Yazi sayfasinin (kalemle yazilan alan) icinde asla reklam yoktur.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { bannerUnitId, useAdsModule, useShowAds } from '@/lib/ads';

import { useTheme } from './theme';
import { Text } from './ui';
import { tx } from '@/i18n';

export function AdSlot({ style }: { style?: object }) {
  const t = useTheme();
  const show = useShowAds();
  const m = useAdsModule();
  const [failed, setFailed] = useState(false);
  if (!show || !m || failed) return null;
  const { BannerAd, BannerAdSize } = m;
  return (
    <View style={[styles.wrap, { borderColor: t.border, backgroundColor: t.surface }, style]}>
      <Text variant="caption" color={t.tertiary} style={styles.label}>
        {tx('Reklam')}
      </Text>
      <BannerAd
        unitId={bannerUnitId(m)}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: true }}
        onAdFailedToLoad={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, overflow: 'hidden', alignItems: 'center', paddingBottom: 6 },
  label: { alignSelf: 'flex-start', marginLeft: 10, marginTop: 4, marginBottom: 2 },
});
