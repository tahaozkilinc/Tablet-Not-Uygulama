/**
 * Reklamlar (yalnizca ucretsiz plan, iOS / Android).
 *
 * - Kisisellestirilmemis reklam istenir: kullanici takip edilmez; iOS'ta izleme
 *   izni (ATT) penceresi gerekmez.
 * - Avrupa'daki kullanicilar icin Google'in onay penceresi (UMP) ilk acilista
 *   gerekirse gosterilir; onay olmadan reklam istenmez.
 * - Reklam modulu yuklenemezse (Expo Go, web) sessizce kapanir; uygulama etkilenmez.
 * - Gercek AdMob kimligi verilmeyen derlemede reklam gosterilmez (magazada test
 *   reklami yayinlanmaz). Deneme APK'si EXPO_PUBLIC_ADS_PREVIEW ile test reklami gosterir.
 */
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { useProfile } from './account';
import { accountsEnabled, config } from './config';

type AdsModule = typeof import('react-native-google-mobile-ads');

let mod: AdsModule | null = null;
let ready = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const realBannerId = Platform.OS === 'ios' ? config.admobBannerIos : config.admobBannerAndroid;

/** Bu derlemede reklam olabilir mi (gercek reklam kimligiyle ucretsiz plan icin ya da onizleme). */
export const adsPossible = Platform.OS !== 'web' && (config.adsPreview || (accountsEnabled && !!realBannerId));

export async function initAds(): Promise<void> {
  if (!adsPossible || ready) return;
  try {
    mod = await import('react-native-google-mobile-ads');
    const consent = await mod.AdsConsent.gatherConsent().catch(() => null);
    if (consent && !consent.canRequestAds) return;
    await mod.default().initialize();
    ready = true;
    listeners.forEach((l) => l());
  } catch {
    mod = null;
  }
}

export function useAdsModule(): AdsModule | null {
  return useSyncExternalStore(subscribe, () => (ready ? mod : null), () => null);
}

/** Bu kullaniciya reklam gosterilsin mi? */
export function useShowAds(): boolean {
  const profile = useProfile();
  if (!adsPossible) return false;
  if (accountsEnabled) return !!profile && profile.ent.ads;
  return config.adsPreview;
}

export function bannerUnitId(m: AdsModule): string {
  return realBannerId || m.TestIds.ADAPTIVE_BANNER;
}
