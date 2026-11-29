/** Hatt Pro abonelik ekrani (App Store / Google Play odemesi). */
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Wordmark } from '@/components/LoginScreen';
import { useTheme } from '@/components/theme';
import { Button, IconButton, Text } from '@/components/ui';
import { refreshSubscription, useProfile } from '@/lib/account';
import { config } from '@/lib/config';
import { notify } from '@/lib/confirm';
import { buy, getPlanOptions, type PlanOption, purchasesAvailable, restore } from '@/lib/purchases';

const BENEFITS = [
  'El yazınızı okur, temiz metne çevirir',
  'Soru işaretli satırları yapay zekanıza gönderir',
  'Görevleri takvime ekler ve zamanında hatırlatır',
];

export default function PaywallScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const [options, setOptions] = useState<PlanOption[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    getPlanOptions()
      .then((o) => {
        setOptions(o);
        setSelected(o.find((x) => x.period === 'ay')?.id ?? o[0]?.id ?? null);
      })
      .catch(() => {
        setOptions([]);
        setLoadError('Planlar şu an yüklenemedi. İnternet bağlantınızı kontrol edin.');
      });
  }, []);

  const ent = profile?.ent;
  const subtitle = !ent
    ? ''
    : ent.plan === 'trial'
      ? `Ücretsiz denemenizin bitmesine ${ent.daysLeft} gün var.`
      : ent.plan === 'expired'
        ? 'Bir aylık ücretsiz deneme süreniz bitti.'
        : 'Hatt Pro üyesisiniz.';

  const subscribe = async () => {
    const opt = options?.find((o) => o.id === selected);
    if (!opt) return;
    setBusy('buy');
    try {
      if (await buy(opt)) {
        await refreshSubscription();
        notify('Teşekkürler', 'Hatt Pro aboneliğiniz başladı.');
        router.back();
      }
    } catch (e) {
      notify('Satın alma', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    setBusy('restore');
    try {
      await restore();
      await refreshSubscription();
      notify('Tamam', 'Satın alımlarınız kontrol edildi.');
    } catch (e) {
      notify('Geri yükleme', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const store = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <View style={[styles.close, { top: insets.top + 8 }]}>
        <IconButton name="x" label="Kapat" onPress={() => router.back()} color={t.secondary} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 30 }]}>
        <View style={styles.badge}>
          <Wordmark size={40} />
          <Text variant="overline" color={t.accent} style={{ marginLeft: 8, marginBottom: 10 }}>
            PRO
          </Text>
        </View>
        {subtitle ? (
          <Text variant="callout" color={t.secondary} style={{ textAlign: 'center', marginTop: 6 }}>
            {subtitle}
          </Text>
        ) : null}

        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, marginTop: 24 }]}>
          {BENEFITS.map((b) => (
            <View key={b} style={styles.benefit}>
              <Icon name="check" size={20} color={t.accent} />
              <Text variant="body" style={{ flex: 1 }}>
                {b}
              </Text>
            </View>
          ))}
        </View>

        {!purchasesAvailable() ? (
          <Text variant="footnote" color={t.secondary} style={{ textAlign: 'center', marginTop: 20 }}>
            Ödeme sistemi bu derlemede henüz yapılandırılmadı.
          </Text>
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
                  accessibilityState={{ selected: active }}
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
            <Button title="Abone ol" onPress={subscribe} loading={busy === 'buy'} disabled={!selected || !!busy} style={{ marginTop: 8 }} />
            <Button title="Satın alımları geri yükle" kind="plain" onPress={doRestore} loading={busy === 'restore'} disabled={!!busy} />
          </View>
        )}

        <Text variant="caption" color={t.tertiary} style={{ textAlign: 'center', marginTop: 18 }}>
          {`Ödeme ${store} hesabınızdan alınır. Abonelik, dönem bitmeden en az 24 saat önce iptal edilmezse aynı ücretle otomatik yenilenir. İstediğiniz zaman ${store} hesap ayarlarından iptal edebilirsiniz.`}
        </Text>
        <View style={styles.links}>
          {config.termsUrl ? (
            <Text variant="caption" color={t.accent} onPress={() => void WebBrowser.openBrowserAsync(config.termsUrl)}>
              Kullanım Koşulları
            </Text>
          ) : null}
          {config.privacyUrl ? (
            <Text variant="caption" color={t.accent} onPress={() => void WebBrowser.openBrowserAsync(config.privacyUrl)}>
              Gizlilik Politikası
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
