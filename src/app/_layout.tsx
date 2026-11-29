import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LoginScreen } from '@/components/LoginScreen';
import { useTheme } from '@/components/theme';
import { loadProfile } from '@/lib/account';
import { useSession } from '@/lib/auth';
import { loadCalibration } from '@/lib/calibration';
import { accountsEnabled } from '@/lib/config';
import { initPurchases } from '@/lib/purchases';
import { initNotifications } from '@/lib/reminders';
import { loadSettings } from '@/lib/settings';
import { loadSkia } from '@/lib/skiaReady';

void SplashScreen.preventAutoHideAsync().catch(() => {});
initNotifications();

export default function RootLayout() {
  const t = useTheme();
  const [ready, setReady] = useState(false);
  const { session, ready: authReady } = useSession();
  const userId = session?.user.id ?? null;

  // Giris yapilinca profili (deneme / abonelik) ve odeme sistemini hazirla.
  useEffect(() => {
    if (!userId) return;
    void loadProfile().catch(() => {});
    void initPurchases(userId).catch(() => {});
  }, [userId]);

  useEffect(() => {
    void Promise.all([loadSettings(), loadCalibration(), loadSkia()]).finally(() => {
      setReady(true);
      void SplashScreen.hideAsync().catch(() => {});
    });
  }, []);

  // Hatirlatici bildirimine dokunulunca ilgili notu ac.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const noteId = resp.notification.request.content.data?.noteId;
      if (typeof noteId === 'string') router.push({ pathname: '/note/[id]', params: { id: noteId } });
    });
    return () => sub.remove();
  }, []);

  if (!ready || (accountsEnabled && !authReady)) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.background }}>
      <SafeAreaProvider>
        <StatusBar style="auto" />
        {accountsEnabled && !session ? (
          <LoginScreen />
        ) : (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: t.background },
            animation: Platform.OS === 'android' ? 'fade_from_bottom' : 'default',
          }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="note/[id]" options={{ gestureEnabled: false }} />
          <Stack.Screen name="calibration" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="calendar" />
          <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
          <Stack.Screen name="profile" />
          <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
        </Stack>
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
