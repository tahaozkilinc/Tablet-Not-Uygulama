/**
 * Sifre sifirlama baglantisiyla gelen kullanicidan yeni sifre istenir.
 * Kullanici vazgecerse oturum kapatilir (baglanti tek kullanimliktir).
 */
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getSession, signOut, updatePassword } from '@/lib/auth';
import { passwordProblem } from '@/lib/password';

import { Wordmark } from './LoginScreen';
import { useTheme } from './theme';
import { Button, Input, Text } from './ui';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';

export function SetPasswordScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const email = getSession()?.user.email ?? '';

  const problem = passwordProblem(pw, email);
  const mismatch = pw2.length > 0 && pw !== pw2 ? tx('Şifreler aynı değil.') : null;

  const save = async () => {
    setTouched(true);
    if (problem || pw !== pw2 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await updatePassword(pw);
    } catch (e) {
      setError(friendlyMessage(e, tx('Şifre güncellenemedi. Tekrar deneyin.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: t.background }}>
      <ScrollView contentContainerStyle={[styles.wrap, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <Wordmark size={36} />
          <Text variant="title" style={{ marginTop: 28, marginBottom: 6 }}>
            {tx('Yeni şifre belirleyin')}
          </Text>
          <Text variant="callout" color={t.secondary} style={{ marginBottom: 20 }}>
            {email ? tx('{0} hesabı için yeni bir şifre seçin.', email) : tx('Hesabınız için yeni bir şifre seçin.')}
          </Text>
          <Input
            label={tx('Yeni şifre')}
            value={pw}
            onChangeText={setPw}
            secureTextEntry
            autoCapitalize="none"
            textContentType="newPassword"
            autoComplete="new-password"
            maxLength={72}
            error={touched ? problem : null}
          />
          <Input
            label={tx('Yeni şifre (tekrar)')}
            value={pw2}
            onChangeText={setPw2}
            secureTextEntry
            autoCapitalize="none"
            textContentType="newPassword"
            autoComplete="new-password"
            maxLength={72}
            onSubmitEditing={save}
            error={mismatch}
          />
          <Text variant="caption" color={t.tertiary} style={{ marginTop: -4, marginBottom: 12 }}>
            {tx('En az 8 karakter; harf ve rakam içermeli.')}
          </Text>
          <Button title={tx('Şifreyi kaydet')} onPress={save} loading={busy} />
          <Button title={tx('Vazgeç')} kind="plain" onPress={() => void signOut()} style={{ marginTop: 6 }} />
          {error && (
            <Text variant="footnote" color={t.danger} style={{ marginTop: 12 }}>
              {error}
            </Text>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24 },
  column: { width: '100%', maxWidth: 400 },
});
