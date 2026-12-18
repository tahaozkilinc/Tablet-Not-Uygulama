/** Edge Function adres onekini atar: /hatt-api/v1/analyze -> /v1/analyze */
export function stripPrefix(pathname: string): string {
  const m = /^\/(?:functions\/v1\/)?hatt-api(\/.*)?$/.exec(pathname);
  return m ? m[1] || '/' : pathname;
}
