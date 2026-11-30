/** Hesap ve uyelik (Ayarlar > Profil'den acilir): hesap bilgisi, plan, cikis ve hesap silme. */
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/Header';
import { font, useTheme } from '@/components/theme';
import { Button, Row, Section, Text } from '@/components/ui';
import { deleteAccount, loadProfile, logout, refreshSubscription, updateName, useProfile } from '@/lib/account';
import { config } from '@/lib/config';
import { confirm, notify } from '@/lib/confirm';
import { formatDate } from '@/lib/dates';
import { manageSubscriptionsUrl, purchasesAvailable, restore } from '@/lib/purchases';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';

const PROVIDER: Record<string, string> = { google: 'Google', azure: 'Microsoft', apple: 'Apple' };

export default function ProfileScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void loadProfile().catch(() => {});
  }, []);

  if (!profile) {
    return (
      <View style={{ flex: 1, backgroundColor: t.background }}>
        <Header title={tx('Hesap')} onBack={() => router.back()} maxWidth={760} />
        <ActivityIndicator style={{ marginTop: 40 }} />
      </View>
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
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title={tx('Hesap')} onBack={() => router.back()} maxWidth={760} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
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
          {ent.plan !== 'pro' && <Row title={tx('Hatt Pro\'ya geç')} icon="sparkle" onPress={() => router.push('/paywall')} chevron />}
          {ent.plan === 'pro' && <Row title={tx('Aboneliği yönet')} onPress={() => void Linking.openURL(manageSubscriptionsUrl())} chevron />}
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
          {config.privacyUrl ? <Row title={tx('Gizlilik politikası')} onPress={() => void WebBrowser.openBrowserAsync(config.privacyUrl)} chevron /> : null}
          {config.termsUrl ? <Row title={tx('Kullanım koşulları')} onPress={() => void WebBrowser.openBrowserAsync(config.termsUrl)} chevron /> : null}
          {config.supportEmail ? <Row title={tx('Destek')} value={config.supportEmail} onPress={() => void Linking.openURL(`mailto:${config.supportEmail}`)} last /> : null}
        </Section>

        <Section footer={tx('Notlarınız yalnızca bu cihazda saklanır. Hesabı silmek, aktif bir aboneliği iptal etmez; aboneliği App Store ya da Google Play hesap ayarlarınızdan iptal edin.')}>
          <Row
            title={tx('Çıkış yap')}
            onPress={async () => {
              if (await confirm(tx('Çıkış yapılsın mı?'), tx('Notlarınız bu cihazda kalır.'), tx('Çıkış yap'), false)) await act('logout', () => logout(false));
            }}
          />
          <Row
            title={tx('Çıkış yap ve bu cihazdaki verileri sil')}
            destructive
            onPress={async () => {
              if (await confirm(tx('Bu cihazdaki veriler silinsin mi?'), tx('Notlarınız, ayarlarınız ve hatırlatmalarınız bu cihazdan kalıcı olarak silinir.'), tx('Sil ve çık'))) {
                await act('wipe', () => logout(true));
              }
            }}
          />
          <Row
            title={tx('Hesabı sil')}
            destructive
            right={busy === 'delete' ? <ActivityIndicator /> : undefined}
            onPress={async () => {
              const ok = await confirm(
                tx('Hesap kalıcı olarak silinsin mi?'),
                tx('Hesabınız ve bu cihazdaki tüm notlarınız silinir. Bu işlem geri alınamaz. Aktif aboneliğiniz varsa ayrıca mağazadan iptal etmeniz gerekir.'),
                tx('Hesabı sil'),
              );
              if (ok) await act('delete', deleteAccount);
            }}
            last
          />
        </Section>
        <Button title={tx('Bitti')} kind="plain" onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: 10, marginBottom: 28, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 64, height: 64, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '600', paddingVertical: 2, outlineStyle: 'none' } as object,
});
