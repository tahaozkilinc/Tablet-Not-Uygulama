/**
 * Ilk acilis tanitimi: uc kisa adim. Her adimda ornek nottaki gercek el
 * yazisindan bir satir ve Hatt'in ondan cikardigi sonuc gosterilir.
 * Adimlar arasinda parmakla saga/sola kaydirilarak gezilir (ileri butonu yok).
 * Kosedeki TR/EN secimiyle tanitim ve tum uygulama dili degisir.
 * Sonunda ornek not acilir ya da hemen baslanir.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isConfigured } from '@/ai';
import { BrandDot } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { InkLine } from '@/components/InkLine';
import { Wordmark } from '@/components/LoginScreen';
import { fonts, PAPER, radius, useTheme } from '@/components/theme';
import { Button, Text } from '@/components/ui';
import { accountsEnabled, serverEnabled } from '@/lib/config';
import { markWelcomeSeen, SAMPLE_ID } from '@/lib/onboarding';
import { updateSettings } from '@/lib/settings';
import { tx, useLang } from '@/i18n';

/** Tanitim adimlari (dil degisince yeniden olusturulur). */
const stepsFor = () => [
  {
    line: 0,
    title: tx('Kalemle yazın'),
    text: tx('Toplantıda yeni bir not açın ve kağıda yazar gibi yazın. Yazmayı bıraktığınızda Hatt sayfayı okur ve temiz metne çevirir.'),
  },
  {
    line: 2,
    title: tx('Sorunuzu ? ile bitirin'),
    text: tx('Soru işaretiyle biten ya da "araştır" yazan satırları Hatt yapay zekaya sorar; cevabı kaynağıyla notun yanına yazar.'),
  },
  {
    line: 4,
    title: tx('Tarih yazın, Hatt hatırlatsın'),
    text: tx('"Cumaya kadar", "yarın 15:00" gibi tarihli işler görev olur, takvime düşer ve zamanı gelince bildirim gelir.'),
  },
];

/** Kosedeki dil secimi: TR / EN. Secim tum uygulamaya uygulanir ve kaydedilir. */
function LangToggle() {
  const t = useTheme();
  const lang = useLang();
  const opt = (code: 'tr' | 'en', label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        if (lang !== code) void updateSettings({ language: code });
      }}
      style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: lang === code ? t.accent : 'transparent' }}>
      <Text variant="footnote" style={{ fontWeight: '700' }} color={lang === code ? t.onInk : t.secondary}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, borderRadius: radius.sm, overflow: 'hidden' }}>
      {opt('tr', 'TR')}
      {opt('en', 'EN')}
    </View>
  );
}

function Result({ step }: { step: number }) {
  const t = useTheme();
  if (step === 0) {
    return (
      <View style={[styles.result, { borderColor: t.border, backgroundColor: t.background }]}>
        <Text variant="overline" color={t.secondary}>
          {tx('TEMİZ METİN')}
        </Text>
        <Text variant="headline" style={{ fontFamily: fonts.display, fontSize: 18, marginTop: 6 }}>
          {tx('Haftalık bütçe toplantısı')}
        </Text>
        <Text variant="subhead" color={t.secondary} style={{ marginTop: 2 }}>
          {tx('2027 bütçesi onaylandı. Pazarlama %10 azalacak.')}
        </Text>
      </View>
    );
  }
  if (step === 1) {
    return (
      <View style={[styles.result, { borderColor: t.border, backgroundColor: t.background }]}>
        <View style={styles.row}>
          <Icon name="question" size={18} color={t.accent} />
          <Text variant="headline">{tx('KDV iadesi ne zaman yatar?')}</Text>
        </View>
        <Text variant="subhead" style={{ marginTop: 6 }}>
          {tx('Süre, iadenin türüne ve belgelere göre değişir; teminatla ya da YMM raporuyla verilen talepler genellikle daha hızlı sonuçlanır.')}
        </Text>
        <Text variant="caption" color={t.tertiary} style={{ marginTop: 6 }}>
          {tx('Kaynak: Gelir İdaresi Başkanlığı')}
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.result, { borderColor: t.border, backgroundColor: t.background }]}>
      <View style={styles.row}>
        <View style={[styles.circle, { borderColor: t.tertiary }]} />
        <View style={{ flex: 1 }}>
          <Text variant="headline">{tx('Raporu bitir')}</Text>
          <Text variant="footnote" color={t.accent}>
            {tx('Cuma 18:00 · Ayşe')}
          </Text>
        </View>
        <Icon name="bell" size={18} color={t.accent} />
      </View>
      <Text variant="caption" color={t.secondary} style={{ marginTop: 8 }}>
        {tx('Takvime eklendi, zamanında hatırlatılacak.')}
      </Text>
    </View>
  );
}

