/** Hatt Pro abonelik ekrani (App Store / Google Play odemesi). */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Wordmark } from '@/components/LoginScreen';
import { useTheme } from '@/components/theme';
import { Button, IconButton, Input, Text } from '@/components/ui';
import { loadProfile, refreshSubscription, useProfile } from '@/lib/account';
import { config } from '@/lib/config';
import { notify } from '@/lib/confirm';
import { openLegal } from '@/lib/legal';
import { buy, getPlanOptions, type PlanOption, purchasesAvailable, restore } from '@/lib/purchases';
import { submitReferral } from '@/lib/referral';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';
import { goBack } from '@/lib/nav';
import { membersOnly } from '@/components/MembersOnly';

/** Pro'nun faydalari (dil degisince yeniden olusturulur). */
const benefits = () => [
  tx('Daha güçlü yapay zeka: daha iyi okuma ve daha derin yanıtlar'),
  tx('Notlarınız yapay zeka eğitiminde kullanılmaz'),
  tx('İsterseniz kendi yapay zekanızı bağlayın (Claude, ChatGPT, Gemini)'),
];

function PaywallScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const [options, setOptions] = useState<PlanOption[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refCode, setRefCode] = useState('');
  const [refBusy, setRefBusy] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);

  const saveReferral = async () => {
    setRefBusy(true);
    setRefError(null);
    try {
      const r = await submitReferral(refCode);
      if (r === 'ok') {
        await loadProfile();
        notify(tx('Teşekkürler'), tx('Referans kodunuz kaydedildi. Hatt Pro açıldığında haberiniz olacak.'));
      } else if (r === 'already') {
        await loadProfile();
        notify(tx('Zaten kayıtlı'), tx('Hesabınızda zaten bir referans kodu var.'));
      } else if (r === 'invalid') {
        setRefError(tx('Bu kod geçerli değil. Lütfen kontrol edin.'));
      } else {
        setRefError(tx('Kod şu an kaydedilemedi. İnternet bağlantınızı kontrol edin.'));
      }
    } finally {
      setRefBusy(false);
    }
  };

  useEffect(() => {
    getPlanOptions()
      .then((o) => {
        setOptions(o);
        setSelected(o.find((x) => x.period === tx('ay'))?.id ?? o[0]?.id ?? null);
      })
      .catch(() => {
        setOptions([]);
        setLoadError(tx('Planlar şu an yüklenemedi. İnternet bağlantınızı kontrol edin.'));
      });
  }, []);

  const ent = profile?.ent;
  const subtitle = !ent
    ? ''
    : ent.plan === 'pro'
      ? tx('Hatt Pro üyesisiniz.')
      : tx('Ücretsiz sürümdesiniz. Pro ile daha güçlü yapay zeka ve tam gizlilik.');

  const subscribe = async () => {
    const opt = options?.find((o) => o.id === selected);
    if (!opt) return;
    setBusy('buy');
    try {
      if (await buy(opt)) {
        await refreshSubscription();
        notify(tx('Teşekkürler'), tx('Hatt Pro aboneliğiniz başladı.'));
        goBack();
      }
    } catch (e) {
      notify(tx('Satın alma'), friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    setBusy('restore');
    try {
      await restore();
      await refreshSubscription();
      notify(tx('Tamam'), tx('Satın alımlarınız kontrol edildi.'));
    } catch (e) {
      notify(tx('Geri yükleme'), friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const store = Platform.OS === 'ios' ? tx('App Store') : tx('Google Play');

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <View style={[styles.close, { top: insets.top + 8 }]}>
        <IconButton name="x" label={tx('Kapat')} onPress={() => goBack()} color={t.secondary} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 30 }]}>
        <View style={styles.badge}>
          <Wordmark size={40} />
          <Text variant="overline" color={t.accent} style={{ marginLeft: 8, marginBottom: 10 }}>
            {tx('PRO')}
          </Text>
        </View>
        {subtitle ? (
          <Text variant="callout" color={t.secondary} style={{ textAlign: 'center', marginTop: 6 }}>
            {subtitle}
          </Text>
        ) : null}

        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, marginTop: 24 }]}>
          {benefits().map((b) => (
            <View key={b} style={styles.benefit}>
              <Icon name="check" size={20} color={t.accent} />
              <Text variant="body" style={{ flex: 1 }}>
                {b}
              </Text>
            </View>
          ))}
        </View>

        {!purchasesAvailable() ? (
          <View style={{ marginTop: 20, gap: 14 }}>
            <Text variant="footnote" color={t.secondary} style={{ textAlign: 'center' }}>
              {tx('Hatt Pro çok yakında geliyor. Şimdilik ücretsiz sürümün bütün özelliklerini kullanabilirsiniz; hazır olduğunda buradan Pro\'ya geçebileceksiniz.')}
            </Text>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              {profile?.referralCode ? (
                <>
                  <Text variant="subhead" style={{ fontWeight: '600' }}>
                    {tx('Referans kodunuz')}
                  </Text>
                  <Text variant="headline" color={t.accent}>
                    {profile.referralCode}
                  </Text>
                  <Text variant="caption" color={t.tertiary}>
                    {tx('Kaydedildi. Hatt Pro açıldığında haberiniz olacak.')}
                  </Text>
                </>
              ) : (
                <>
                  <Text variant="subhead" style={{ fontWeight: '600' }}>
                    {tx('Referans kodunuz var mı?')}
                  </Text>
                  <Text variant="caption" color={t.tertiary}>
                    {tx('Bir içerik üreticiden veya arkadaşınızdan kod aldıysanız girin.')}
                  </Text>
                  <Input
                    label={tx('Referans kodu')}
                    value={refCode}
                    onChangeText={(v) => {
                      setRefCode(v.replace(/\s+/g, '').toUpperCase());
                      if (refError) setRefError(null);
                    }}
                    autoCapitalize="characters"
                    maxLength={24}
                    placeholder={tx('Örnek: AHMET10')}
                    error={refError}
                  />
                  <Button title={tx('Kodu kaydet')} onPress={saveReferral} loading={refBusy} disabled={refBusy || refCode.length < 3} />
                </>
              )}
            </View>
          </View>
        ) : options === null ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : (
          <View style={{ gap: 10, marginTop: 20 }}>
            {options.map((o) => {
              const active = o.id === selected;
              return (
                <Pressable
                  key={o.id}
                  onPress={() => setSelected(o.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                aria-checked={active}
                  style={[styles.option, { backgroundColor: t.surface, borderColor: active ? t.ink : t.border, borderWidth: active ? 1.5 : 1 }]}>
                  <Icon name={active ? 'checkCircle' : 'circle'} size={22} color={active ? t.ink : t.tertiary} />
                  <Text variant="headline" style={{ flex: 1 }}>
                    {o.title}
                  </Text>
                  <Text variant="headline">
                    {o.price}
                    {o.period ? <Text variant="subhead" color={t.secondary}>{` / ${o.period}`}</Text> : null}
                  </Text>
                </Pressable>
              );
            })}
            {loadError && (
              <Text variant="footnote" color={t.danger} style={{ textAlign: 'center' }}>
                {loadError}
              </Text>
            )}
            <Button title={tx('Abone ol')} onPress={subscribe} loading={busy === 'buy'} disabled={!selected || !!busy} style={{ marginTop: 8 }} />
            <Button title={tx('Satın alımları geri yükle')} kind="plain" onPress={doRestore} loading={busy === 'restore'} disabled={!!busy} />
          </View>
        )}

        <Text variant="caption" color={t.tertiary} style={{ textAlign: 'center', marginTop: 18 }}>
          {tx('Ödeme {0} hesabınızdan alınır. Abonelik, dönem bitmeden en az 24 saat önce iptal edilmezse aynı ücretle otomatik yenilenir. İstediğiniz zaman {1} hesap ayarlarından iptal edebilirsiniz.', store, store)}
        </Text>
        <View style={styles.links}>
          {config.termsUrl ? (
            <Text variant="caption" color={t.accent} onPress={() => openLegal('terms')}>
              {tx('Kullanım Koşulları')}
            </Text>
          ) : null}
          {config.privacyUrl ? (
            <Text variant="caption" color={t.accent} onPress={() => openLegal('privacy')}>
              {tx('Gizlilik Politikası')}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  close: { position: 'absolute', right: 12, zIndex: 2 },
  content: { padding: 24, maxWidth: 520, width: '100%', alignSelf: 'center' },
  badge: { flexDirection: 'row', alignItems: 'flex-end', alignSelf: 'center' },
  card: { borderRadius: 10, padding: 16, gap: 12, borderWidth: StyleSheet.hairlineWidth },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 10 },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 10 },
});

// Misafir bu ekrani acamaz (bkz. MembersOnly).
export default membersOnly(PaywallScreen);
