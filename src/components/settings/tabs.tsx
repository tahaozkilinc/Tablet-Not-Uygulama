/**
 * Ayarlar > Profil: kim oldugunuz (ad, gorev, konular, sozluk) ve el yaziniz.
 * Hesap ve uyelik kenar menude ayri bir sayfadir (account.tsx).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { useProfile } from '@/lib/account';
import { calibrationProgress, removeCorrection, useCalibration } from '@/lib/calibration';
import { accountsEnabled } from '@/lib/config';
import { updateSettings, useSettings } from '@/lib/settings';

import { font, radius, useTheme } from '../theme';
import { Button, Field, IconButton, Row, Section, Text } from '../ui';
import { askSignOut } from './account';
import { tx } from '@/i18n';

export function ProfilePage() {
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
        <View style={{ flex: 1, minWidth: 190 }}>
          <Text variant="headline" style={{ fontSize: 18 }} numberOfLines={1}>
            {name || tx('Adınızı yazın')}
          </Text>
          <Text variant="footnote" color={t.secondary} numberOfLines={2}>
            {accountsEnabled && account?.guest
              ? `${tx('Misafir')} · ${tx('{0} soru hakkınız kaldı', account.guestLeft ?? 0)}`
              : accountsEnabled && account
              ? `${account.email ?? ''}${account.email ? ' · ' : ''}${account.ent.plan === 'pro' ? tx('Hatt Pro') : tx('Ücretsiz plan')}`
              : [s.profile.role, tx('Bilgileriniz yalnızca bu cihazda saklanır')].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {accountsEnabled && account ? <Button title={tx('Çıkış yap')} icon="logout" kind="tinted" small onPress={() => void askSignOut()} /> : null}
      </View>

      <Section title={tx('Sizi tanısın')} footer={tx('Hatt isimleri, kısaltmaları ve konuları bu bilgilere göre daha doğru okur. Notlarda geçen yeni isimler sözlüğe kendiliğinden eklenir.')}>
        <Field label={tx('Adınız')} value={s.profile.name} onChangeText={(v) => void updateSettings({ profile: { ...s.profile, name: v } })} autoCapitalize="words" />
        <Field label={tx('Göreviniz / şirketiniz')} value={s.profile.role} onChangeText={(role) => void updateSettings({ profile: { ...s.profile, role } })} autoCapitalize="sentences" />
        <Field
          label={tx('Sık konuştuğunuz konular')}
          value={s.profile.about}
          onChangeText={(about) => void updateSettings({ profile: { ...s.profile, about } })}
          placeholder={tx('ör. vergi, e-ticaret, satış raporları')}
          multiline
          autoCapitalize="sentences"
        />
        <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 }}>
          <Text variant="footnote" color={t.secondary}>
            {tx('Kişisel sözlük (virgülle ayırın)')}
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
            placeholder={tx('KDV, Ayşe Yılmaz, Q3 raporu')}
            placeholderTextColor={t.tertiary}
            style={{ fontFamily: font, color: t.label, fontSize: 16, minHeight: 60, paddingVertical: 6 }}
          />
        </View>
      </Section>

      <Section title={tx('El yazınız')} footer={tx('Kalibrasyon ve düzeltmeleriniz yalnızca bu cihazda saklanır ve sadece okuma isteğiyle birlikte yapay zekaya gönderilir.')}>
        <Row title={tx('El yazısı kalibrasyonu')} value={tx('Yüzde {0}', progress)} chevron onPress={() => router.push('/calibration')} />
        <Row
          title={tx('Öğrenilen düzeltmeler')}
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
              subtitle={c.count > 1 ? tx('{0} kez', c.count) : undefined}
              right={<IconButton name="trash" label={tx('Sil')} size={18} color={t.danger} onPress={() => void removeCorrection(c.read, c.correct)} />}
              last={i === all.length - 1}
            />
          ))}
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.md, marginBottom: 24, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
