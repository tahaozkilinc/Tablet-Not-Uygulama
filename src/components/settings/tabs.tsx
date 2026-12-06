/**
 * Ayarlar > Profil: kim oldugunuz (ad, unvan, sirket), ilgi alanlariniz ve el yaziniz.
 * Uye olurken yazilan ad burada hazir gosterilir, tekrar sorulmaz; yanlis
 * yazildiysa "Degistir" ile duzeltilir. Notlardan kendiliginden toplanan isim, terim ve ilgi alanlari
 * gosterilmez; yalnizca okuma ve cevaplar icin yapay zekaya baglam olarak gider.
 * Hesap ve uyelik kenar menude ayri bir sayfadir (account.tsx).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { saveProfileDetails, updateName, useProfile } from '@/lib/account';
import { calibrationProgress, removeCorrection, useCalibration } from '@/lib/calibration';
import { accountsEnabled } from '@/lib/config';
import { notify } from '@/lib/confirm';
import { friendlyMessage } from '@/lib/errors';
import { addOwnInterests, MAX_OWN_INTERESTS, splitInterestDraft } from '@/lib/interests';
import { useSettings } from '@/lib/settings';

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

  // Uye olurken yazilan ad: tekrar sorulmaz, hazir gosterilir ("Degistir" ile duzeltilir).
  const registeredName = accountsEnabled && account && !account.guest ? account.fullName.trim() : '';
  // Ad yokken (misafir, adsiz giris) yazilir; yazarken hesaba gidip kutu kaybolmasin diye
  // kutuya bir kez dokunulduysa bu sayfada acik kalir.
  const [typingName, setTypingName] = useState(false);
  const askName = !registeredName || typingName;
  const name = registeredName || s.profile.name || '';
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
        {askName ? (
          <Field
            label={tx('Ad Soyad')}
            value={s.profile.name}
            onFocus={() => setTypingName(true)}
            onChangeText={(name) => saveProfileDetails({ name })}
            autoCapitalize="words"
          />
        ) : (
          <NameRow name={registeredName} />
        )}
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
        title={tx('İlgi alanlarınız')}
        footer={tx('İsteğe bağlı. İlgi alanlarınızı yazmanız cevaplarınızı iyileştirir. Her kelimeden sonra boşluk bırakın; kelime kendiliğinden kaydedilir.')}>
        <InterestsEditor words={s.profile.interests} onChange={(interests) => saveProfileDetails({ interests })} />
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

/**
 * Uye olurken yazilan ad: hazir gosterilir. Yanlis yazildiysa "Degistir" ile
 * duzeltilir; "Kaydet" hesaptaki adi da degistirir (butun cihazlarda gorunur).
 */
function NameRow({ name }: { name: string }) {
  const t = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const clean = (draft ?? '').replace(/\s+/g, ' ').trim();
  const save = async () => {
    if (clean === name) return setDraft(null);
    if (clean.length < 2) return;
    setSaving(true);
    try {
      await updateName(clean);
      setDraft(null);
    } catch (e) {
      notify(tx('İşlem tamamlanamadı'), friendlyMessage(e));
    } finally {
      setSaving(false);
    }
  };
  if (draft === null) {
    return (
      <Row
        title={tx('Ad Soyad')}
        value={name}
        right={<Button title={tx('Değiştir')} kind="plain" small onPress={() => setDraft(name)} style={{ marginLeft: 4 }} />}
      />
    );
  }
  return (
    <View style={[styles.nameEdit, { borderBottomColor: t.separator }]}>
      <Text variant="footnote" color={t.secondary}>
        {tx('Ad Soyad')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={() => void save()}
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={100}
          returnKeyType="done"
          editable={!saving}
          accessibilityLabel={tx('Ad Soyad')}
          style={[styles.nameInput, { fontFamily: font, color: t.label, borderColor: t.border, backgroundColor: t.background }]}
        />
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Button title={tx('Vazgeç')} kind="plain" small onPress={() => setDraft(null)} disabled={saving} />
          <Button title={tx('Kaydet')} small onPress={() => void save()} loading={saving} disabled={clean.length < 2} />
        </View>
      </View>
    </View>
  );
}

/**
 * Ilgi alanlari: kullanici yazar, her bosluktan sonra kelime kendiliginden
 * kaydedilip silinebilir bir kutucuga donusur (virgul ya da "Ekle" gerekmez).
 * Yarim kalan kelime kutudan cikinca ya da Enter'a basinca kaydedilir.
 */
function InterestsEditor({ words, onChange }: { words: string[]; onChange: (words: string[]) => void }) {
  const t = useTheme();
  const [draft, setDraft] = useState('');
  const full = words.length >= MAX_OWN_INTERESTS;
  const type = (text: string) => {
    const { words: done, rest } = splitInterestDraft(text);
    if (done.length) {
      const next = addOwnInterests(words, done);
      if (next.length !== words.length) onChange(next);
    }
    setDraft(rest);
  };
  const commit = () => {
    if (!draft.trim()) return setDraft('');
    const next = addOwnInterests(words, [draft]);
    if (next.length !== words.length) onChange(next);
    setDraft('');
  };
  return (
    <View style={{ padding: 12, gap: 12 }}>
      <TextInput
        value={draft}
        onChangeText={type}
        onSubmitEditing={commit}
        onBlur={commit}
        editable={!full}
        returnKeyType="done"
        submitBehavior="submit"
        autoCapitalize="none"
        placeholder={full ? tx('En fazla {0} ilgi alanı yazılabilir.', MAX_OWN_INTERESTS) : tx('Örnek: finans vergi futbol')}
        placeholderTextColor={t.tertiary}
        accessibilityLabel={tx('İlgi alanı yazın')}
        style={[styles.termInput, { fontFamily: font, color: t.label, borderColor: t.border, backgroundColor: t.background }]}
      />
      {words.length > 0 && (
        <View style={styles.chips}>
          {words.map((word) => (
            <View key={word} style={[styles.chip, { backgroundColor: t.fill }]}>
              <Text variant="footnote" style={{ fontWeight: '600' }} numberOfLines={1}>
                {word}
              </Text>
              <Pressable
                onPress={() => onChange(words.filter((x) => x !== word))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={tx('{0} ilgi alanını kaldır', word)}>
                <Icon name="x" size={14} color={t.secondary} />
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.md, marginBottom: 24, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  nameEdit: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  nameInput: { flex: 1, minWidth: 180, fontSize: 16, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  termInput: { fontSize: 16, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', paddingLeft: 12, paddingRight: 10, paddingVertical: 7, borderRadius: 999 },
});
