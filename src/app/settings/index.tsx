/** Ayarlar: ustte iki sekme, Profil ve Sistem ayarlari. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/Header';
import { ProfileTab, SystemTab } from '@/components/settings/tabs';
import { useTheme } from '@/components/theme';
import { Segmented } from '@/components/ui';

type Tab = 'profile' | 'system';

export default function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'system' ? 'system' : 'profile');

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title="Ayarlar" onBack={() => router.back()} maxWidth={760} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, maxWidth: 760, width: '100%', alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'profile', label: 'Profil' },
            { value: 'system', label: 'Sistem ayarları' },
          ]}
          style={{ marginBottom: 20 }}
        />
        {tab === 'profile' ? <ProfileTab /> : <SystemTab />}
      </ScrollView>
    </View>
  );
}
