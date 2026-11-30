/** Hesap ve uyelik (eski adres; ayarlardaki sayfayla ayni icerik). */
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/Header';
import { AccountPage } from '@/components/settings/account';
import { useTheme } from '@/components/theme';
import { tx } from '@/i18n';

export default function ProfileScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title={tx('Hesap ve üyelik')} onBack={() => router.back()} maxWidth={760} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, maxWidth: 760, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <AccountPage />
      </ScrollView>
    </View>
  );
}
