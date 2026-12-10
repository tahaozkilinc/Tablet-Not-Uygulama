/**
 * Referans (davet) kodu: kullaniciyi getiren YouTuber / icerik ureticiye atif
 * icin. Kod hassas bir alan gibi davranir: istemci dogrudan veritabanina
 * yazmaz; sunucu tarafindaki guvenlik-tanimli fonksiyon (set_referral_code)
 * dogrular ve tek sefer kaydeder. Burada yalnizca kodu tek bicime indirger,
 * bicimini kontrol eder ve fonksiyonu cagiririz.
 */
import { supabase } from './auth';

/** Bosluklari atar, buyuk harfe cevirir. Sunucu da ayni normalizasyonu yapar. */
export function normalizeReferral(code: string): string {
  return (code ?? '').replace(/\s+/g, '').toUpperCase();
}

/** Gecerli bicim mi: A-Z 0-9, 3-24 karakter (sunucudaki kuralin aynisi). */
export function validReferralFormat(code: string): boolean {
  return /^[A-Z0-9]{3,24}$/.test(normalizeReferral(code));
}

export type ReferralResult = 'ok' | 'already' | 'invalid' | 'error';

/**
 * Oturum acmis kullanicinin referans kodunu (tek sefer) kaydeder.
 * 'ok': kaydedildi. 'already': zaten bir kodu vardi. 'invalid': kod gecersiz
 * ya da pasif. 'error': sunucuya ulasilamadi / beklenmeyen durum.
 */
export async function submitReferral(code: string): Promise<ReferralResult> {
  if (!supabase) return 'error';
  const c = normalizeReferral(code);
  if (!validReferralFormat(c)) return 'invalid';
  const { data, error } = await supabase.rpc('set_referral_code', { p_code: c });
  if (error) return 'error';
  return data === 'ok' || data === 'already' || data === 'invalid' ? data : 'error';
}
