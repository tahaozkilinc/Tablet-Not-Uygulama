/** Hesap ve uyelik (eski adres; ayarlardaki sayfayla ayni icerik). */
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/Header';
import { AccountPage } from '@/components/settings/account';
import { useTheme } from '@/components/theme';
import { tx } from '@/i18n';
import { goBack } from '@/lib/nav';
import { membersOnly } from '@/components/MembersOnly';

function ProfileScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title={tx('Hesap ve üyelik')} onBack={() => goBack()} maxWidth={760} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, maxWidth: 760, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <AccountPage />
      </ScrollView>
    </View>
  );
}

// Misafir bu ekrani acamaz (bkz. MembersOnly).
export default membersOnly(ProfileScreen);
