/**
 * Ayarlar > Hesap ve uyelik: hesap karti, plan, abonelik ve baglantilar.
 * "Cikis yap" yalnizca Ayarlar menusundedir (kenar menu / liste); askSignOut
 * oradan cagrilir ve uygulamanin kendi onay penceresini acar.
 *
 * Hesap uygulamanin icinden silinmez. Silme talebi, Google Play'in istedigi
 * web sayfasindan yapilir (public/legal/delete-account.html).
 */
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { tx } from '@/i18n';
import { becomeMember, loadProfile, logout, refreshSubscription, updateName, useProfile } from '@/lib/account';
import { config } from '@/lib/config';
import { confirm, notify } from '@/lib/confirm';
import { formatDate, formatTime } from '@/lib/dates';
import { friendlyMessage } from '@/lib/errors';
import { openLegal } from '@/lib/legal';
import { notesLeaveWithAccount, useSyncStatus } from '@/lib/noteSync';
import { manageSubscriptionsUrl, purchasesAvailable, restore } from '@/lib/purchases';
import { updateSettings, useSettings } from '@/lib/settings';

import { font, radius, useTheme } from '../theme';
import { Icon } from '../Icon';
import { Row, Section, Text } from '../ui';

const PROVIDER: Record<string, string> = { google: 'Google', azure: 'Microsoft', apple: 'Apple' };

/** Onay sorup cikis yapar (Ayarlar listesi, kenar menu ve hesap karti ayni yolu kullanir). */
export async function askSignOut(): Promise<void> {
  // Notlar hesapta saklaniyorsa cihazdan kaldirilir (baskasinin cihazinda kalmasin).
  const leave = notesLeaveWithAccount();
  const body = leave
    ? tx('Notlarınız hesabınızda saklı kalır; bu cihazdan kaldırılır ve yeniden giriş yaptığınızda geri gelir.')
    : tx('Notlarınız bu cihazda kalır.');
  if (!(await confirm(tx('Çıkış yapılsın mı?'), body, tx('Çıkış yap'), false))) return;
  try {
    const { keptNotes } = await logout(false);
    if (keptNotes > 0) {
      notify(tx('Bazı notlar cihazda kaldı'), tx('{0} not internet olmadığı için hesabınıza gönderilemedi; kaybolmasın diye bu cihazda bırakıldı.', keptNotes));
    }
  } catch (e) {
    notify(tx('İşlem tamamlanamadı'), friendlyMessage(e));
  }
}

