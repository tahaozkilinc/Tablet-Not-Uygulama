/**
 * OAuth donus adresini guvenli sekilde cozumler (PKCE akisi).
 * - Donus adresi beklenen adresle (sema + yol) birebir eslesmeli; baska bir
 *   uygulamanin ya da sayfanin gonderdigi kod kabul edilmez.
 * - Saglayici hata dondurduyse okunur bir hataya cevrilir.
 */
export class AuthCallbackError extends Error {}

function stripQuery(u: string): string {
  return u.split(/[?#]/)[0].replace(/\/+$/, '');
}

export function parseAuthCallback(url: string, expectedRedirect: string): string {
  if (stripQuery(url) !== stripQuery(expectedRedirect)) {
    throw new AuthCallbackError('Beklenmeyen giriş dönüş adresi.');
  }
  const qIndex = url.search(/[?#]/);
  const params = new URLSearchParams(qIndex >= 0 ? url.slice(qIndex + 1).replace(/#/g, '&') : '');
  const err = params.get('error_description') || params.get('error');
  if (err) throw new AuthCallbackError(`Giriş tamamlanamadı: ${err.slice(0, 200)}`);
  const code = params.get('code');
  if (!code || !/^[A-Za-z0-9._~-]{8,512}$/.test(code)) throw new AuthCallbackError('Giriş kodu alınamadı.');
  return code;
}
