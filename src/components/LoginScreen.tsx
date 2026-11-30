/**
 * Giris ekrani: Apple, Google, Microsoft (Outlook) ya da e-posta ve sifreyle
 * normal uyelik. Kayit, giris ve sifre sifirlama ayni sade ekranda.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  appleNativeAvailable,
  AuthCancelled,
  type EnabledProviders,
  enabledProviders,
  type OAuthProvider,
  sendPasswordReset,
  signInWithAppleNative,
  signInWithEmail,
  signInWithProvider,
  signUpWithEmail,
} from '@/lib/auth';
import { config } from '@/lib/config';
import { isValidEmail, passwordProblem } from '@/lib/password';

import { AppleLogo, GoogleLogo, MicrosoftLogo } from './BrandIcons';
import { BrandDot } from './Header';
import { fonts, radius, useTheme } from './theme';
import { Button, Input, Text } from './ui';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';

type Busy = OAuthProvider | 'apple-native' | 'email' | null;
type Mode = 'start' | 'login' | 'signup' | 'reset';

function ProviderButton({ id, label, icon, busy, onPress }: { id: OAuthProvider; label: string; icon: ReactNode; busy: Busy; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!!busy}
      onPress={onPress}
      style={({ pressed }) => [styles.btn, { borderColor: t.border, backgroundColor: t.surface, opacity: busy && busy !== id ? 0.5 : pressed ? 0.75 : 1 }]}>
      <View style={styles.btnIcon}>{busy === id ? <ActivityIndicator color={t.label} /> : icon}</View>
      <Text variant="headline" style={{ fontWeight: '500' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Wordmark({ size = 46 }: { size?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: size * 0.16 }}>
      <Text variant="largeTitle" style={{ fontSize: size, lineHeight: size * 1.1, fontFamily: fonts.displayBold, letterSpacing: -1 }}>
        {tx('Hatt')}
      </Text>
      <View style={{ marginBottom: size * 0.2 }}>
        <BrandDot size={size * 0.2} color={t.accent} />
      </View>
    </View>
  );
}

export function LoginScreen({ notice }: { notice?: string | null }) {
  const t = useTheme();
  const scheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [nativeApple, setNativeApple] = useState(false);
  const [providers, setProviders] = useState<EnabledProviders | null>(null);
  const [mode, setMode] = useState<Mode>('start');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    void appleNativeAvailable().then(setNativeApple);
    void enabledProviders().then(setProviders);
  }, []);
  const anyProvider = !!providers && (providers.google || providers.apple || providers.azure);

  const go = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
    setTouched(false);
  };

  const run = async (which: Busy, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(which);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof AuthCancelled)) setError(friendlyMessage(e, tx('Giriş yapılamadı. Tekrar deneyin.')));
    } finally {
      setBusy(null);
    }
  };

  const emailError = touched && !isValidEmail(email) ? tx('Geçerli bir e-posta adresi girin.') : null;
  const pwError = touched && mode === 'signup' ? passwordProblem(password, email) : touched && mode === 'login' && !password ? tx('Şifrenizi girin.') : null;

  const submit = () => {
    setTouched(true);
    if (!isValidEmail(email)) return;
    if (mode === 'reset') {
      void run('email', async () => {
        await sendPasswordReset(email);
        setInfo(tx('Bu e-postayla bir hesap varsa şifre sıfırlama bağlantısını gönderdik. Bağlantıya bu cihazdan dokunun.'));
      });
      return;
    }
    if (mode === 'login') {
      if (!password) return;
      void run('email', () => signInWithEmail(email, password));
      return;
    }
    if (passwordProblem(password, email)) return;
    void run('email', async () => {
      const r = await signUpWithEmail(name, email, password);
      if (r === 'confirm') {
        setInfo(tx('Doğrulama bağlantısını {0} adresine gönderdik. Bağlantıya bu cihazdan dokunduğunuzda hesabınız açılır.', email.trim()));
        setPassword('');
      }
    });
  };

  const title = mode === 'signup' ? tx('Hesap oluştur') : mode === 'reset' ? tx('Şifreyi sıfırla') : mode === 'login' ? tx('E-posta ile giriş') : null;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: t.background }}>
      <ScrollView contentContainerStyle={[styles.wrap, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <Wordmark />
          <Text variant="callout" color={t.secondary} style={{ marginTop: 10, marginBottom: 32 }}>
            {tx('El yazınızı okur, sorularınızı araştırır, işlerinizi hatırlatır.')}
          </Text>

          {mode === 'start' ? (
            <>
              {providers?.apple && (nativeApple ? (
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                  buttonStyle={
                    scheme === 'dark'
                      ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                      : AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE
                  }
                  cornerRadius={radius.md}
                  style={styles.appleNative}
                  onPress={() => run('apple-native', signInWithAppleNative)}
                />
              ) : (
                <ProviderButton id="apple" label={tx('Apple ile devam et')} icon={<AppleLogo color={t.label} />} busy={busy} onPress={() => run('apple', () => signInWithProvider('apple'))} />
              ))}
              {providers?.google && (
                <ProviderButton id="google" label={tx('Google ile devam et')} icon={<GoogleLogo />} busy={busy} onPress={() => run('google', () => signInWithProvider('google'))} />
              )}
              {providers?.azure && (
                <ProviderButton id="azure" label={tx('Microsoft ile devam et')} icon={<MicrosoftLogo />} busy={busy} onPress={() => run('azure', () => signInWithProvider('azure'))} />
              )}

              {anyProvider && <View style={styles.divider}>
                <View style={[styles.line, { backgroundColor: t.separator }]} />
                <Text variant="caption" color={t.tertiary}>
                  {tx('ya da')}
                </Text>
                <View style={[styles.line, { backgroundColor: t.separator }]} />
              </View>}
              <Button title={tx('E-posta ile giriş yap')} onPress={() => go('login')} />
              <Pressable onPress={() => go('signup')} style={{ alignSelf: 'center', marginTop: 16 }} accessibilityRole="button">
                <Text variant="subhead" color={t.secondary}>
                  {tx('Hesabınız yok mu?')} <Text variant="subhead" color={t.accent} style={{ fontWeight: '600' }}>{tx('Üye olun')}</Text>
                </Text>
              </Pressable>
            </>
          ) : (
            <View>
              <Text variant="title" style={{ marginBottom: 18 }}>
                {title}
              </Text>
              {mode === 'signup' && (
                <Input label={tx('Ad soyad')} value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" autoComplete="name" maxLength={100} />
              )}
              <Input
                label={tx('E-posta')}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                maxLength={254}
                error={emailError}
              />
              {mode !== 'reset' && (
                <View>
                  <Input
                    label={tx('Şifre')}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPw}
                    autoCapitalize="none"
                    textContentType={mode === 'signup' ? 'newPassword' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    maxLength={72}
                    onSubmitEditing={submit}
                    error={pwError}
                  />
                  <Pressable onPress={() => setShowPw((v) => !v)} style={styles.showPw} hitSlop={8} accessibilityRole="button">
                    <Text variant="caption" color={t.secondary}>
                      {showPw ? 'Gizle' : tx('Göster')}
                    </Text>
                  </Pressable>
                </View>
              )}
              {mode === 'signup' && !pwError && (
                <Text variant="caption" color={t.tertiary} style={{ marginTop: -4, marginBottom: 12 }}>
                  {tx('En az 8 karakter; harf ve rakam içermeli.')}
                </Text>
              )}
              <Button
                title={mode === 'signup' ? tx('Üye ol') : mode === 'reset' ? tx('Bağlantı gönder') : tx('Giriş yap')}
                onPress={submit}
                loading={busy === 'email'}
                disabled={!!busy}
                style={{ marginTop: 6 }}
              />
              <View style={styles.links}>
                {mode === 'login' && (
                  <Text variant="subhead" color={t.accent} onPress={() => go('reset')}>
                    {tx('Şifremi unuttum')}
                  </Text>
                )}
                {mode === 'login' && (
                  <Text variant="subhead" color={t.accent} onPress={() => go('signup')}>
                    {tx('Üye ol')}
                  </Text>
                )}
                {mode === 'signup' && (
                  <Text variant="subhead" color={t.accent} onPress={() => go('login')}>
                    {tx('Zaten hesabım var')}
                  </Text>
                )}
                <Text variant="subhead" color={t.secondary} onPress={() => go('start')}>
                  {tx('Diğer seçenekler')}
                </Text>
              </View>
            </View>
          )}

          {busy === 'apple-native' && <ActivityIndicator style={{ marginTop: 12 }} />}
          {error && (
            <Text variant="footnote" color={t.danger} style={{ marginTop: 14 }} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
          {(info ?? notice) && (
            <View style={[styles.info, { backgroundColor: t.accentSoft }]}>
              <Text variant="footnote">{info ?? notice}</Text>
            </View>
          )}

          <Text variant="footnote" color={t.secondary} style={{ marginTop: 28 }}>
            {tx('Ücretsiz kullanın. Daha iyi okuma ve reklamsız kullanım için Hatt Pro.')}
          </Text>
        </View>

        <Text variant="caption" color={t.tertiary} style={styles.legal}>
          {tx('Devam ederek')}{' '}
          <Text variant="caption" color={t.secondary} style={{ textDecorationLine: 'underline' }} onPress={config.termsUrl ? () => WebBrowser.openBrowserAsync(config.termsUrl) : undefined}>
            {tx('Kullanım Koşulları')}
          </Text>{' '}
          {tx('ve')}{' '}
          <Text variant="caption" color={t.secondary} style={{ textDecorationLine: 'underline' }} onPress={config.privacyUrl ? () => WebBrowser.openBrowserAsync(config.privacyUrl) : undefined}>
            {tx('Gizlilik Politikası')}
          </Text>
          {tx('\'nı kabul etmiş olursunuz. Notlarınız cihazınızda kalır.')}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  column: { width: '100%', maxWidth: 400, alignItems: 'stretch' },
  btn: { height: 50, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 10 },
  btnIcon: { width: 22, alignItems: 'center' },
  appleNative: { height: 50, width: '100%', marginBottom: 10 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 16 },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
  showPw: { position: 'absolute', right: 12, top: 38 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 16 },
  info: { borderRadius: radius.md, padding: 12, marginTop: 16 },
  legal: { textAlign: 'center', maxWidth: 440, marginTop: 32 },
});
