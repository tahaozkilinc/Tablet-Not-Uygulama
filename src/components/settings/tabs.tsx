/**
 * Ayarlar > Profil: kim oldugunuz (ad, unvan, sirket), sik kullanilan terimler ve el yaziniz.
 * Hesap ve uyelik kenar menude ayri bir sayfadir (account.tsx).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { saveProfileDetails, useProfile } from '@/lib/account';
import { calibrationProgress, removeCorrection, useCalibration } from '@/lib/calibration';
import { accountsEnabled } from '@/lib/config';
import { updateSettings, useSettings } from '@/lib/settings';

import { Icon } from '../Icon';
import { font, radius, useTheme } from '../theme';
import { Button, Field, IconButton, Row, Section, Text } from '../ui';
import { tx } from '@/i18n';

export function ProfilePage() {
  const t = useTheme();
  const s = useSettings();
  const account = useProfile();
  const calibration = useCalibration();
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
      </View>

      <Section
        title={tx('Profil bilgileri')}
        footer={
          accountsEnabled && account && !account.guest
            ? `${tx('Bu bilgiler yalnızca el yazınızın doğru okunması ve sorularınızın doğru cevaplanması için kullanılır.')} ${tx('Hesabınızla giriş yaptığınız bütün cihazlarda aynıdır.')}`
            : tx('Bu bilgiler yalnızca el yazınızın doğru okunması ve sorularınızın doğru cevaplanması için kullanılır.')
        }>
        <Field label={tx('Ad Soyad')} value={s.profile.name} onChangeText={(name) => saveProfileDetails({ name })} autoCapitalize="words" />
        <Field
          label={tx('Unvan')}
          placeholder={tx('Örnek: Finans Müdürü')}
          value={s.profile.role}
          onChangeText={(role) => saveProfileDetails({ role })}
          autoCapitalize="words"
        />
        <Field
          label={tx('Şirket / Kurum')}
          placeholder={tx('Örnek: Hatt Teknoloji A.Ş.')}
          value={s.profile.company ?? ''}
          onChangeText={(company) => saveProfileDetails({ company })}
          autoCapitalize="words"
          last
        />
      </Section>

      <Section
        title={tx('Sık kullanılan isim ve terimler')}
        footer={tx('Notlarınızda sık geçen kişi, kurum, ürün adlarını ve kısaltmaları ekleyin; Hatt el yazınızda bunları doğru okur. Notlarınızda geçen yeni isimler buraya kendiliğinden eklenir.')}>
        <TermsEditor terms={s.glossary} onChange={(glossary) => void updateSettings({ glossary })} />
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

/** Ilk bakista gosterilen terim sayisi; fazlasi "Tumunu goster" ile acilir. */
const TERMS_PREVIEW = 24;

/**
 * Sik kullanilan isim ve terimler: her biri silinebilir bir kutucuk. Yeni terim
 * yazilip "Ekle" (ya da klavyede Enter) ile eklenir; virgulle birden fazlasi
 * tek seferde eklenebilir.
 */
function TermsEditor({ terms, onChange }: { terms: string[]; onChange: (terms: string[]) => void }) {
  const t = useTheme();
  const [draft, setDraft] = useState('');
  const [showAll, setShowAll] = useState(false);
  const add = () => {
    const seen = new Set(terms.map((x) => x.toLocaleLowerCase('tr')));
    const fresh: string[] = [];
    for (const raw of draft.split(',')) {
      const term = raw.trim().slice(0, 60);
      const key = term.toLocaleLowerCase('tr');
      if (term && !seen.has(key)) {
        seen.add(key);
        fresh.push(term);
      }
    }
    setDraft('');
    if (fresh.length) onChange([...fresh, ...terms]);
  };
  const shown = showAll ? terms : terms.slice(0, TERMS_PREVIEW);
  return (
    <View style={{ padding: 12, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          returnKeyType="done"
          blurOnSubmit={false}
          placeholder={tx('Örnek: KDV, Ayşe Yılmaz')}
          placeholderTextColor={t.tertiary}
          accessibilityLabel={tx('Yeni terim')}
          style={[styles.termInput, { fontFamily: font, color: t.label, borderColor: t.border, backgroundColor: t.background }]}
        />
        <Button title={tx('Ekle')} small icon="plus" onPress={add} disabled={!draft.trim()} />
      </View>
      {terms.length ? (
        <View style={styles.chips}>
          {shown.map((term) => (
            <View key={term} style={[styles.chip, { backgroundColor: t.fill }]}>
              <Text variant="footnote" style={{ fontWeight: '600' }} numberOfLines={1}>
                {term}
              </Text>
              <Pressable
                onPress={() => onChange(terms.filter((x) => x !== term))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={tx('{0} terimini kaldır', term)}>
                <Icon name="x" size={14} color={t.secondary} />
              </Pressable>
            </View>
          ))}
          {terms.length > TERMS_PREVIEW && (
            <Pressable onPress={() => setShowAll((v) => !v)} style={[styles.chip, { backgroundColor: t.accentSoft }]} accessibilityRole="button">
              <Text variant="footnote" color={t.accent} style={{ fontWeight: '600' }}>
                {showAll ? tx('Daha az göster') : tx('Tümünü göster ({0})', terms.length)}
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Text variant="footnote" color={t.secondary}>
          {tx('Henüz terim eklenmedi.')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.md, marginBottom: 24, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  termInput: { flex: 1, minWidth: 0, fontSize: 16, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', paddingLeft: 12, paddingRight: 10, paddingVertical: 7, borderRadius: 999 },
});
