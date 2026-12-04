import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces/700Bold';
import { useFonts } from 'expo-font';
import { useLinkingURL } from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Pressable, Text as RNText, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LoginScreen } from '@/components/LoginScreen';
import { SetPasswordScreen } from '@/components/SetPasswordScreen';
import { DialogHost } from '@/components/DialogHost';
import { LaunchIntro } from '@/components/LaunchIntro';
import { useIsDark, useTheme } from '@/components/theme';
import { loadProfile, refreshProfileDetails } from '@/lib/account';
import { handleAuthLink, useRecovery, useSession } from '@/lib/auth';
import { loadCalibration } from '@/lib/calibration';
import { loadOnboarding } from '@/lib/onboarding';
import { initAds } from '@/lib/ads';
import { markIntroDone } from '@/lib/launch';
import { accountsEnabled } from '@/lib/config';
import { initPurchases } from '@/lib/purchases';
import { initNotifications, syncReminders } from '@/lib/reminders';
import { startNoteSync, syncSoon } from '@/lib/noteSync';
import { onOnline, startOnlineWatch } from '@/lib/online';
import { loadSettings } from '@/lib/settings';
import { cleanTempFiles } from '@/lib/storageCleanup';
import { loadSkia } from '@/lib/skiaReady';
import '@/lib/webSetup';
import { tx, useLang } from '@/i18n';
import { resumePendingWork } from '@/ai';

// Acilista calisan bu adimlarin hicbiri uygulamayi dusurmemeli (bazi telefonlarda
// yerel moduller farkli davranabilir); hata olursa sessizce gecilir.
void SplashScreen.preventAutoHideAsync().catch(() => {});
try {
  // Yerel acilis ekrani acilis animasyonuna yumusakca gecer (iOS; Android kendi gecisini yapar).
  SplashScreen.setOptions({ fade: true, duration: 250 });
} catch {}
try {
  initNotifications();
} catch {}