/** Tek bir tanitim sayfasinin icerigi (kart + baslik + aciklama). */
function Step({ index, total }: { index: number; total: number }) {
  const t = useTheme();
  const STEPS = stepsFor();
  const s = STEPS[index];
  return (
    <View style={styles.column}>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        {/* Kagit her temada beyazdir; ustundeki yazilar kagidin renkleriyle cizilir. */}
        <View style={[styles.paper, { backgroundColor: PAPER.bg, borderColor: t.border }]}>
          <Text variant="caption" color={PAPER.caption} style={{ marginBottom: 6 }}>
            {tx('Kağıtta')}
          </Text>
          <InkLine line={s.line} />
        </View>
        <View style={styles.arrowRow}>
          <View style={[styles.hair, { backgroundColor: t.separator }]} />
          <BrandDot size={8} color={t.accent} />
          <View style={[styles.hair, { backgroundColor: t.separator }]} />
        </View>
        <Result step={index} />
      </View>

      <Text variant="overline" color={t.accent} style={{ marginTop: 26 }}>
        {`${index + 1} / ${total}`}
      </Text>
      <Text variant="title" style={{ marginTop: 6 }}>
        {s.title}
      </Text>
      <Text variant="callout" color={t.secondary} style={{ marginTop: 8 }}>
        {s.text}
      </Text>
    </View>
  );
}

export default function Welcome() {
  const STEPS = stepsFor();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [step, setStep] = useState(0);
  const [aiReady, setAiReady] = useState(true);
  const last = step === STEPS.length - 1;

  useEffect(() => {
    void isConfigured().then(setAiReady);
  }, []);

  const finish = async (to?: 'sample' | 'settings') => {
    await markWelcomeSeen();
    // Tanitim ekranindayken sayfa yenilendiyse geri gidilecek ekran yoktur.
    if (router.canGoBack()) router.back();
    else router.replace('/');
    if (to === 'sample') router.push({ pathname: '/note/[id]', params: { id: SAMPLE_ID } });
    if (to === 'settings') router.push({ pathname: '/settings/[section]', params: { section: 'ai' } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.background, paddingTop: insets.top + 16 }}>
      <View style={styles.top}>
        <Wordmark size={28} />
        <View style={styles.topRight}>
          <LangToggle />
          {!last && <Button title={tx('Atla')} kind="plain" small onPress={() => void finish()} />}
        </View>
      </View>

      {/* Sayfalar parmakla saga/sola kaydirilarak gezilir; ileri butonu yok. */}
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const i = Math.max(0, Math.min(STEPS.length - 1, Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width))));
          if (i !== step) setStep(i);
        }}
        style={{ flex: 1 }}>
        {STEPS.map((_, i) => (
          <ScrollView key={i} style={{ width }} contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
            <Step index={i} total={STEPS.length} />
          </ScrollView>
        ))}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.dots}>
          {STEPS.map((_, i) => (
            <BrandDot key={i} size={7} color={i === step ? t.accent : t.border} />
          ))}
        </View>
        {last ? (
          <View style={styles.actions}>
            <Button title={tx('Örnek notu incele')} onPress={() => void finish('sample')} />
            <Button title={tx('Hemen başla')} kind="tinted" onPress={() => void finish()} />
            {(!accountsEnabled || !serverEnabled) && !aiReady && (
              <View style={[styles.note, { backgroundColor: t.accentSoft }]}>
                <Text variant="footnote">
                  {tx('Kendi notlarınızın okunması için ücretsiz bir Gemini anahtarı bağlayın; Google hesabınızla 1 dakikada alınır.')}
                </Text>
                <Button title={tx('Yapay zekayı bağla')} kind="plain" small onPress={() => void finish('settings')} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} />
              </View>
            )}
          </View>
        ) : (
          <Text variant="caption" color={t.tertiary} style={{ marginTop: 14 }}>
            {tx('Kaydırarak ilerleyin')}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, marginBottom: 10 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  page: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingTop: 10, paddingBottom: 16 },
  column: { width: '100%', maxWidth: 460 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: 14, overflow: 'hidden' },
  paper: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm + 2, paddingHorizontal: 12, paddingVertical: 10 },
  arrowRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 12 },
  hair: { flex: 1, height: StyleSheet.hairlineWidth },
  result: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm + 2, padding: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5 },
  footer: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 6 },
  dots: { flexDirection: 'row', gap: 8, marginTop: 8 },
  actions: { marginTop: 18, gap: 10, width: '100%', maxWidth: 460 },
  note: { borderRadius: radius.md, padding: 12, marginTop: 6 },
});
