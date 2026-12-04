/**
 * Hesap ve oturum: Supabase Auth.
 *
 * - Google ve Microsoft (Outlook / Office 365): sistem tarayicisinda OAuth +
 *   PKCE. Uygulama sifreyi hic gormez; donen kod yalnizca beklenen
 *   hatt://auth/callback adresinden kabul edilir.
 * - Apple: iPhone / iPad'de yerel "Apple ile Giris" (nonce ile tekrar
 *   kullanma saldirisina karsi korunur); Android'de tarayici akisi.
 * - Oturum belirtecleri cihazin guvenli deposunda tutulur (sessionStorage.ts).
 */
import 'react-native-url-polyfill/auto';

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { matchAuthLink, parseAuthCallback } from './authCallback';
import { accountsEnabled, config } from './config';
import { friendlyMessage } from './errors';
import { sessionStorage } from './sessionStorage';
import { tx } from '../i18n';

export type OAuthProvider = 'google' | 'facebook' | 'azure' | 'apple';

export const supabase: SupabaseClient | null = accountsEnabled
  ? createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        storage: sessionStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
    })
  : null;

// Uygulama on plandayken belirteci yenile, arka planda durdur (Supabase onerisi).
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}

let current: Session | null = null;
let ready = !supabase;
let recovery = false;
// Degismez anlik goruntu: React her degisiklikte yeni nesne gorur, arada ayni nesneyi.
let snapshot: { session: Session | null; ready: boolean } = { session: current, ready };
const listeners = new Set<() => void>();
const emit = () => {
  snapshot = { session: current, ready };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

if (supabase) {
  void supabase.auth.getSession().then(({ data }) => {
    current = data.session;
    ready = true;
    emit();
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    current = session;
    ready = true;
    emit();
  });
}

/** Oturum degisince (giris, cikis, hesap degisimi, belirtec yenilenmesi) haber verir. */
export function subscribeSession(listener: () => void): () => void {
  return subscribe(listener);
}

export function useSession(): { session: Session | null; ready: boolean } {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/** Misafir (uye olmadan deneme) oturumu mu? */
export function useIsGuest(): boolean {
  return useSession().session?.user?.is_anonymous === true;
}

export function getSession(): Session | null {
  return current;
}

/** Sunucuya gidecek guncel erisim belireci (gerekirse yenilenir). */
export async function accessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export class AuthCancelled extends Error {}

export interface EnabledProviders {
  google: boolean;
  facebook: boolean;
  apple: boolean;
  azure: boolean;
}

/**
 * Supabase'de hangi giris yontemleri acik? Giris ekrani yalnizca acik olanlarin
 * dugmesini gosterir: bir yontem panelden acildiginda dugmesi kendiliginden cikar.
 * Ogrenilemezse (internet yok) hepsi gosterilir; tiklayinca anlasilir hata cikar.
 */
export async function enabledProviders(): Promise<EnabledProviders> {
  const all = { google: true, facebook: true, apple: true, azure: true };
  if (!config.supabaseUrl) return all;
  try {
    const r = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: config.supabaseAnonKey } });
    if (!r.ok) return all;
    const j = (await r.json()) as { external?: Record<string, boolean> };
    const e = j.external ?? {};
    return { google: !!e.google, facebook: !!e.facebook, apple: !!e.apple, azure: !!e.azure };
  } catch {
    return all;
  }
}

/**
 * Giris donus adresi. Web'de site bir alt klasorde yayinlaniyor olabilir
 * (GitHub Pages: /Tablet-Not-Uygulama); Linking.createURL bunu hesaba katmaz.
 */
