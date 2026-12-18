/** Tek bir sistem ayari sayfasi (Yapay zeka, Yazma ve okuma, Takvim, Gelismis). */
import { useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/Header';
import { isSettingsSection, SettingsPage, settingsPages } from '@/components/settings/pages';
import { useTheme } from '@/components/theme';
import { Text } from '@/components/ui';
import { tx } from '@/i18n';
import { goBack } from '@/lib/nav';
import { membersOnly } from '@/components/MembersOnly';

function SettingsSectionScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { section } = useLocalSearchParams<{ section: string }>();
  const valid = isSettingsSection(section);

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title={valid ? settingsPages()[section].title : tx('Ayarlar')} onBack={() => goBack('/settings')} maxWidth={760} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, maxWidth: 760, width: '100%', alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled">
        {valid ? (
          <SettingsPage section={section} />
        ) : (
          <Text variant="callout" color={t.secondary}>
            {tx('Bu ayar sayfası bulunamadı.')}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

// Misafir bu ekrani acamaz (bkz. MembersOnly).
export default membersOnly(SettingsSectionScreen);
