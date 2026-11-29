/** Profil: hesap bilgisi, uyelik durumu, ayarlar, cikis ve hesap silme. */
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
        <Header title="Profil" onBack={() => router.back()} maxWidth={760} />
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
  const planTitle = ent.plan === 'pro' ? 'Hatt Pro' : ent.plan === 'trial' ? 'Ücretsiz deneme' : 'Deneme süresi bitti';
  const planSub =
    ent.plan === 'pro'
      ? ent.proExpiresAt && !ent.proExpiresAt.startsWith('9999')
        ? `${formatDate(new Date(ent.proExpiresAt))} tarihinde yenilenir`
        : 'Aktif'
      : ent.plan === 'trial'
        ? `${ent.daysLeft} gün kaldı (${formatDate(new Date(ent.trialEndsAt!))})`
        : 'Okuma ve araştırma için Hatt Pro gerekiyor';

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notify('İşlem tamamlanamadı', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title="Profil" onBack={() => router.back()} maxWidth={760} />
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
              placeholder="Adınız"
              placeholderTextColor={t.tertiary}
              maxLength={100}
              style={[styles.name, { color: t.label, fontFamily: font }]}
              accessibilityLabel="Adınız"
            />
            <Text variant="subhead" color={t.secondary}>
              {profile.email ?? ''}
            </Text>
            {PROVIDER[profile.provider] ? (
              <Text variant="footnote" color={t.tertiary} style={{ marginTop: 2 }}>
                {PROVIDER[profile.provider]} ile giriş yapıldı
              </Text>
            ) : null}
          </View>
        </View>

        <Section title="Üyelik">
          <Row title={planTitle} subtitle={planSub} />
          {ent.plan !== 'pro' && <Row title="Hatt Pro'ya geç" icon="sparkle" onPress={() => router.push('/paywall')} chevron />}
          {ent.plan === 'pro' && <Row title="Aboneliği yönet" onPress={() => void Linking.openURL(manageSubscriptionsUrl())} chevron />}
          {purchasesAvailable() && (
            <Row
              title="Satın alımları geri yükle"
              onPress={() =>
                void act('restore', async () => {
                  await restore();
                  await refreshSubscription();
                  notify('Tamam', 'Satın alımlarınız kontrol edildi.');
                })
              }
              right={busy === 'restore' ? <ActivityIndicator /> : undefined}
              last
            />
          )}
        </Section>

        <Section>
          <Row title="Ayarlar" icon="settings" onPress={() => router.push('/settings')} chevron />
          {config.privacyUrl ? <Row title="Gizlilik politikası" onPress={() => void WebBrowser.openBrowserAsync(config.privacyUrl)} chevron /> : null}
          {config.termsUrl ? <Row title="Kullanım koşulları" onPress={() => void WebBrowser.openBrowserAsync(config.termsUrl)} chevron /> : null}
          {config.supportEmail ? <Row title="Destek" value={config.supportEmail} onPress={() => void Linking.openURL(`mailto:${config.supportEmail}`)} last /> : null}
        </Section>

        <Section footer="Notlarınız yalnızca bu cihazda saklanır. Hesabı silmek, aktif bir aboneliği iptal etmez; aboneliği App Store ya da Google Play hesap ayarlarınızdan iptal edin.">
          <Row
            title="Çıkış yap"
            onPress={async () => {
              if (await confirm('Çıkış yapılsın mı?', 'Notlarınız bu cihazda kalır.', 'Çıkış yap', false)) await act('logout', () => logout(false));
            }}
          />
          <Row
            title="Çıkış yap ve bu cihazdaki verileri sil"
            destructive
            onPress={async () => {
              if (await confirm('Bu cihazdaki veriler silinsin mi?', 'Notlarınız, ayarlarınız ve hatırlatmalarınız bu cihazdan kalıcı olarak silinir.', 'Sil ve çık')) {
                await act('wipe', () => logout(true));
              }
            }}
          />
          <Row
            title="Hesabı sil"
            destructive
            right={busy === 'delete' ? <ActivityIndicator /> : undefined}
            onPress={async () => {
              const ok = await confirm(
                'Hesap kalıcı olarak silinsin mi?',
                'Hesabınız ve bu cihazdaki tüm notlarınız silinir. Bu işlem geri alınamaz. Aktif aboneliğiniz varsa ayrıca mağazadan iptal etmeniz gerekir.',
                'Hesabı sil',
              );
              if (ok) await act('delete', deleteAccount);
            }}
            last
          />
        </Section>
        <Button title="Bitti" kind="plain" onPress={() => router.back()} />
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
