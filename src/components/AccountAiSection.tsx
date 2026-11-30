/**
 * Hesapli surumde "Yapay zeka" ayari:
 * - Ucretsiz plan: sunucunun izin verdigi ucretsiz modellerden secim + veri uyarisi.
 * - Pro: Hatt Pro (Claude Opus 5.5) ya da kendi yapay zekaniz (anahtar cihazda kalir).
 * Hangi modelin kullanilacagina her zaman sunucu karar verir; buradaki secim istektir.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { accountModels } from '@/ai';
import type { RemoteModels } from '@/ai/remote';
import { useProfile } from '@/lib/account';
import { updateSettings, useSettings } from '@/lib/settings';

import { Icon } from './Icon';
import { useTheme } from './theme';
import { Row, Section, Segmented, Text } from './ui';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';

export function AccountAiSection() {
  const t = useTheme();
  const s = useSettings();
  const profile = useProfile();
  const pro = profile?.ent.plan === 'pro';
  const [models, setModels] = useState<RemoteModels | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    void accountModels()
      .then((m) => {
        setModels(m);
        setError(null);
      })
      .catch((e: unknown) => setError(friendlyMessage(e)));
  }, [profile]);

  if (pro) {
    return (
      <Section
        title={tx('Yapay zeka')}
        footer={
          s.useOwnAi
            ? tx('Notlarınız aşağıda seçtiğiniz yapay zekaya sizin anahtarınızla gider. Anahtar yalnızca bu cihazda saklanır.')
            : tx('Hatt Pro: notlarınızı Claude Opus 5.5 okur; notlarınız yapay zeka eğitiminde kullanılmaz.')
        }>
        <View style={{ padding: 12 }}>
          <Segmented
            value={s.useOwnAi ? 'own' : 'hatt'}
            onChange={(v) => void updateSettings({ useOwnAi: v === 'own' })}
            options={[
              { value: 'hatt', label: tx('Hatt Pro (Claude Opus 5.5)') },
              { value: 'own', label: tx('Kendi yapay zekam') },
            ]}
          />
        </View>
      </Section>
    );
  }

  const list = models?.models ?? [];
  return (
    <Section title={tx('Yapay zeka (ücretsiz)')} footer={tx('Daha iyi okuma, reklamsız kullanım ve kendi yapay zekanızı bağlamak için Hatt Pro.')}>
      {models?.freeTier !== false && (
        <View style={{ margin: 12, padding: 12, borderRadius: 10, backgroundColor: t.warningSoft }}>
          <Text variant="footnote" style={{ fontWeight: '600' }}>
            {tx('Ücretsiz model hakkında')}
          </Text>
          <Text variant="footnote" color={t.secondary} style={{ marginTop: 4 }}>
            {tx('Ücretsiz sürümde notlarınızı Google Gemini okur. Google, ücretsiz kullanımda gönderilen not görüntülerini ve metinleri kendi ürünlerini geliştirmek için kullanabilir; bunlar Google çalışanlarınca incelenebilir. Gizli toplantılar için Hatt Pro önerilir.')}
          </Text>
        </View>
      )}
      {error ? (
        <Text variant="footnote" color={t.danger} style={{ padding: 12 }}>
          {error}
        </Text>
      ) : !models ? (
        <Text variant="footnote" color={t.secondary} style={{ padding: 12 }}>
          {tx('Modeller yükleniyor…')}
        </Text>
      ) : (
        <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
          {[{ id: '', label: tx('Otomatik (en uygun ücretsiz model)'), free: true }, ...list].slice(0, 7).map((m) => {
            const active = m.id === s.freeModel;
            return (
              <Pressable
                key={m.id || 'auto'}
                onPress={() => void updateSettings({ freeModel: m.id })}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 4 }}>
                <Icon name={active ? 'checkCircle' : 'circle'} size={20} color={active ? t.accent : t.tertiary} />
                <Text variant="body" style={{ flex: 1 }}>
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <Row title={tx('Hatt Pro\'ya geç')} icon="sparkle" chevron onPress={() => router.push('/paywall')} last />
    </Section>
  );
}
