/**
 * Web: ayarlar, el yazisi kalibrasyonu, not dizini gibi kucuk/orta boy veriler
 * IndexedDB'de tutulur (localStorage'in 5 MB siniri kalibrasyon kaydini
 * dolduruyordu). Eski surumden localStorage'da kalan deger ilk okunusta
 * buraya tasinir. IndexedDB yoksa localStorage kullanilir.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { idbRun, openDb } from './idb.web';

export async function getJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDb();
    if (db) {
      const raw = await idbRun<string | undefined>(db, 'kv', 'readonly', (s) => s.get(key) as IDBRequest<string | undefined>);
      if (raw !== undefined) return JSON.parse(raw) as T;
      const legacy = await AsyncStorage.getItem(key);
      if (legacy == null) return fallback;
      await idbRun(db, 'kv', 'readwrite', (s) => s.put(legacy, key));
      await AsyncStorage.removeItem(key);
      return JSON.parse(legacy) as T;
    }
    const raw = await AsyncStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export async function setJson(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  const db = await openDb();
  if (db) {
    await idbRun(db, 'kv', 'readwrite', (s) => s.put(raw, key));
    // Eski kopya varsa localStorage'da yer acilsin.
    await AsyncStorage.removeItem(key).catch(() => {});
  } else {
    await AsyncStorage.setItem(key, raw);
  }
}

export async function removeKey(key: string): Promise<void> {
  const db = await openDb();
  if (db) await idbRun(db, 'kv', 'readwrite', (s) => s.delete(key));
  await AsyncStorage.removeItem(key);
}

/** Bu tarayicidaki butun Hatt ayarlarini siler (cikista "verileri sil"). */
export async function clearKv(): Promise<void> {
  const db = await openDb();
  if (db) await idbRun(db, 'kv', 'readwrite', (s) => s.clear());
  await AsyncStorage.clear();
}
