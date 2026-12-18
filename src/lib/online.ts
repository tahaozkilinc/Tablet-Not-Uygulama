/**
 * Internet baglantisini izler. Baglanti kesilip geri gelince kayitli dinleyiciler
 * calisir (bekleyen not okumalari, sorular ve not esitleme).
 *
 * Baglanti durumu istekleri engellemek icin kullanilmaz: bazi aglar "internet yok"
 * gorunup calisabilir. Istekler her zaman denenir; burasi yalnizca baglantinin
 * geri geldigi ani haber verir.
 */
import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

let online = true;
let started = false;
/** Yalnizca baglanti GERI geldiginde calisan dinleyiciler (bekleyen isler, esitleme). */
const listeners = new Set<() => void>();
/** Her durum degisiminde (hem kesilme hem donus) calisan dinleyiciler (arayuz gostergeleri). */
const statusListeners = new Set<(online: boolean) => void>();

function set(next: boolean) {
  if (next === online) return;
  const cameBack = next && !online;
  online = next;
  statusListeners.forEach((l) => l(next));
  if (cameBack) listeners.forEach((l) => l());
}

/** Son bilinen durum: cihaz bir aga bagli ve internet erisimi var gibi gorunuyor mu. */
export function isOnline(): boolean {
  return online;
}

/** Baglanti geri geldiginde cagrilir. */
export function onOnline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Her baglanti durumu degisiminde (kesilme ve donus) cagrilir. */
export function onStatus(listener: (online: boolean) => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

/** Arayuz icin: guncel baglanti durumunu dinleyen React hook'u. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      startOnlineWatch();
      return onStatus(cb);
    },
    () => online,
    () => online,
  );
}

/** Ag durumu: bagli degilse ya da internete ulasilamiyorsa cevrimdisi sayilir. */
export function connected(s: { isConnected?: boolean; isInternetReachable?: boolean }): boolean {
  return s.isConnected !== false && s.isInternetReachable !== false;
}

export function startOnlineWatch(): void {
  if (started) return;
  started = true;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    online = typeof navigator === 'undefined' || navigator.onLine !== false;
    window.addEventListener('online', () => set(true));
    window.addEventListener('offline', () => set(false));
    return;
  }
  try {
    Network.getNetworkStateAsync()
      .then((s) => set(connected(s)))
      .catch(() => {});
    Network.addNetworkStateListener((s) => set(connected(s)));
  } catch {
    // Modul yoksa (eski surum) baglanti donusu uygulama one gelince yakalanir.
  }
}
