/**
 * Sunucu "yogun" (busy) dediginde istegi kullaniciya hata gostermeden yeniden
 * dener. Bekleme suresi sunucunun onerisine gore artar ve rastgele dagitilir
 * (bekleyen binlerce cihaz ayni anda geri gelmesin).
 */
import { tx } from '../i18n';
import { AiError } from './aiError';

export interface BusyRetryOptions {
  /** Ilk denemeden sonra en fazla kac kez yeniden denenir. */
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Her beklemeden once (saniye): arayuz "yogun, birazdan" diyebilir. */
  onWait?: (seconds: number) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function busyDelayMs(retryAfter: number | undefined, attempt: number, random: () => number = Math.random): number {
  const base = Math.min(60, Math.max(3, retryAfter ?? 15) * (attempt + 1));
  return Math.round(base * 1000 * (0.85 + random() * 0.3));
}

export async function retryWhenBusy<T>(run: () => Promise<T>, opts: BusyRetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 3;
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof AiError) || e.code !== 'busy') throw e;
      // Denemeler bitti: "birazdan otomatik" demek artik dogru olmaz.
      if (attempt >= retries) throw new AiError(tx('Şu an çok yoğun. Biraz sonra yeniden deneyin.'), 'busy');
      const ms = busyDelayMs(e.retryAfter, attempt, opts.random);
      opts.onWait?.(Math.round(ms / 1000));
      await sleep(ms);
    }
  }
}
