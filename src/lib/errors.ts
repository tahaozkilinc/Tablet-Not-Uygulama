/**
 * Kullaniciya gosterilen hata metinleri.
 *
 * Tarayicidan, isletim sisteminden ya da kutuphanelerden gelen teknik
 * mesajlar ("Failed to execute 'setItem' on 'Storage'...", "Failed to fetch")
 * kullanici icin anlamsizdir. Bunlar ne oldugunu ve ne yapilacagini soyleyen
 * Turkce cumlelere cevrilir. Uygulamanin kendi Turkce mesajlari oldugu gibi
 * kalir. Asil teknik mesaj gelistirici icin konsola yazilir.
 */
import { isKnownText, tx } from '../i18n';

export const STORAGE_FULL = () =>
  tx('Kayıt alanı doldu, son değişiklik kaydedilemedi. Kullanmadığınız eski notları silin ya da tarayıcı ayarlarından bu sitenin eski verilerini temizleyip tekrar deneyin.');
export const OFFLINE = () =>
  tx('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.');
export const TIMEOUT = () =>
  tx('İşlem çok uzun sürdü ve durduruldu. Biraz sonra tekrar deneyin.');
export const BAD_RESPONSE = () =>
  tx('Beklenmeyen bir yanıt alındı. Biraz sonra tekrar deneyin.');
export const NOT_ALLOWED = () =>
  tx('Bu işlem için izin verilmedi. Cihaz ya da tarayıcı ayarlarından izin verip tekrar deneyin.');
export const UNKNOWN = () =>
  tx('Beklenmeyen bir sorun oldu. Tekrar deneyin; sürerse uygulamayı kapatıp yeniden açın.');

/** Uygulamanin kendi yazdigi (kullaniciya gore) mesaj mi? */
function isOwnMessage(err: unknown, m: string): boolean {
  if (err && typeof err === 'object' && (err as { userFacing?: boolean }).userFacing) return true;
  return isKnownText(m) || /[çğıöşüÇĞİÖŞÜ]/.test(m) || /\b(lütfen|tekrar|bağlantı|değil|için|ayarlar)\b/i.test(m);
}

function rawMessage(err: unknown): { name: string; message: string } {
  if (err instanceof Error) return { name: err.name, message: err.message };
  if (err && typeof err === 'object') {
    const o = err as { name?: unknown; message?: unknown };
    return { name: String(o.name ?? ''), message: String(o.message ?? '') };
  }
  return { name: '', message: String(err ?? '') };
}

/** Teknik hatayi kullanicinin anlayacagi bir cumleye cevirir. */
export function friendlyMessage(err: unknown, fallback = UNKNOWN()): string {
  const { name, message } = rawMessage(err);
  const text = `${name} ${message}`;
  if (message && isOwnMessage(err, message)) return message;

  let out: string;
  if (/QuotaExceeded|exceeded the quota|quota (has been )?exceeded|ENOSPC|no space left|disk is full|SQLITE_FULL|storage.*full/i.test(text)) {
    out = STORAGE_FULL();
  } else if (/Failed to fetch|Network ?request failed|NetworkError|Load failed|ERR_INTERNET|ERR_NETWORK|ERR_NAME_NOT_RESOLVED|ECONNREFUSED|ENOTFOUND|offline/i.test(text)) {
    out = OFFLINE();
  } else if (/AbortError|aborted|timed? ?out|ETIMEDOUT/i.test(text)) {
    out = TIMEOUT();
  } else if (/NotAllowedError|SecurityError|permission|denied/i.test(text)) {
    out = NOT_ALLOWED();
  } else if (/Unexpected token|is not valid JSON|JSON\.parse|SyntaxError/i.test(text)) {
    out = BAD_RESPONSE();
  } else {
    out = fallback;
  }
  if (message && typeof console !== 'undefined') console.warn('[Hatt]', name || 'Error', message);
  return out;
}
