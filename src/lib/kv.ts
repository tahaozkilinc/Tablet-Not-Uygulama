/**
 * Kucuk anahtar-deger depolama (ayarlar, kalibrasyon, kisisel sozluk).
 * AsyncStorage tum platformlarda (iOS, Android, web) calisir.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export async function getJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function setJson(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function removeKey(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}

/** Bu cihazdaki butun Hatt ayarlarini siler (cikista "verileri sil"). */
export async function clearKv(): Promise<void> {
  await AsyncStorage.clear();
}
