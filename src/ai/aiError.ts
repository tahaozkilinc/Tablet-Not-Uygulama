/**
 * Yapay zeka katmaninin ortak hata turu. Butun saglayicilar (Claude, ChatGPT,
 * Gemini, sunucu) ve uygulama bunu kullanir.
 *
 * Agir Anthropic SDK'sindan ayri, kucuk bir dosyada durur; boylece yalnizca
 * Claude'u kendi anahtariyla kullananlar SDK'yi yukler, digerleri (Gemini,
 * sunucu) bu hata turunu SDK olmadan kullanir. Bu, acilis suresini ve paket
 * boyutunu kucultur.
 */
export class AiError extends Error {
  /** Mesaj kullaniciya gosterilecek sekilde yazilmistir (bkz. lib/errors.ts). */
  readonly userFacing = true;
  constructor(
    message: string,
    public readonly code: 'auth' | 'rate' | 'refusal' | 'network' | 'bad_output' | 'payment' | 'quota' | 'guest' | 'busy' | 'daily_limit' | 'other',
    /** 'busy': sunucunun onerdigi yeniden deneme suresi (saniye). */
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}