/**
 * Beklenmeyen bir hata ekrani cizerken olursa uygulama kapanmaz; sade bir
 * "tekrar dene" ekrani gosterilir.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  console.warn('[Hatt] ekran hatasi', error?.message);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#F5F2EB' }}>
      <RNText style={{ fontSize: 20, fontWeight: '600', color: '#1F1C17', marginBottom: 10, textAlign: 'center' }}>{tx('Beklenmeyen bir sorun oldu')}</RNText>
      <RNText style={{ fontSize: 15, color: '#6B645A', textAlign: 'center', marginBottom: 24 }}>
        {tx('Notlarınız güvende. Tekrar deneyin; sürerse uygulamayı kapatıp yeniden açın.')}
      </RNText>
      <Pressable onPress={() => void retry()} accessibilityRole="button" style={{ backgroundColor: '#1F1C17', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 }}>
        <RNText style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '600' }}>{tx('Tekrar dene')}</RNText>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const t = useTheme();
  const isDark = useIsDark();
  // Dil degisince ekranlarin icerigi yeniden kurulur (her metin yeni dilde olusur);
  // gezinme gecmisi korunur, kullanici bulundugu sayfada kalir.
  const lang = useLang();
  const [ready, setReady] = useState(false);
  const { session, ready: authReady } = useSession();
  const recovery = useRecovery();
  const userId = session?.user.id ?? null;
  const [notice, setNotice] = useState<string | null>(null);
  const linkUrl = useLinkingURL();
  // Yazi tipi yuklenemezse sistem yazisiyla devam edilir (uygulama acilisi engellenmez).
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
    Fraunces_600SemiBold,
    Fraunces_700Bold,
  });
  const fontsReady = fontsLoaded || !!fontError;

  // E-posta dogrulama / sifre sifirlama baglantisi uygulamayi actiysa.
  useEffect(() => {
    if (!accountsEnabled || !linkUrl) return;
    void handleAuthLink(linkUrl)
      .then((r) => {
        if (r === 'verified') setNotice(tx('E-posta adresiniz doğrulandı. Şifrenizle giriş yapabilirsiniz.'));
      })
      .catch(() => {});
  }, [linkUrl]);

  // Giris yapilinca profili (deneme / abonelik) ve odeme sistemini hazirla.
  useEffect(() => {
    if (!userId) return;
    void loadProfile().catch(() => {});
    void initPurchases(userId).catch(() => {});
  }, [userId]);

  // Ayarlar (tema ve dil) once gelir: acilis animasyonu kullanicinin temasiyla baslar.
  const [settingsReady, setSettingsReady] = useState(false);
  useEffect(() => {
    const settings = loadSettings().finally(() => setSettingsReady(true));
    void Promise.all([settings, loadCalibration(), loadSkia(), loadOnboarding()]).finally(() => setReady(true));
  }, []);

  const showApp = ready && fontsReady && (!accountsEnabled || authReady);
  // Acilis animasyonu yazi tipleri gelir gelmez baslar; uygulama arkada hazirlanir.
  // Yerel acilis ekranini animasyon kaldirir (ayni zemin, ayni "H." isareti).
  const [introDone, setIntroDone] = useState(false);
  const onIntroDone = useCallback(() => {
    setIntroDone(true);
    markIntroDone();
  }, []);
  useEffect(() => {
    if (!showApp || !introDone) return;
    // Reklamlar (yalnizca ucretsiz plan): gerekirse onay penceresi, sonra baslatma.
    void initAds();
  }, [showApp, introDone]);

  // Paylasilan PDF'lerin ve yarim kalmis kayitlarin gecici dosyalari silinir (telefonda yer kaplamasin).
  useEffect(() => {
    if (Platform.OS === 'web' || !showApp) return;
    const timer = setTimeout(() => cleanTempFiles(), 8000);
    return () => clearTimeout(timer);
  }, [showApp]);

  // Notlar ve profil, ayni hesapla girilen telefon, tablet ve bilgisayar arasinda esitlenir.
  // Baska cihazdan gelen hatirlaticilar bu cihazda da kurulur.
  useEffect(() => {
    if (!showApp) return;
    startNoteSync(() => {
      if (Platform.OS !== 'web') void syncReminders();
      refreshProfileDetails();
    });
  }, [showApp]);

  const signedIn = !accountsEnabled || !!session;
  // Internetsiz yazilan notlar: baglanti gelince notlar hesaba gonderilir, okunamayan
  // notlar okunur (sorular ve hatirlaticilar bulunur), bekleyen sorular cevaplanir.
  // Uygulama one gelince ve acilista da bakilir (baglanti donusu kacirilmis olabilir).
  useEffect(() => {
    if (!showApp || !signedIn) return;
    startOnlineWatch();
    const resume = () => void resumePendingWork().catch(() => {});
    const offOnline = onOnline(() => {
      syncSoon(0);
      resume();
    });
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') resume();
    });
    const timer = setTimeout(resume, 4000);
    return () => {
      offOnline();
      sub.remove();
      clearTimeout(timer);
    };
  }, [showApp, signedIn]);

  // Acilista hatirlatma alarmlari tazelenir (telefon yeniden basladiysa ya da
  // pil tasarrufu uygulamayi durdurduysa silinmis olabilirler).
  useEffect(() => {
    if (Platform.OS === 'web' || !showApp || !signedIn) return;
    const timer = setTimeout(() => void syncReminders(), 3000);
    return () => clearTimeout(timer);
  }, [showApp, signedIn]);

  // Hatirlatici ya da cevap bildirimine dokunulunca ilgili notu ac. Uygulama
  // kapaliyken bildirimle acildiysa da (son bildirim yaniti) ayni not acilir.
  useEffect(() => {
    if (Platform.OS === 'web' || !showApp) return;
    let lastHandled = '';
    const open = (resp: Notifications.NotificationResponse | null) => {
      // Hatirlatici kimlikleri sabittir; ayni bildirimin ikinci kez islenmemesi icin tarih de katilir.
      const key = `${resp?.notification.request.identifier}@${resp?.notification.date}`;
      if (!resp || key === lastHandled) return;
      lastHandled = key;
      const data = resp.notification.request.content.data;
      const noteId = data?.noteId;
      if (typeof noteId === 'string') router.push({ pathname: '/note/[id]', params: { id: noteId } });
      // Hatt'tan hatirlatmalar: yalnizca bilinen ekranlar acilir.
      else if (data?.route === '/calendar') router.push('/calendar');
      else if (data?.route === '/') router.navigate('/');
    };
    void Notifications.getLastNotificationResponseAsync()
      .then(open)
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [showApp]);

  if (!fontsReady || !settingsReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.background }}>
      <SafeAreaProvider>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {!showApp ? null : accountsEnabled && !session ? (
          <LoginScreen key={`login-${lang}`} notice={notice} />
        ) : accountsEnabled && recovery ? (
          <SetPasswordScreen key={`password-${lang}`} />
        ) : (
        <Stack
          screenLayout={({ children }) => <Fragment key={`screen-${lang}`}>{children}</Fragment>}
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
          <Stack.Screen name="welcome" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
          <Stack.Screen name="auth/callback" options={{ animation: 'none' }} />
          <Stack.Screen name="auth/reset" options={{ animation: 'none' }} />
        </Stack>
        )}
        {showApp ? <DialogHost key={`dialog-${lang}`} /> : null}
        {introDone ? null : <LaunchIntro ready={showApp} onDone={onIntroDone} />}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
