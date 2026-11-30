/** Tek bir sistem ayari sayfasi (Yapay zeka, Yazma ve okuma, Takvim, Gelismis). */
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/Header';
import { isSettingsSection, SETTINGS_PAGES, SettingsPage } from '@/components/settings/pages';
import { useTheme } from '@/components/theme';
import { Text } from '@/components/ui';

export default function SettingsSectionScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { section } = useLocalSearchParams<{ section: string }>();
  const valid = isSettingsSection(section);

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title={valid ? SETTINGS_PAGES[section].title : 'Ayarlar'} onBack={() => router.back()} maxWidth={760} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, maxWidth: 760, width: '100%', alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled">
        {valid ? (
          <SettingsPage section={section} />
        ) : (
          <Text variant="callout" color={t.secondary}>
            Bu ayar sayfası bulunamadı.
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