function authUrl(path: 'auth/callback' | 'auth/reset'): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}${process.env.EXPO_BASE_URL ?? ''}/${path}`;
  }
  return Linking.createURL(path);
}
const redirectTo = () => authUrl('auth/callback');

// Tek kullanimlik kodlar: Android'de ayni yonlendirme hem tarayici oturumuna hem
// uygulama baglanti dinleyicisine dusebilir; ayni kod iki kez denenmez.
const usedCodes = new Set<string>();
let oauthInFlight = false;
function claimCode(code: string): boolean {
  if (usedCodes.has(code)) return false;
  usedCodes.add(code);
  return true;
}

/** Google, Facebook, Microsoft ya da (Android'de) Apple ile tarayici uzerinden giris. */
export async function signInWithProvider(provider: OAuthProvider): Promise<void> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const to = redirectTo();
  if (Platform.OS === 'web') {
    // Web: sayfa Google / Microsoft / Apple'a gider, donuste kod /auth/callback'te islenir.
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: to,
        scopes: provider === 'azure' ? 'openid email profile offline_access' : undefined,
        queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
      },
    });
    if (error) throw new Error(tx('Giriş başlatılamadı.'));
    return;
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: to,
      skipBrowserRedirect: true,
      // Microsoft hesabindan e-posta adresini almak icin gerekli
      scopes: provider === 'azure' ? 'openid email profile offline_access' : undefined,
      queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
    },
  });
  if (error || !data.url) throw new Error(tx('Giriş başlatılamadı.'));
  if (!data.url.startsWith(config.supabaseUrl)) throw new Error(tx('Beklenmeyen giriş adresi.'));
  oauthInFlight = true;
  try {
    const res = await WebBrowser.openAuthSessionAsync(data.url, to);
    if (res.type !== 'success') throw new AuthCancelled(tx('İptal edildi.'));
    const code = parseAuthCallback(res.url, to);
    if (!claimCode(code)) return;
    const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
    if (exErr) throw new Error(tx('Giriş tamamlanamadı. Lütfen tekrar deneyin.'));
  } finally {
    oauthInFlight = false;
  }
}

export async function appleNativeAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** iPhone / iPad: yerel Apple ile Giris. */
export async function signInWithAppleNative(): Promise<void> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const rawNonce = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let cred: AppleAuthentication.AppleAuthenticationCredential;
  try {
    cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashedNonce,
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new AuthCancelled(tx('İptal edildi.'));
    throw new Error(tx('Apple ile giriş başarısız.'));
  }
  if (!cred.identityToken) throw new Error(tx('Apple kimlik bilgisi alınamadı.'));
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken, nonce: rawNonce });
  if (error) throw new Error(tx('Apple ile giriş tamamlanamadı.'));
  // Apple adi yalnizca ilk giriste verir; profile yaz.
  const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ').trim();
  if (name && data.user) {
    await supabase.from('profiles').update({ full_name: name.slice(0, 100) }).eq('id', data.user.id);
  }
}

// ---------------------------------------------------------------- e-posta ile uyelik

/**
 * Hata mesajlari bilerek genel tutulur: "bu e-posta kayitli mi" sorusuna
 * cevap vermez (hesap varligini sizdirma / numaralandirma saldirisina karsi).
 */
/** Giris / kayit hatasi: ekranda ne gosterilecegini belirleyen tur ile. */
export type AuthFailureKind = 'credentials' | 'unconfirmed' | 'rate' | 'network' | 'other';

export class AuthFailure extends Error {
  readonly userFacing = true;
  constructor(
    message: string,
    readonly kind: AuthFailureKind,
  ) {
    super(message);
  }
}

function authFailure(err: { code?: string; status?: number; name?: string; message?: string } | null): AuthFailure {
  // Ag sorunu ya da sunucu hatasi "sifre hatali" diye gosterilmez.
  if (!err?.code && (err?.name === 'AuthRetryableFetchError' || !err?.status || err.status >= 500)) {
    return new AuthFailure(friendlyMessage(err, tx('Giriş yapılamadı. Tekrar deneyin.')), 'network');
  }
  switch (err?.code) {
    case 'email_not_confirmed':
      return new AuthFailure(tx('E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzdaki bağlantıya dokunun.'), 'unconfirmed');
    case 'weak_password':
      return new AuthFailure(tx('Şifre yeterince güçlü değil. En az 8 karakter, harf ve rakam kullanın.'), 'other');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return new AuthFailure(tx('Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin.'), 'rate');
    case 'captcha_failed':
      return new AuthFailure(tx('Güvenlik doğrulaması başarısız. Tekrar deneyin.'), 'other');
    case 'signup_disabled':
    case 'email_provider_disabled':
      return new AuthFailure(tx('E-posta ile üyelik şu an kapalı.'), 'other');
    case 'email_address_not_authorized':
    case 'email_address_invalid':
      // Supabase'in hazir e-postasi yalnizca proje ekibine gider; e-posta servisi kurulmadiysa.
      return new AuthFailure(tx('Doğrulama e-postası gönderilemedi. Google ile girişi deneyin ya da biraz sonra tekrar deneyin.'), 'other');
    case 'invalid_credentials':
    case 'user_not_found':
      return new AuthFailure(tx('E-posta adresiniz ya da şifreniz yanlış. Bilgilerinizi kontrol edip tekrar deneyin.'), 'credentials');
    default:
      return err?.status === 400
        ? new AuthFailure(tx('E-posta adresiniz ya da şifreniz yanlış. Bilgilerinizi kontrol edip tekrar deneyin.'), 'credentials')
        : new AuthFailure(tx('Giriş yapılamadı. Tekrar deneyin.'), 'other');
  }
}

/**
 * Misafir olarak dene: e-posta istemeden kisa bir oturum acilir (Supabase anonim
 * giris). Misafir Hatt'in ucretsiz yapay zekasiyla birkac soru sorabilir.
 */
export async function signInAsGuest(): Promise<void> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const { error } = await supabase.auth.signInAnonymously();
  if (!error) return;
  if (error.code === 'anonymous_provider_disabled') throw new AuthFailure(tx('Misafir girişi şu an kapalı. E-posta ile ücretsiz üye olabilirsiniz.'), 'other');
  if (error.code === 'over_request_rate_limit') throw new AuthFailure(tx('Bu ağdan çok fazla misafir girişi yapıldı. Biraz sonra tekrar deneyin ya da ücretsiz üye olun.'), 'rate');
  throw authFailure(error);
}

/** Giris ekrani bir sonraki acilista hangi adimla baslasin (ornegin misafir "Uye ol" dediyse). */
let loginIntent: 'signup' | null = null;
export function setLoginIntent(mode: 'signup' | null): void {
  loginIntent = mode;
}
export function takeLoginIntent(): 'signup' | null {
  const m = loginIntent;
  loginIntent = null;
  return m;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw authFailure(error);
}

/** 'signed-in': hemen giris yapildi; 'confirm': dogrulama e-postasi gonderildi. */
export async function signUpWithEmail(name: string, email: string, password: string): Promise<'signed-in' | 'confirm'> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { emailRedirectTo: redirectTo(), data: { full_name: name.trim().slice(0, 100) } },
  });
  if (error) {
    // Kayitli e-posta icin de "dogrulama gonderildi" denir; varlik sizdirilmaz.
    if (error.code === 'user_already_exists' || error.code === 'email_exists') return 'confirm';
    const f = authFailure(error);
    throw f.kind === 'credentials' ? new AuthFailure(tx('Kayıt tamamlanamadı. Bilgileri kontrol edip tekrar deneyin.'), 'other') : f;
  }
  return data.session ? 'signed-in' : 'confirm';
}

/** Hesap olsun olmasin ayni sonucu dondurur. */
export async function sendPasswordReset(email: string): Promise<void> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: authUrl('auth/reset'),
  });
  if (error && (error.code === 'over_request_rate_limit' || error.code === 'over_email_send_rate_limit')) {
    throw authFailure(error);
  }
}

// Sifre sifirlama baglantisiyla gelindiyse yeni sifre ekrani gosterilir.
export function useRecovery(): boolean {
  return useSyncExternalStore(subscribe, () => recovery, () => recovery);
}

if (supabase) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      recovery = true;
      emit();
    }
  });
}

/**
 * E-postadaki dogrulama / sifre sifirlama baglantisi uygulamayi actiginda
 * cagrilir. Yalnizca beklenen iki adres (hatt://auth/callback, hatt://auth/reset)
 * kabul edilir. Sonuc: 'signed-in' | 'recovery' | 'verified' (baska cihazda
 * baslatilmis kayit: e-posta dogrulandi, sifreyle giris yapilabilir) | null.
 */
export async function handleAuthLink(url: string | null): Promise<'signed-in' | 'recovery' | 'verified' | null> {
  if (!supabase || !url) return null;
  const target = matchAuthLink(url, redirectTo(), authUrl('auth/reset'));
  if (!target) return null;
  // Tarayici girisi suruyorsa kodu o akis kullanir.
  if (target.kind === 'signed-in' && oauthInFlight) return null;
  const { code } = target;
  if (!claimCode(code)) return null;
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return target.kind === 'signed-in' ? 'verified' : null;
  if (target.kind === 'recovery') {
    recovery = true;
    emit();
  }
  return target.kind;
}

export async function updatePassword(password: string): Promise<void> {
  if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === 'same_password') throw new Error(tx('Yeni şifre eskisiyle aynı olamaz.'));
    if (error.code === 'reauthentication_needed') throw new Error(tx('Güvenlik için yeniden giriş yapıp tekrar deneyin.'));
    const f = authFailure(error);
    throw f.kind === 'credentials' ? new AuthFailure(tx('Şifre güncellenemedi.'), 'other') : f;
  }
  recovery = false;
  emit();
}

export async function signOut(): Promise<void> {
  recovery = false;
  if (!supabase) return;
  await supabase.auth.signOut();
  emit();
}
