/**
 * Oturum belirteclerini cihazin guvenli deposunda (iOS Anahtar Zinciri /
 * Android Keystore) saklamak icin parcali depolama. Guvenli depo tek kayitta
 * ~2 KB sinirina sahip; Supabase oturumu bundan buyuk olabildigi icin deger
 * parcalara bolunur. Saf mantik; testlerde sahte depoyla denenir.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

const CHUNK = 1800;

/** Guvenli depo yalnizca harf, rakam, nokta, tire ve alt cizgi kabul eder. */
export function safeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100);
}

export function createChunkedStorage(store: KeyValueStore) {
  const countKey = (k: string) => `${safeKey(k)}.n`;
  const partKey = (k: string, i: number) => `${safeKey(k)}.${i}`;

  async function removeItem(key: string): Promise<void> {
    const n = Number((await store.get(countKey(key))) ?? '0');
    for (let i = 0; i < Math.min(n, 100); i++) await store.del(partKey(key, i));
    await store.del(countKey(key));
  }

  return {
    async getItem(key: string): Promise<string | null> {
      const raw = await store.get(countKey(key));
      if (raw == null) return null;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > 100) return null;
      const parts: string[] = [];
      for (let i = 0; i < n; i++) {
        const p = await store.get(partKey(key, i));
        if (p == null) return null; // eksik parca: bozuk kayit, oturum yok say
        parts.push(p);
      }
      return parts.join('');
    },
    async setItem(key: string, value: string): Promise<void> {
      await removeItem(key);
      const n = Math.ceil(value.length / CHUNK);
      for (let i = 0; i < n; i++) await store.set(partKey(key, i), value.slice(i * CHUNK, (i + 1) * CHUNK));
      await store.set(countKey(key), String(n));
    },
    removeItem,
  };
}
