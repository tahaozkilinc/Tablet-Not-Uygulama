/**
 * Ayarlar kendi yiginiyla acilir: liste (index) ve her sistem ayari sayfasi
 * ([section]). Adres satirindan dogrudan bir sayfa acilirsa geri tusu listeye doner.
 */
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { useTheme } from '@/components/theme';

export const unstable_settings = { initialRouteName: 'index' };

export default function SettingsLayout() {
  const t = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: t.background },
        animation: Platform.OS === 'android' ? 'fade_from_bottom' : 'default',
      }}
    />
  );
}
