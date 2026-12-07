/**
 * Giris ekrani: Apple, Google ya da e-posta ve sifreyle normal uyelik.
 * Kayit, giris ve sifre sifirlama ayni sade ekranda.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  appleNativeAvailable,
  AuthCancelled,
  AuthFailure,
  type AuthFailureKind,
  type EnabledProviders,
  enabledProviders,
  type OAuthProvider,
  sendPasswordReset,
  signInAsGuest,
  signInWithAppleNative,
  signInWithEmail,
  signInWithProvider,
  signUpWithEmail,
  takeLoginIntent,
} from '@/lib/auth';
import { GUEST_QUESTIONS } from '@/lib/config';
import { openLegal } from '@/lib/legal';
import { isValidEmail, passwordProblem } from '@/lib/password';

import { AppleLogo, GoogleLogo } from './BrandIcons';
import { BrandDot } from './Header';
import { fonts, radius, useIsDark, useTheme } from './theme';
import { Button, IconButton, Input, Notice, Text } from './ui';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';

type Busy = OAuthProvider | 'apple-native' | 'email' | 'guest' | null;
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
  const isDark = useIsDark();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<{ text: string; kind: AuthFailureKind } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [nativeApple, setNativeApple] = useState(false);
  const [providers, setProviders] = useState<EnabledProviders | null>(null);
  // Misafir "Ucretsiz uye ol" dediyse giris ekrani dogrudan uyelik adimiyla acilir.
  const [mode, setMode] = useState<Mode>(() => takeLoginIntent() ?? 'start');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [referral, setReferral] = useState('');
  const [touched, setTouched] = useState(false);
  // Kayit basariyla gonderildiginde form kilitlenir: ayni e-postaya tekrar
  // istek gidip "biraz bekleyin" (e-posta gonderim limiti) uyarisi cikmasin.
  const [sent, setSent] = useState(false);

  useEffect(() => {
    void appleNativeAvailable().then(setNativeApple);
    void enabledProviders().then(setProviders);
  }, []);
  const anyProvider = !!providers && (providers.google || providers.apple);

  const go = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
    setTouched(false);
    setSent(false);
  };

  const run = async (which: Busy, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(which);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof AuthCancelled)) {
        setError({ text: friendlyMessage(e, tx('Giriş yapılamadı. Tekrar deneyin.')), kind: e instanceof AuthFailure ? e.kind : 'other' });
      }
    } finally {
      setBusy(null);
    }
  };

  const emailError = touched && !isValidEmail(email) ? tx('Geçerli bir e-posta adresi girin.') : null;
  const firstError = touched && mode === 'signup' && !firstName.trim() ? tx('Adınızı girin.') : null;
  const lastError = touched && mode === 'signup' && !lastName.trim() ? tx('Soyadınızı girin.') : null;
  // E-posta ya da sifre yanlissa iki alan da kirmizi cerceveyle isaretlenir; yazmaya baslayinca kalkar.
  const wrongCredentials = error?.kind === 'credentials';
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    if (wrongCredentials) setError(null);
  };
  const pwError = touched && mode === 'signup' ? passwordProblem(password, email) : touched && mode === 'login' && !password ? tx('Şifrenizi girin.') : null;

  const submit = () => {
    if (sent) return;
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
    if (!firstName.trim() || !lastName.trim() || passwordProblem(password, email)) return;
    void run('email', async () => {
      const r = await signUpWithEmail(`${firstName.trim()} ${lastName.trim()}`, email, password, referral);
      if (r === 'confirm') {
        setInfo(tx('Doğrulama bağlantısını {0} adresine gönderdik. Bağlantıya bu cihazdan dokunduğunuzda hesabınız açılır.', email.trim()));
        setPassword('');
        setSent(true);
      }
    });
  };

  const errorTitle: Record<AuthFailureKind, string> = {
    credentials: tx('Giriş yapılamadı'),
    unconfirmed: tx('E-postanızı doğrulayın'),
    rate: tx('Biraz bekleyin'),
    network: tx('Bağlantı kurulamadı'),
    other: mode === 'signup' ? tx('Üyelik tamamlanamadı') : mode === 'reset' ? tx('Bağlantı gönderilemedi') : tx('Giriş yapılamadı'),
  };
  const formError = error ? (
    <Notice
      tone="danger"
      title={errorTitle[error.kind]}
      message={error.text}
      action={wrongCredentials && mode === 'login' ? { label: tx('Şifremi unuttum'), onPress: () => go('reset') } : undefined}
      style={{ marginBottom: 16 }}
    />
  ) : null;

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
                    isDark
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
              {/* Uye olmadan kisa deneme: birkac soru sorup sistemi gorme. */}
              <View style={[styles.guest, { borderColor: t.border }]}>
                <Button title={tx('Misafir olarak dene')} kind="plain" icon="person" onPress={() => run('guest', signInAsGuest)} loading={busy === 'guest'} disabled={!!busy} />
                <Text variant="caption" color={t.tertiary} style={{ textAlign: 'center' }}>
                  {tx('Üye olmadan {0} soru sorup Hatt\'ı deneyin.', GUEST_QUESTIONS)}
                </Text>
              </View>
            </>
          ) : (
            <View>
              <Text variant="title" style={{ marginBottom: 18 }}>
                {title}
              </Text>
              {formError}
              {mode === 'signup' && sent ? (
                <View style={{ gap: 14, marginTop: 4 }}>
                  <Button title={tx('Giriş yap')} onPress={() => go('login')} />
                  <Text variant="subhead" color={t.accent} style={{ alignSelf: 'center' }} onPress={() => setSent(false)}>
                    {tx('Başka e-posta ile dene')}
                  </Text>
                </View>
              ) : (
                <>
              {mode === 'signup' && (
                <View style={styles.nameRow}>
                  <View style={{ flex: 1 }}>
                    <Input
                      label={tx('Ad')}
                      value={firstName}
                      onChangeText={setFirstName}
                      autoCapitalize="words"
                      textContentType="givenName"
                      autoComplete="given-name"
                      maxLength={50}
                      error={firstError}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input
                      label={tx('Soyad')}
                      value={lastName}
                      onChangeText={setLastName}
                      autoCapitalize="words"
                      textContentType="familyName"
                      autoComplete="family-name"
                      maxLength={50}
                      error={lastError}
                    />
                  </View>
                </View>
              )}
              <Input
                label={tx('E-posta')}
                value={email}
                onChangeText={edit(setEmail)}
                autoCapitalize="none"
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                maxLength={254}
                error={emailError}
                invalid={wrongCredentials}
              />
              {mode !== 'reset' && (
                <Input
                  label={tx('Şifre')}
                  value={password}
                  onChangeText={edit(setPassword)}
                  secureTextEntry={!showPw}
                  autoCapitalize="none"
                  textContentType={mode === 'signup' ? 'newPassword' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  maxLength={72}
                  onSubmitEditing={submit}
                  error={pwError}
                  invalid={wrongCredentials}
                  right={
                    <IconButton name={showPw ? 'eyeOff' : 'eye'} label={showPw ? tx('Şifreyi gizle') : tx('Şifreyi göster')} size={20} color={t.secondary} onPress={() => setShowPw((v) => !v)} />
                  }
                />
              )}
              {mode === 'signup' && !pwError && (
                <Text variant="caption" color={t.tertiary} style={{ marginTop: -4, marginBottom: 12 }}>
                  {tx('En az 8 karakter; harf ve rakam içermeli.')}
                </Text>
              )}
              {mode === 'signup' && (
                <Input
                  label={tx('Referans kodu (isteğe bağlı)')}
                  value={referral}
                  onChangeText={(v) => setReferral(v.replace(/\s+/g, '').toUpperCase())}
                  autoCapitalize="characters"
                  maxLength={24}
                  placeholder={tx('Varsa size verilen kod')}
                />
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
                </>
              )}
            </View>
          )}

          {busy === 'apple-native' && <ActivityIndicator style={{ marginTop: 12 }} />}
          {mode === 'start' && formError ? <View style={{ marginTop: 14 }}>{formError}</View> : null}
          {(info ?? notice) && <Notice tone="success" message={(info ?? notice)!} style={{ marginTop: 16 }} />}

        </View>

        <Text variant="caption" color={t.tertiary} style={styles.legal}>
          {tx('Devam ederek')}{' '}
          <Text variant="caption" color={t.secondary} style={{ textDecorationLine: 'underline' }} onPress={() => openLegal('terms')} accessibilityRole="link">
            {tx('Kullanım Koşulları')}
          </Text>{' '}
          {tx('ve')}{' '}
          <Text variant="caption" color={t.secondary} style={{ textDecorationLine: 'underline' }} onPress={() => openLegal('privacy')} accessibilityRole="link">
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
  nameRow: { flexDirection: 'row', gap: 12 },
  guest: { marginTop: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, alignItems: 'center', gap: 2 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 16 },
  legal: { textAlign: 'center', maxWidth: 440, marginTop: 32 },
});
