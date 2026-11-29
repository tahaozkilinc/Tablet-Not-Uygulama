/**
 * Hesap ve oturum: Supabase Auth.
 *
 * - Google ve Microsoft (Outlook / Office 365): sistem tarayicisinda OAuth +
 *   PKCE. Uygulama sifreyi hic gormez; donen kod yalnizca beklenen
 *   kalem://auth/callback adresinden kabul edilir.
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
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { parseAuthCallback } from './authCallback';
import { accountsEnabled, config } from './config';
import { sessionStorage } from './sessionStorage';

export type OAuthProvider = 'google' | 'azure' | 'apple';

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
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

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

export function useSession(): { session: Session | null; ready: boolean } {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((x) => x + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return { session: current, ready };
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

const redirectTo = () => Linking.createURL('auth/callback');

/** Google, Microsoft ya da (Android'de) Apple ile tarayici uzerinden giris. */
export async function signInWithProvider(provider: OAuthProvider): Promise<void> {
  if (!supabase) throw new Error('Hesap sistemi yapılandırılmamış.');
  const to = redirectTo();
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
  if (error || !data.url) throw new Error('Giriş başlatılamadı.');
  if (!data.url.startsWith(config.supabaseUrl)) throw new Error('Beklenmeyen giriş adresi.');
  const res = await WebBrowser.openAuthSessionAsync(data.url, to);
  if (res.type !== 'success') throw new AuthCancelled('İptal edildi.');
  const code = parseAuthCallback(res.url, to);
  const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
  if (exErr) throw new Error('Giriş tamamlanamadı. Lütfen tekrar deneyin.');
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
  if (!supabase) throw new Error('Hesap sistemi yapılandırılmamış.');
  const rawNonce = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let cred: AppleAuthentication.AppleAuthenticationCredential;
  try {
    cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashedNonce,
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new AuthCancelled('İptal edildi.');
    throw new Error('Apple ile giriş başarısız.');
  }
  if (!cred.identityToken) throw new Error('Apple kimlik bilgisi alınamadı.');
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken, nonce: rawNonce });
  if (error) throw new Error('Apple ile giriş tamamlanamadı.');
  // Apple adi yalnizca ilk giriste verir; profile yaz.
  const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ').trim();
  if (name && data.user) {
    await supabase.from('profiles').update({ full_name: name.slice(0, 100) }).eq('id', data.user.id);
  }
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}
