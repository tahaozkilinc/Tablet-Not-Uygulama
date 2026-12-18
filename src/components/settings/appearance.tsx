/**
 * Ayarlar > Gorunum: renk temasi, acik / koyu / sistem ve uygulamanin dili.
 * Ayarlar > Hakkinda: gizlilik politikasi, kullanim kosullari, surum.
 * Her tema kucuk bir onizlemeyle secilir; secim hemen uygulanir.
 */
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { Pressable, StyleSheet, View } from 'react-native';

import { tx } from '@/i18n';
import { config } from '@/lib/config';
import { openLegal } from '@/lib/legal';
import { updateSettings, useSettings } from '@/lib/settings';
import { THEME_IDS, type ThemeId } from '@/lib/themePref';

import { Icon } from '../Icon';
import { radius, THEMES, useIsDark, useTheme } from '../theme';
import { Row, Section, Segmented, Text } from '../ui';

const themeName = (id: ThemeId): string =>
  ({
    hatt: tx('Hatt (kiremit)'),
    lacivert: tx('Lacivert'),
    orman: tx('Orman'),
    murdum: tx('Mürdüm'),
    grafit: tx('Grafit'),
  })[id];

export function AppearancePage() {
  const t = useTheme();
  const s = useSettings();
  const isDark = useIsDark();
  return (
    <>
      <Section title={tx('Renk teması')}>
        <View style={styles.grid}>
          {THEME_IDS.map((id) => {
            const p = THEMES[id][isDark ? 'dark' : 'light'];
            const active = s.theme === id;
            return (
              <Pressable
                key={id}
                onPress={() => void updateSettings({ theme: id })}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                aria-checked={active}
                accessibilityLabel={themeName(id)}
                style={[styles.swatch, { borderColor: active ? t.accent : t.border, borderWidth: active ? 2 : StyleSheet.hairlineWidth }]}>
                {/* Kucuk onizleme: zemin, kart ve vurgu rengi */}
                <View style={[styles.preview, { backgroundColor: p.background }]}>
                  <View style={[styles.previewCard, { backgroundColor: p.surface, borderColor: p.border }]}>
                    <View style={[styles.previewLine, { backgroundColor: p.label, width: '70%' }]} />
                    <View style={[styles.previewLine, { backgroundColor: p.secondary, width: '45%' }]} />
                  </View>
                  <View style={[styles.previewDot, { backgroundColor: p.accent }]} />
                </View>
                <Text variant="footnote" style={{ fontWeight: active ? '600' : '400', marginTop: 6 }} numberOfLines={1}>
                  {themeName(id)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title={tx('Açık / koyu')} footer={tx('"Sistem" seçilirse cihazın açık ya da koyu ayarına uyar. Yazı sayfası her zaman açık renk kalır.')}>
        <View style={{ padding: 12 }}>
          <Segmented
            value={s.colorMode}
            onChange={(colorMode) => void updateSettings({ colorMode })}
            options={[
              { value: 'light', label: tx('Açık') },
              { value: 'dark', label: tx('Koyu') },
              { value: 'system', label: tx('Sistem') },
            ]}
          />
        </View>
      </Section>

      {/* Iki dilde de anlasilsin diye baslik her zaman iki dilde. */}
      <Section title="Dil · Language" footer={tx('Uygulamanın dili. Notlarınız hangi dilde yazıldıysa o dilde okunur ve cevaplanır.')}>
        <View style={{ padding: 12 }}>
          <Segmented
            value={s.language}
            onChange={(language) => void updateSettings({ language })}
            options={[
              { value: 'auto', label: tx('Cihazın dili') },
              { value: 'tr', label: 'Türkçe' },
              { value: 'en', label: 'English' },
            ]}
          />
        </View>
      </Section>
    </>
  );
}

/** Ornek: "1.0.0 (105)". Parantezdeki sayi Play'deki surum kodudur. */
function appVersion(): string {
  const v = Constants.expoConfig?.version ?? '1.0.0';
  const build: unknown = (Constants.expoConfig?.extra as { buildNumber?: unknown } | undefined)?.buildNumber;
  return typeof build === 'number' && build > 0 ? `${v} (${build})` : v;
}

export function AboutPage() {
  return (
    <>
      <Section>
        <Row title={tx('Gizlilik politikası')} icon="doc" right={<ExternalMark />} onPress={() => openLegal('privacy')} />
        <Row title={tx('Kullanım koşulları')} icon="doc" right={<ExternalMark />} onPress={() => openLegal('terms')} last={!config.supportEmail} />
        {config.supportEmail ? <Row title={tx('Destek')} icon="mail" value={config.supportEmail} onPress={() => void Linking.openURL(`mailto:${config.supportEmail}`)} last /> : null}
      </Section>
      <Section>
        <Row title={tx('Sürüm')} value={appVersion()} last />
      </Section>
    </>
  );
}

function ExternalMark() {
  const t = useTheme();
  return <Icon name="external" size={18} color={t.tertiary} />;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 12 },
  swatch: { width: 128, borderRadius: radius.md, padding: 8 },
  preview: { height: 64, borderRadius: radius.sm, padding: 8, justifyContent: 'space-between', overflow: 'hidden' },
  previewCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 4, padding: 6, gap: 4 },
  previewLine: { height: 4, borderRadius: 2 },
  previewDot: { position: 'absolute', right: 8, bottom: 8, width: 14, height: 14, borderRadius: 7 },
});
