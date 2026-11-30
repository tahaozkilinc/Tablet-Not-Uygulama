/**
 * Hesap: profil, abonelik durumu, sunucu islemleri (abonelik yenileme, hesap
 * silme) ve cihazdaki verileri temizleme.
 */
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { accessToken, getSession, signOut, supabase } from './auth';
import { accountsEnabled, config, serverEnabled } from './config';
import { computeEntitlement, type Entitlement } from './entitlement';
import { clearKv } from './kv';
import { deleteNote, listNotes } from './notes';
import { resetPurchases } from './purchases';
import { SECRET_KEYS, setMcpToken, getSettings } from './settings';
import { setSecret } from './secrets';
import { tx } from '../i18n';

export interface Profile {
  id: string;
  email: string | null;
  fullName: string;
  provider: string;
  ent: Entitlement;
}

let profile: Profile | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useProfile(): Profile | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => profile,
  );
}

export function getProfile(): Profile | null {
  return profile;
}

/**
 * Yapay zeka ozellikleri kullanilabilir mi? Ucretsiz plan da okuma ve
 * arastirma yapar (Gemini); hesap modunda yalnizca oturum gerekir.
 */
export function featuresActive(): boolean {
  if (!accountsEnabled) return true;
  return !!profile;
}

/** Pro plan mi? (Gosterim icin; hangi modelin kullanilacagina sunucu karar verir.) */
export function isPro(): boolean {
  return !!profile && profile.ent.plan === 'pro';
}

export async function loadProfile(): Promise<Profile | null> {
  const session = getSession();
  if (!supabase || !session) {
    profile = null;
    emit();
    return null;
  }
  const { data, error } = await supabase
    .from('profiles')
    .select('full_name, trial_ends_at, pro_expires_at')
    .eq('id', session.user.id)
    .maybeSingle();
  if (error) throw new Error(tx('Profil alınamadı.'));
  const meta = session.user.user_metadata ?? {};
  profile = {
    id: session.user.id,
    email: session.user.email ?? null,
    fullName: (data?.full_name as string | null) ?? (meta.full_name as string | undefined) ?? (meta.name as string | undefined) ?? '',
    provider: (session.user.app_metadata?.provider as string | undefined) ?? '',
    ent: computeEntitlement(data ? { trial_ends_at: data.trial_ends_at as string, pro_expires_at: data.pro_expires_at as string | null } : null),
  };
  emit();
  return profile;
}

export async function updateName(name: string): Promise<void> {
  const session = getSession();
  if (!supabase || !session) return;
  const clean = name.trim().slice(0, 100);
  const { error } = await supabase.from('profiles').update({ full_name: clean }).eq('id', session.user.id);
  if (error) throw new Error(tx('Ad kaydedilemedi.'));
  if (profile) {
    profile = { ...profile, fullName: clean };
    emit();
  }
}

async function api(path: string, method: 'GET' | 'POST' | 'DELETE'): Promise<Response> {
  if (!serverEnabled) throw new Error(tx('Bu işlem için Hatt sunucusu gerekiyor ve henüz kurulmadı.'));
  const token = await accessToken();
  if (!token) throw new Error(tx('Oturum bulunamadı. Lütfen yeniden giriş yapın.'));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    return await fetch(config.apiUrl.replace(/\/$/, '') + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new Error(tx('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.'));
  } finally {
    clearTimeout(timer);
  }
}

/** Satin alma / geri yukleme sonrasi: sunucu RevenueCat'ten dogrular, hesap guncellenir. */
export async function refreshSubscription(): Promise<void> {
  const r = await api('/v1/subscription/refresh', 'POST');
  if (!r.ok && r.status !== 503) throw new Error(tx('Abonelik durumu güncellenemedi.'));
  await loadProfile();
}

/** Bu cihazdaki tum Hatt verilerini siler (notlar, ayarlar, anahtarlar, hatirlatmalar). */
export async function wipeLocalData(): Promise<void> {
  for (const m of await listNotes()) await deleteNote(m.id);
  for (const m of getSettings().mcpServers) await setMcpToken(m.id, '');
  for (const k of Object.values(SECRET_KEYS)) await setSecret(k, '');
  if (Platform.OS !== 'web') await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await clearKv();
}

/** Hesabi kalici olarak siler (App Store ve Google Play kurali). */
/**
 * Hesabi kalici olarak siler. Hatt sunucusu varsa o siler; yoksa Supabase'deki
 * delete_my_account() fonksiyonu yalnizca oturumun sahibini siler.
 */
export async function deleteAccount(): Promise<void> {
  if (serverEnabled) {
    const r = await api('/v1/account', 'DELETE');
    if (!r.ok) throw new Error(tx('Hesap silinemedi. Lütfen tekrar deneyin.'));
  } else {
    if (!supabase) throw new Error(tx('Hesap sistemi yapılandırılmamış.'));
    const { error } = await supabase.rpc('delete_my_account');
    if (error) throw new Error(tx('Hesap silinemedi. Lütfen tekrar deneyin.'));
  }
  await wipeLocalData();
  await resetPurchases();
  await signOut();
  profile = null;
  emit();
}

export async function logout(wipe: boolean): Promise<void> {
  if (wipe) await wipeLocalData();
  await resetPurchases();
  await signOut();
  profile = null;
  emit();
}
