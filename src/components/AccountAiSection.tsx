/**
 * Hesapli surumde "Yapay zeka" ayari. Iki yol vardir:
 *
 * - Hatt'in yapay zekasi (varsayilan): anahtar gerekmez; hangi modelin
 *   kullanildigi gosterilmez, sunucu secer (anahtar sunucudadir).
 * - Kendi anahtarim: kullanici kendi Gemini, Claude ya da ChatGPT anahtarini
 *   girer. Bu yola gecmeden once "emin misiniz" diye sorulur.
 */
import { Pressable, View } from 'react-native';

import { tx } from '@/i18n';
import { setAiPreference, useProfile } from '@/lib/account';
import { confirm } from '@/lib/confirm';
import { useSettings } from '@/lib/settings';

import { Icon } from './Icon';
import { useTheme } from './theme';
import { Section, Text } from './ui';

export function AccountAiSection() {
  const t = useTheme();
  const s = useSettings();
  const profile = useProfile();
  const pro = profile?.ent.plan === 'pro';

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

  // Hangi modelin kullanildigi gosterilmez; Hatt'in yapay zekasi tek bir secenektir.
  const options = [
    {
      own: false,
      title: pro ? tx('Hatt Pro yapay zekası') : tx('Hatt\'ın yapay zekası'),
      subtitle: pro ? tx('Daha iyi okuma · anahtar gerekmez') : tx('Ücretsiz · anahtar gerekmez'),
    },
    { own: true, title: tx('Kendi anahtarım'), subtitle: tx('Gemini, Claude ya da ChatGPT anahtarınızla') },
  ];

  return (
    <Section
      title={tx('Notu okuyan yapay zeka')}
      footer={
        s.useOwnAi
          ? tx('Anahtarınızı aşağıya girin. Hesabınıza şifreli olarak kaydedilir; yalnızca siz görebilirsiniz.')
          : pro
            ? tx('Hatt Pro\'da notlarınız yapay zeka eğitiminde kullanılmaz.')
            : tx('Ücretsiz sürümde notlarınız yapay zeka hizmetini geliştirmek için kullanılabilir.')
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
  );
}
