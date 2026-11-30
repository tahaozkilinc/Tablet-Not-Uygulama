/**
 * Ayarlar ekraninin iki sekmesi:
 * - Profil: kim oldugunuz (ad, gorev, konular, sozluk), el yaziniz ve (hesapli
 *   surumde) hesabiniz.
 * - Sistem ayarlari: kisa bir liste; her satir kendi sayfasinda acilir.
 */
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { isConfigured } from '@/ai';
import { useProfile } from '@/lib/account';
import { calibrationProgress, removeCorrection, useCalibration } from '@/lib/calibration';
import { accountsEnabled } from '@/lib/config';
import { resetOnboarding } from '@/lib/onboarding';
import { updateSettings, useSettings } from '@/lib/settings';

import { font, radius, useTheme } from '../theme';
import { Field, IconButton, Row, Section, Text } from '../ui';
import { SETTINGS_PAGES, type SettingsSection, sectionSummary } from './pages';

export function ProfileTab() {
  const t = useTheme();
  const s = useSettings();
  const account = useProfile();
  const calibration = useCalibration();
  const [glossary, setGlossary] = useState(s.glossary.join(', '));
  const [showCorrections, setShowCorrections] = useState(false);

  const name = s.profile.name || account?.fullName || '';
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toLocaleUpperCase('tr') || '?';
  const progress = Math.round(calibrationProgress(calibration) * 100);

  return (
    <>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={[styles.avatar, { backgroundColor: t.accentSoft }]}>
          <Text variant="title" color={t.accent}>
            {initials}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="headline" style={{ fontSize: 18 }} numberOfLines={1}>
            {name || 'Adınızı yazın'}
          </Text>
          <Text variant="footnote" color={t.secondary} numberOfLines={2}>
            {accountsEnabled && account
              ? `${account.email ?? ''}${account.email ? ' · ' : ''}${account.ent.plan === 'pro' ? 'Hatt Pro' : 'Ücretsiz plan'}`
              : [s.profile.role, 'Bilgileriniz yalnızca bu cihazda saklanır'].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>

      {accountsEnabled && (
        <Section>
          <Row title="Hesap ve üyelik" subtitle="Plan, abonelik, çıkış, hesabı silme" icon="person" chevron onPress={() => router.push('/profile')} last />
        </Section>
      )}

      <Section title="Sizi tanısın" footer="Hatt isimleri, kısaltmaları ve konuları bu bilgilere göre daha doğru okur. Notlarda geçen yeni isimler sözlüğe kendiliğinden eklenir.">
        <Field label="Adınız" value={s.profile.name} onChangeText={(v) => void updateSettings({ profile: { ...s.profile, name: v } })} autoCapitalize="words" />
        <Field label="Göreviniz / şirketiniz" value={s.profile.role} onChangeText={(role) => void updateSettings({ profile: { ...s.profile, role } })} autoCapitalize="sentences" />
        <Field
          label="Sık konuştuğunuz konular"
          value={s.profile.about}
          onChangeText={(about) => void updateSettings({ profile: { ...s.profile, about } })}
          placeholder="ör. vergi, e-ticaret, satış raporları"
          multiline
          autoCapitalize="sentences"
        />
        <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 }}>
          <Text variant="footnote" color={t.secondary}>
            Kişisel sözlük (virgülle ayırın)
          </Text>
          <TextInput
            value={glossary}
            onChangeText={setGlossary}
            onBlur={() =>
              void updateSettings({
                glossary: glossary
                  .split(',')
                  .map((g) => g.trim())
                  .filter(Boolean),
              })
            }
            multiline
            placeholder="KDV, Ayşe Yılmaz, Q3 raporu"
            placeholderTextColor={t.tertiary}
            style={{ fontFamily: font, color: t.label, fontSize: 16, minHeight: 60, paddingVertical: 6 }}
          />
        </View>
      </Section>

      <Section title="El yazınız" footer="Kalibrasyon ve düzeltmeleriniz yalnızca bu cihazda saklanır ve sadece okuma isteğiyle birlikte yapay zekaya gönderilir.">
        <Row title="El yazısı kalibrasyonu" value={`Yüzde ${progress}`} chevron onPress={() => router.push('/calibration')} />
        <Row
          title="Öğrenilen düzeltmeler"
          value={String(calibration.corrections.length)}
          chevron
          onPress={() => setShowCorrections((v) => !v)}
          last={!showCorrections || !calibration.corrections.length}
        />
        {showCorrections &&
          calibration.corrections.slice(0, 60).map((c, i, all) => (
            <Row
              key={c.read + c.correct}
              title={`${c.read}  ->  ${c.correct}`}
              subtitle={c.count > 1 ? `${c.count} kez` : undefined}
              right={<IconButton name="trash" label="Sil" size={18} color={t.danger} onPress={() => void removeCorrection(c.read, c.correct)} />}
              last={i === all.length - 1}
            />
          ))}
      </Section>
    </>
  );
}

export function SystemTab() {
  const s = useSettings();
  const [aiReady, setAiReady] = useState(true);

  useEffect(() => {
    void isConfigured().then(setAiReady);
  }, [s]);

  const sections = Object.keys(SETTINGS_PAGES) as SettingsSection[];
  return (
    <>
      <Section>
        {sections.map((section, i) => (
          <Row
            key={section}
            title={SETTINGS_PAGES[section].title}
            icon={SETTINGS_PAGES[section].icon}
            value={sectionSummary(section, s, aiReady)}
            chevron
            onPress={() => router.push({ pathname: '/settings/[section]', params: { section } })}
            last={i === sections.length - 1}
          />
        ))}
      </Section>

      <Section title="Hakkında">
        <Row
          title="Tanıtımı yeniden göster"
          icon="sparkle"
          chevron
          onPress={() => {
            void resetOnboarding().then(() => {
              router.back();
              router.push('/welcome');
            });
          }}
        />
        <Row title="Sürüm" value={Constants.expoConfig?.version ?? '1.0.0'} last />
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.md, marginBottom: 24, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
