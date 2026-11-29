/**
 * Giris ekrani: Apple, Google ve Microsoft (Outlook) ile tek dokunusla giris.
 * Sifre yok; kimlik dogrulamayi saglayicilar yapar.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { appleNativeAvailable, AuthCancelled, type OAuthProvider, signInWithAppleNative, signInWithProvider } from '@/lib/auth';
import { config } from '@/lib/config';

import { AppleLogo, GoogleLogo, MicrosoftLogo } from './BrandIcons';
import { useTheme } from './theme';
import { Text } from './ui';

type Busy = OAuthProvider | 'apple-native' | null;

function ProviderButton({
  id,
  label,
  icon,
  dark,
  busy,
  onPress,
}: {
  id: OAuthProvider;
  label: string;
  icon: React.ReactNode;
  dark?: boolean;
  busy: Busy;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!!busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        dark ? { backgroundColor: '#000000' } : { backgroundColor: t.surface, borderColor: t.separator, borderWidth: 1 },
        { opacity: busy && busy !== id ? 0.5 : pressed ? 0.8 : 1 },
      ]}>
      {busy === id ? <ActivityIndicator color={dark ? '#FFFFFF' : t.label} /> : icon}
      <Text variant="headline" color={dark ? '#FFFFFF' : t.label}>
        {label}
      </Text>
    </Pressable>
  );
}

export function LoginScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [nativeApple, setNativeApple] = useState(false);

  useEffect(() => {
    void appleNativeAvailable().then(setNativeApple);
  }, []);

  const run = async (which: Busy, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(which);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof AuthCancelled)) setError(e instanceof Error ? e.message : 'Giriş yapılamadı.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.wrap, { backgroundColor: t.background, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles.column}>
        <Image source={require('../../assets/images/icon.png')} style={styles.icon} accessibilityIgnoresInvertColors />
        <Text variant="largeTitle" style={{ textAlign: 'center', marginTop: 18 }}>
          Kalem
        </Text>
        <Text variant="callout" color={t.secondary} style={{ textAlign: 'center', marginTop: 8, marginBottom: 36 }}>
          El yazınızı okur, sorularınızı araştırır, işlerinizi hatırlatır.
        </Text>

        {nativeApple ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={12}
            style={styles.appleNative}
            onPress={() => run('apple-native', signInWithAppleNative)}
          />
        ) : (
          <ProviderButton id="apple" label="Apple ile devam et" icon={<AppleLogo />} dark busy={busy} onPress={() => run('apple', () => signInWithProvider('apple'))} />
        )}
        <ProviderButton id="google" label="Google ile devam et" icon={<GoogleLogo />} busy={busy} onPress={() => run('google', () => signInWithProvider('google'))} />
        <ProviderButton id="azure" label="Microsoft ile devam et" icon={<MicrosoftLogo />} busy={busy} onPress={() => run('azure', () => signInWithProvider('azure'))} />

        {busy === 'apple-native' && <ActivityIndicator style={{ marginTop: 12 }} />}
        {error && (
          <Text variant="footnote" color={t.danger} style={{ textAlign: 'center', marginTop: 14 }}>
            {error}
          </Text>
        )}

        <Text variant="footnote" color={t.secondary} style={{ textAlign: 'center', marginTop: 28 }}>
          İlk ay ücretsiz. Sonrasında Kalem Pro aboneliğiyle devam edebilirsiniz.
        </Text>
      </View>

      <Text variant="caption" color={t.tertiary} style={styles.legal}>
        Devam ederek{' '}
        <Text variant="caption" color={t.accent} onPress={config.termsUrl ? () => WebBrowser.openBrowserAsync(config.termsUrl) : undefined}>
          Kullanım Koşulları
        </Text>{' '}
        ve{' '}
        <Text variant="caption" color={t.accent} onPress={config.privacyUrl ? () => WebBrowser.openBrowserAsync(config.privacyUrl) : undefined}>
          Gizlilik Politikası
        </Text>
        {`'nı kabul etmiş olursunuz.${Platform.OS === 'web' ? '' : ' Notlarınız cihazınızda kalır.'}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  column: { width: '100%', maxWidth: 380, alignItems: 'stretch', marginTop: 40 },
  icon: { width: 88, height: 88, borderRadius: 20, alignSelf: 'center' },
  btn: { height: 52, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 12 },
  appleNative: { height: 52, width: '100%', marginBottom: 12 },
  legal: { textAlign: 'center', maxWidth: 420 },
});
