/**
 * Yapay zeka istekleri icin ortak hiz kapisi.
 *
 * Google, Gemini isteklerini proje basina dakikalik bir sinirla (RPM) kabul
 * eder. Binlerce kullanici ayni anda yazdiginda istekler bu siniri asar; asan
 * her istek 429 doner, sunucu yedek modelleri de dener ve yuk katlanir. Kapi,
 * istekleri Google'a gitmeden once ortak bir kovadan (token bucket) gecirir:
 *
 * - Kova dakikada AI_RPM jeton dolar; anlik patlamalar icin AI_BURST jeton tutar.
 * - Oncelik: kova azaldiginda once Pro, sonra sorular, sonra okumalar, en son
 *   misafirler gecer (dusuk oncelik kovada bir miktar jeton kalmasini bekler).
 * - Kova bosken istek reddedilmez gibi davranilir: sunucu "yogun" der, uygulama
 *   kullaniciya hata gostermeden birkac saniye sonra kendisi yeniden dener.
 * - Kova (veritabani) gecici olarak ulasilamazsa istek gecirilir (uygulama
 *   durmasin); Google'in kendi siniri ve yedek modeller yine korur.
 */
export type AiPriority = 'pro' | 'answer' | 'read' | 'guest';

/** Oncelige gore kovada kalmasi gereken pay (kova kapasitesinin orani). */
const RESERVE: Record<AiPriority, number> = { pro: 0, answer: 0.1, read: 0.25, guest: 0.4 };

export interface AiGate {
  take(priority: AiPriority): Promise<boolean>;
}

/** Kova deposu: jeton alinabildiyse true. */
export type BucketStore = (name: string, ratePerMin: number, burst: number, reserve: number) => Promise<boolean>;

export function createAiGate(opts: {
  rpm: number;
  burst?: number;
  store: BucketStore;
  name?: string;
  onError?: (e: unknown) => void;
}): AiGate {
  const rpm = Math.max(1, Math.floor(opts.rpm));
  // Varsayilan: 10 saniyelik istek kadar patlama payi.
  const burst = Math.max(3, Math.floor(opts.burst ?? rpm / 6));
  const name = opts.name ?? 'gemini';
  return {
    async take(priority) {
      const reserve = Math.floor(burst * RESERVE[priority]);
      try {
        return await opts.store(name, rpm, burst, reserve);
      } catch (e) {
        opts.onError?.(e);
        return true;
      }
    },
  };
}

/** Bellek ici kova (testler ve tek kopyali kisisel sunucu). */
export function memoryBucket(now: () => number = Date.now): BucketStore {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return async (name, ratePerMin, burst, reserve) => {
    const t = now();
    const b = buckets.get(name) ?? { tokens: burst, at: t };
    b.tokens = Math.min(burst, b.tokens + (Math.max(0, t - b.at) / 60_000) * ratePerMin);
    b.at = t;
    buckets.set(name, b);
    if (b.tokens >= 1 + reserve) {
      b.tokens -= 1;
      return true;
    }
    return false;
  };
}

type Fetch = typeof fetch;

/** Supabase'deki ortak kova: take_ai_token() (bkz. migrations/..._hatt_ai_gate.sql). */
export function dbBucket(url: string, serviceKey: string, fetchImpl: Fetch = fetch): BucketStore {
  const base = url.replace(/\/$/, '');
  return async (name, ratePerMin, burst, reserve) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const r = await fetchImpl(`${base}/rest/v1/rpc/take_ai_token`, {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_name: name, p_rate_per_min: ratePerMin, p_burst: burst, p_reserve: reserve }),
        signal: ctrl.signal,
      });
      if (!r.ok) throw new Error(`ai gate ${r.status}`);
      return (await r.json()) === true;
    } finally {
      clearTimeout(timer);
    }
  };
}
