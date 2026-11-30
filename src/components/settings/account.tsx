/**
 * Ayarlar > Hesap ve uyelik: hesap karti, plan, abonelik, baglantilar, cikis.
 *
 * Hesabi silme Google Play ve App Store kurali geregi uygulamanin icinde
 * bulunmak zorundadir; one cikarilmaz, sayfanin en altinda kucuk bir
 * baglantidir. Cikis ve silme icin uygulamanin kendi onay penceresi acilir.
 */
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { tx } from '@/i18n';
import { deleteAccount, loadProfile, logout, refreshSubscription, updateName, useProfile } from '@/lib/account';
import { config } from '@/lib/config';
import { confirm, notify } from '@/lib/confirm';
import { formatDate } from '@/lib/dates';
import { friendlyMessage } from '@/lib/errors';
import { openLegal } from '@/lib/legal';
import { manageSubscriptionsUrl, purchasesAvailable, restore } from '@/lib/purchases';

import { font, radius, useTheme } from '../theme';
import { Button, Row, Section, Text } from '../ui';

const PROVIDER: Record<string, string> = { google: 'Google', azure: 'Microsoft', apple: 'Apple' };

export function AccountPage() {
  const t = useTheme();
  const profile = useProfile();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void loadProfile().catch(() => {});
  }, []);

  if (!profile) return <ActivityIndicator style={{ marginTop: 40 }} />;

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

  const signOut = async () => {
    if (await confirm(tx('Çıkış yapılsın mı?'), tx('Notlarınız bu cihazda kalır.'), tx('Çıkış yap'), false)) {
      await act('logout', () => logout(false));
    }
  };

  const signOutAndWipe = async () => {
    if (await confirm(tx('Bu cihazdaki veriler silinsin mi?'), tx('Notlarınız, ayarlarınız ve hatırlatmalarınız bu cihazdan kalıcı olarak silinir.'), tx('Sil ve çık'))) {
      await act('wipe', () => logout(true));
    }
  };

  const removeAccount = async () => {
    const ok = await confirm(
      tx('Hesap kalıcı olarak silinsin mi?'),
      tx('Hesabınız ve bu cihazdaki tüm notlarınız silinir. Bu işlem geri alınamaz. Aktif aboneliğiniz varsa ayrıca mağazadan iptal etmeniz gerekir.'),
      tx('Hesabı sil'),
    );
    if (ok) await act('delete', deleteAccount);
  };

  return (
    <>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={[styles.avatar, { backgroundColor: t.accentSoft }]}>
          <Text variant="title" color={t.accent}>
            {initials}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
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

      <Button title={tx('Çıkış yap')} kind="tinted" onPress={() => void signOut()} loading={busy === 'logout'} style={{ alignSelf: 'flex-start' }} />

      {/* Magaza kurali geregi burada; one cikarilmaz. */}
      <View style={styles.quiet}>
        <Pressable onPress={() => void signOutAndWipe()} accessibilityRole="button" style={styles.quietLink}>
          <Text variant="footnote" color={t.tertiary}>
            {tx('Çıkış yap ve bu cihazdaki verileri sil')}
          </Text>
        </Pressable>
        <Pressable onPress={() => void removeAccount()} accessibilityRole="button" style={styles.quietLink}>
          {busy === 'delete' ? (
            <ActivityIndicator size="small" />
          ) : (
            <Text variant="footnote" color={t.tertiary}>
              {tx('Hesabımı kalıcı olarak sil')}
            </Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: radius.md, marginBottom: 28, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 64, height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '600', paddingVertical: 2, outlineStyle: 'none' } as object,
  quiet: { marginTop: 40, gap: 2, alignItems: 'flex-start' },
  quietLink: { minHeight: 44, justifyContent: 'center' },
});
