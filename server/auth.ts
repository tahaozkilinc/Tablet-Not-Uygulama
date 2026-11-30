/**
 * Kimlik dogrulama: uygulama her istekte Supabase oturum belirtecini (JWT)
 * gonderir; sunucu imzayi, sureyi, yayinciyi ve hedef kitleyi dogrular.
 *
 * - Yeni Supabase projeleri asimetrik anahtar (ES256/RS256) ve JWKS kullanir.
 * - Eski projeler paylasilan gizli anahtarla (HS256) imzalar.
 * "none" ve beklenmeyen algoritmalar reddedilir.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import { createRemoteJWKSet, type JWTPayload, jwtVerify } from 'jose';

export interface AuthUser {
  id: string;
  email: string | null;
  /** Misafir (Supabase anonim girisi): yalnizca kisa deneme hakki vardir. */
  guest?: boolean;
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

export class AuthError extends Error {}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

function toUser(payload: JWTPayload, allowGuests: boolean): AuthUser {
  const role = (payload as { role?: unknown }).role;
  // Yalnizca giris yapmis kullanici belirtecleri; "anon" ve "service_role" kabul edilmez.
  if (role !== 'authenticated') throw new AuthError('role');
  if (!isUuid(payload.sub)) throw new AuthError('sub');
  const guest = (payload as { is_anonymous?: unknown }).is_anonymous === true;
  // Misafir oturumu yalnizca sunucu misafir denemesine izin veriyorsa kabul edilir.
  if (guest && !allowGuests) throw new AuthError('anonymous');
  const email = (payload as { email?: unknown }).email;
  return { id: payload.sub, email: typeof email === 'string' ? email : null, ...(guest ? { guest: true } : {}) };
}

export interface VerifierOptions {
  supabaseUrl: string;
  /** Eski (HS256) projeler icin JWT gizli anahtari. Bossa JWKS kullanilir. */
  jwtSecret?: string;
  /** Testler icin: JWKS yerine dogrudan anahtar. */
  jwks?: Parameters<typeof jwtVerify>[1];
  /** Misafir (anonim) oturumlari kabul et. */
  allowGuests?: boolean;
}

export function createSupabaseVerifier(opts: VerifierOptions): TokenVerifier {
  const issuer = `${opts.supabaseUrl.replace(/\/$/, '')}/auth/v1`;
  const key: Parameters<typeof jwtVerify>[1] = opts.jwtSecret
    ? new TextEncoder().encode(opts.jwtSecret)
    : (opts.jwks ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)));
  const algorithms = opts.jwtSecret ? ['HS256'] : ['ES256', 'RS256', 'EdDSA'];
  return async (token: string) => {
    if (!token || token.length > 8192 || token.split('.').length !== 3) throw new AuthError('format');
    try {
      const { payload } = await jwtVerify(token, key, {
        issuer,
        audience: 'authenticated',
        algorithms,
        clockTolerance: 30,
        requiredClaims: ['exp', 'sub'],
      });
      return toUser(payload, !!opts.allowGuests);
    } catch (e) {
      if (e instanceof AuthError) throw e;
      throw new AuthError('invalid');
    }
  };
}

/** Sabit sureli karsilastirma (zamanlama saldirisina karsi). Uzunluk farki da sizdirilmaz. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** Kisisel kullanim modu: sabit erisim belirtecleri (APP_TOKENS). */
export function createStaticTokenVerifier(tokens: string[]): TokenVerifier {
  return async (token: string) => {
    let ok = false;
    for (const t of tokens) ok = safeEqual(token, t) || ok; // erken cikis yok
    if (!ok) throw new AuthError('token');
    const id = createHash('sha256').update(token).digest('hex').slice(0, 32);
    return { id: `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}`, email: null };
  };
}
