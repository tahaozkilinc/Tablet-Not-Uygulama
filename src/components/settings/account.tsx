/**
 * Ayarlar > Hesap ve uyelik: hesap karti (cikis dugmesi kartin icinde), plan,
 * abonelik ve baglantilar. Cikis icin uygulamanin kendi onay penceresi acilir.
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
import { formatDate } from '@/lib/dates';
import { friendlyMessage } from '@/lib/errors';
import { openLegal } from '@/lib/legal';
import { manageSubscriptionsUrl, purchasesAvailable, restore } from '@/lib/purchases';

import { font, radius, useTheme } from '../theme';
import { Icon } from '../Icon';
import { Button, Row, Section, Text } from '../ui';

const PROVIDER: Record<string, string> = { google: 'Google', azure: 'Microsoft', apple: 'Apple' };

/** Onay sorup cikis yapar (Ayarlar listesi, kenar menu ve hesap karti ayni yolu kullanir). */
export async function askSignOut(): Promise<void> {
  if (!(await confirm(tx('Çıkış yapılsın mı?'), tx('Notlarınız bu cihazda kalır.'), tx('Çıkış yap'), false))) return;
  try {
    await logout(false);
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
          <Row title={tx('Ücretsiz üye ol')} icon="person" iconColor={t.accent} onPress={() => void becomeMember()} chevron />
          <Row title={tx('Çıkış yap')} icon="logout" iconColor={t.danger} destructive onPress={() => void askSignOut()} last />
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
        ? tx('Claude Opus 5.5 · {0} tarihinde yenilenir', formatDate(new Date(ent.proExpiresAt)))
        : tx('Claude Opus 5.5 · aktif')
      : tx('Notlarınızı Google Gemini okur · reklamlı');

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
        <Button title={tx('Çıkış yap')} icon="logout" kind="tinted" small onPress={() => void askSignOut()} />
      </View>

      <Section title={tx('Üyelik')}>
        <Row title={planTitle} subtitle={planSub} />
        {ent.plan !== 'pro' && <Row title={tx("Hatt Pro'ya geç")} icon="sparkle" onPress={() => router.push('/paywall')} chevron last={!purchasesAvailable()} />}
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

      <Section>
        <Row title={tx('Gizlilik politikası')} onPress={() => openLegal('privacy')} chevron />
        <Row title={tx('Kullanım koşulları')} onPress={() => openLegal('terms')} chevron last={!config.supportEmail} />
        {config.supportEmail ? <Row title={tx('Destek')} value={config.supportEmail} onPress={() => void Linking.openURL(`mailto:${config.supportEmail}`)} last /> : null}
      </Section>

    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16, padding: 18, borderRadius: radius.md, marginBottom: 28, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 64, height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '600', paddingVertical: 2, outlineStyle: 'none' } as object,
});
