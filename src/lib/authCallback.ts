/**
 * OAuth donus adresini guvenli sekilde cozumler (PKCE akisi).
 * - Donus adresi beklenen adresle (sema + yol) birebir eslesmeli; baska bir
 *   uygulamanin ya da sayfanin gonderdigi kod kabul edilmez.
 * - Saglayici hata dondurduyse okunur bir hataya cevrilir.
 */
import { tx } from '../i18n';
export class AuthCallbackError extends Error {}

function stripQuery(u: string): string {
  return u.split(/[?#]/)[0].replace(/\/+$/, '');
}

export function parseAuthCallback(url: string, expectedRedirect: string): string {
  if (stripQuery(url) !== stripQuery(expectedRedirect)) {
    throw new AuthCallbackError(tx('Beklenmeyen giriş dönüş adresi.'));
  }
  const qIndex = url.search(/[?#]/);
  const params = new URLSearchParams(qIndex >= 0 ? url.slice(qIndex + 1).replace(/#/g, '&') : '');
  const err = params.get('error_description') || params.get('error');
  if (err) throw new AuthCallbackError(tx('Giriş tamamlanamadı: {0}', err.slice(0, 200)));
  const code = params.get('code');
  if (!code || !/^[A-Za-z0-9._~-]{8,512}$/.test(code)) throw new AuthCallbackError(tx('Giriş kodu alınamadı.'));
  return code;
}

export type AuthLinkKind = 'signed-in' | 'recovery';

/**
 * Uygulamayi acan baglanti bir giris / sifre sifirlama donusu mu? Yalnizca iki
 * beklenen adres kabul edilir; digerleri (ve hatali kodlar) null doner.
 */
export function matchAuthLink(url: string, callbackUrl: string, resetUrl: string): { kind: AuthLinkKind; code: string } | null {
  const targets: { expected: string; kind: AuthLinkKind }[] = [
    { expected: callbackUrl, kind: 'signed-in' },
    { expected: resetUrl, kind: 'recovery' },
  ];
  const target = targets.find((t) => stripQuery(url) === stripQuery(t.expected));
  if (!target) return null;
  try {
    return { kind: target.kind, code: parseAuthCallback(url, target.expected) };
  } catch {
    return null;
  }
}