export function AccountPage() {
  const t = useTheme();
  const profile = useProfile();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void loadProfile().catch(() => {});
  }, []);

  if (!profile) return <ActivityIndicator style={{ marginTop: 40 }} />;

  // Misafir: ad, e-posta ve abonelik yok; kalan soru hakki ve ucretsiz uyelik.
  if (profile.guest) {
    return (
      <>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={[styles.avatar, { backgroundColor: t.accentSoft }]}>
            <Icon name="person" size={28} color={t.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 190 }}>
            <Text variant="headline" style={{ fontSize: 20 }}>
              {tx('Misafir')}
            </Text>
            <Text variant="subhead" color={t.secondary}>
              {profile.guestLeft ? tx('{0} soru hakkınız kaldı', profile.guestLeft) : tx('Misafir deneme hakkınız doldu')}
            </Text>
          </View>
        </View>
        <Section footer={tx('Ücretsiz üye olunca sorularınızı sınırsız sorarsınız. Bu cihazdaki notlarınız olduğu gibi kalır.')}>
          <Row title={tx('Ücretsiz üye ol')} icon="person" iconColor={t.accent} onPress={() => void becomeMember()} chevron last />
        </Section>
        <Section>
          <Row title={tx('Gizlilik politikası')} onPress={() => openLegal('privacy')} chevron />
          <Row title={tx('Kullanım koşulları')} onPress={() => openLegal('terms')} chevron last />
        </Section>
      </>
    );
  }

  const ent = profile.ent;
  const initials = (profile.fullName || profile.email || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase('tr');
  const planTitle = ent.plan === 'pro' ? tx('Hatt Pro') : tx('Ücretsiz');
  const planSub =
    ent.plan === 'pro'
      ? ent.proExpiresAt && !ent.proExpiresAt.startsWith('9999')
        ? tx('Daha iyi okuma, reklamsız · {0} tarihinde yenilenir', formatDate(new Date(ent.proExpiresAt)))
        : tx('Daha iyi okuma, reklamsız · aktif')
      : tx('Ücretsiz · reklamlı');

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notify(tx('İşlem tamamlanamadı'), friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={[styles.avatar, { backgroundColor: t.accentSoft }]}>
          <Text variant="title" color={t.accent}>
            {initials}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 190 }}>
          <TextInput
            value={nameDraft ?? profile.fullName}
            onChangeText={setNameDraft}
            onBlur={() => {
              if (nameDraft != null && nameDraft !== profile.fullName) void act('name', () => updateName(nameDraft));
              setNameDraft(null);
            }}
            placeholder={tx('Adınız')}
            placeholderTextColor={t.tertiary}
            maxLength={100}
            style={[styles.name, { color: t.label, fontFamily: font }]}
            accessibilityLabel={tx('Adınız')}
          />
          <Text variant="subhead" color={t.secondary}>
            {profile.email ?? ''}
          </Text>
          {PROVIDER[profile.provider] ? (
            <Text variant="footnote" color={t.tertiary} style={{ marginTop: 2 }}>
              {tx('{0} ile giriş yapıldı', PROVIDER[profile.provider])}
            </Text>
          ) : null}
        </View>
      </View>

      <Section title={tx('Üyelik')}>
        <Row title={planTitle} subtitle={planSub} />
        {ent.plan !== 'pro' && purchasesAvailable() && <Row title={tx("Hatt Pro'ya geç")} icon="sparkle" onPress={() => router.push('/paywall')} chevron last={!purchasesAvailable()} />}
        {ent.plan === 'pro' && <Row title={tx('Aboneliği yönet')} onPress={() => void Linking.openURL(manageSubscriptionsUrl())} chevron last={!purchasesAvailable()} />}
        {purchasesAvailable() && (
          <Row
            title={tx('Satın alımları geri yükle')}
            onPress={() =>
              void act('restore', async () => {
                await restore();
                await refreshSubscription();
                notify(tx('Tamam'), tx('Satın alımlarınız kontrol edildi.'));
              })
            }
            right={busy === 'restore' ? <ActivityIndicator /> : undefined}
            last
          />
        )}
      </Section>

      <NotesSyncSection />

      <Section>
        <Row title={tx('Gizlilik politikası')} onPress={() => openLegal('privacy')} chevron />
        <Row title={tx('Kullanım koşulları')} onPress={() => openLegal('terms')} chevron last={!config.supportEmail} />
        {config.supportEmail ? <Row title={tx('Destek')} value={config.supportEmail} onPress={() => void Linking.openURL(`mailto:${config.supportEmail}`)} last /> : null}
      </Section>

      {/* Hesap uygulamadan silinmez; talep web formuyla iletilir (Google Play bu baglantiyi ister). */}
      <Section footer={tx('Hesabınızın ve bağlı verilerinizin silinmesini web sayfamızdaki formla isteyebilirsiniz.')}>
        <Row title={tx('Hesap silme talebi')} onPress={() => openLegal('delete-account')} chevron last />
      </Section>

    </>
  );
}

/** Notlarin cihazlar arasinda esitlenmesi: ac / kapat ve son durum. */
function NotesSyncSection() {
  const s = useSettings();
  const sync = useSyncStatus();
  const status = !s.cloudSync
    ? tx('Kapalı. Yeni notlarınız yalnızca bu cihazda kalır.')
    : sync.phase === 'syncing'
    ? tx('Eşitleniyor...')
    : sync.phase === 'offline'
    ? tx('İnternete bağlanınca eşitlenecek.')
    : sync.lastSync
    ? tx('Son eşitleme: {0}', formatTime(new Date(sync.lastSync)))
    : tx('Açık');
  return (
    <Section
      title={tx('Notlarınız')}
      footer={tx('Açıkken notlarınız hesabınızda saklanır; aynı hesapla giriş yaptığınız telefon, tablet ve bilgisayarda görünür. Kapatırsanız yeni notlarınız yalnızca bu cihazda kalır.')}>
      <Row
        title={tx('Cihazlar arasında eşitle')}
        subtitle={status}
        switchValue={s.cloudSync}
        onSwitch={(cloudSync) => void updateSettings({ cloudSync })}
        last
      />
    </Section>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16, padding: 18, borderRadius: radius.md, marginBottom: 28, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 64, height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '600', paddingVertical: 2, outlineStyle: 'none' } as object,
});
