/**
 * Internet baglantisini izler. Baglanti kesilip geri gelince kayitli dinleyiciler
 * calisir (bekleyen not okumalari, sorular ve not esitleme).
 *
 * Baglanti durumu istekleri engellemek icin kullanilmaz: bazi aglar "internet yok"
 * gorunup calisabilir. Istekler her zaman denenir; burasi yalnizca baglantinin
 * geri geldigi ani haber verir.
 */
import * as Network from 'expo-network';
import { Platform } from 'react-native';

let online = true;
let started = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  const cameBack = next && !online;
  online = next;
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
