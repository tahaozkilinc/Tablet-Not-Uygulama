/**
 * Hesapli surumde "Yapay zeka" ayari. Iki yol vardir:
 *
 * - Hatt'in yapay zekasi (varsayilan): anahtar gerekmez. Ucretsiz planda notu
 *   Google Gemini okur (Hatt'in anahtari sunucudadir, kullanici gormez);
 *   Pro'da Claude Opus 5.5.
 * - Kendi anahtarim: kullanici kendi Gemini, Claude ya da ChatGPT anahtarini
 *   girer. Bu yola gecmeden once "emin misiniz" diye sorulur.
 *
 * Hangi modelin kullanilacagina sunucu karar verir; buradaki secim istektir.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { accountModels } from '@/ai';
import type { RemoteModels } from '@/ai/remote';
import { tx } from '@/i18n';
import { setAiPreference, useProfile } from '@/lib/account';
import { confirm } from '@/lib/confirm';
import { friendlyMessage } from '@/lib/errors';
import { updateSettings, useSettings } from '@/lib/settings';

import { Icon } from './Icon';
import { useTheme } from './theme';
import { Row, Section, Text } from './ui';

export function AccountAiSection() {
  const t = useTheme();
  const s = useSettings();
  const profile = useProfile();
  const pro = profile?.ent.plan === 'pro';
  const [models, setModels] = useState<RemoteModels | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile || s.useOwnAi) return;
    void accountModels()
      .then((m) => {
        setModels(m);
        setError(null);
      })
      .catch((e: unknown) => setError(friendlyMessage(e)));
  }, [profile, s.useOwnAi]);

  const chooseOwn = async () => {
    if (s.useOwnAi) return;
    const ok = await confirm(
      tx('Kendi anahtarınızı kullanmak istediğinize emin misiniz?'),
      tx('Notlarınız Hatt yerine sizin anahtarınızla, seçtiğiniz yapay zekaya gider. Kullanım ücreti ve sınırları sizin hesabınıza yansır. İstediğiniz zaman Hatt\'ın yapay zekasına geri dönebilirsiniz.'),
      tx('Evet, kendi anahtarım'),
      false,
    );
    if (ok) await setAiPreference({ useOwnAi: true });
  };

  const options = [
    {
      own: false,
      title: pro ? tx('Hatt Pro yapay zekası') : tx('Hatt\'ın yapay zekası'),
      subtitle: pro ? tx('Claude Opus 5.5 · anahtar gerekmez') : tx('Google Gemini · ücretsiz, anahtar gerekmez'),
    },
    { own: true, title: tx('Kendi anahtarım'), subtitle: tx('Gemini, Claude ya da ChatGPT anahtarınızla') },
  ];

  const list = models?.models ?? [];
  const showFreeModels = !s.useOwnAi && !pro;

  return (
    <>
      <Section
        title={tx('Notu okuyan yapay zeka')}
        footer={
          s.useOwnAi
            ? tx('Anahtarınızı aşağıya girin. Hesabınıza şifreli olarak kaydedilir; yalnızca siz görebilirsiniz.')
            : pro
              ? tx('Hatt Pro: notlarınızı Claude Opus 5.5 okur; notlarınız yapay zeka eğitiminde kullanılmaz.')
              : tx('Hiçbir şey girmenize gerek yok; Hatt hazır olarak çalışır.')
        }>
        {options.map((o, i) => {
          const active = o.own === s.useOwnAi;
          return (
            <Pressable
              key={String(o.own)}
              onPress={() => void (o.own ? chooseOwn() : setAiPreference({ useOwnAi: false }))}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
                aria-checked={active}
              accessibilityLabel={o.title}
              style={({ pressed }) => [
                { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
                pressed && { backgroundColor: t.fill },
                i < options.length - 1 && { borderBottomWidth: 0.5, borderBottomColor: t.separator },
              ]}>
              <Icon name={active ? 'checkCircle' : 'circle'} size={22} color={active ? t.accent : t.tertiary} />
              <View style={{ flex: 1 }}>
                <Text variant="body" style={{ fontWeight: active ? '600' : '400' }}>
                  {o.title}
                </Text>
                <Text variant="footnote" color={t.secondary}>
                  {o.subtitle}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </Section>

      {showFreeModels && (
        <Section title={tx('Ücretsiz model')} footer={tx('Daha iyi okuma ve reklamsız kullanım için Hatt Pro.')}>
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
                    accessibilityState={{ checked: active }}
                aria-checked={active}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 4 }}>
                    <Icon name={active ? 'checkCircle' : 'circle'} size={20} color={active ? t.accent : t.tertiary} />
                    <Text variant="body" style={{ flex: 1 }}>
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {profile?.guest ? null : <Row title={tx('Hatt Pro\'ya geç')} icon="sparkle" chevron onPress={() => router.push('/paywall')} last />}
        </Section>
      )}
    </>
  );
}
