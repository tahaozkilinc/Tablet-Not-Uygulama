/**
 * Hesap: profil, abonelik durumu, sunucu islemleri (abonelik yenileme, hesap
 * silme) ve cihazdaki verileri temizleme.
 */
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { accessToken, getSession, setLoginIntent, signOut, supabase } from './auth';
import { confirm } from './confirm';
import { accountsEnabled, config, GUEST_QUESTIONS, serverEnabled } from './config';
import { computeEntitlement, type Entitlement } from './entitlement';
import { addOwnInterests } from './interests';
import { clearKv, getJson, removeKey, setJson } from './kv';
import { removeAccountNotes, suspendSync } from './noteSync';
import { deleteNote, listNotes } from './notes';
import { purchasesAvailable, resetPurchases } from './purchases';
import { getSettings, type ProviderId, SECRET_KEYS, type Settings, setApiKey, setMcpToken, updateSettings } from './settings';
import { setSecret } from './secrets';
import { tx } from '../i18n';

export interface Profile {
  id: string;
  email: string | null;
  fullName: string;
  provider: string;
  ent: Entitlement;
  /** Misafir (uye olmadan deneme). */
  guest: boolean;
  /** Misafirin kalan soru hakki (misafir degilse null). */
  guestLeft: number | null;
  /** Kullaniciyi getiren referans kodu (yoksa null). */
  referralCode: string | null;
}

let profile: Profile | null = null;
/** Yapay zeka secimi ve anahtarlari hesaptan bu cihaza en son hangi kullanici icin getirildi. */
let syncedFor: string | null = null;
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
  let { data, error } = await supabase
    .from('profiles')
    .select('full_name, trial_ends_at, pro_expires_at, ai_own, ai_provider, referral_code')
    .eq('id', session.user.id)
    .maybeSingle();
  // referral_code sutunu, ilgili veritabani gocu (migration) henuz uygulanmadiysa
  // bulunmayabilir. O durumda profil yuklemesi kirilmasin diye bu alansiz tekrar denenir.
  if (error) {
    ({ data, error } = await supabase
      .from('profiles')
      .select('full_name, trial_ends_at, pro_expires_at, ai_own, ai_provider')
      .eq('id', session.user.id)
      .maybeSingle());
  }
  if (error) throw new Error(tx('Profil alınamadı.'));
  // Bu cihazda bu hesapla ilk kez: kullanicinin yapay zeka secimi ve anahtarlari hesaptan gelir.
  if (syncedFor !== session.user.id) {
    syncedFor = session.user.id;
    await applyAccountAi(data as { ai_own?: boolean; ai_provider?: string } | null).catch(() => {
      syncedFor = null;
    });
  }
  const meta = session.user.user_metadata ?? {};
  const guest = session.user.is_anonymous === true;
  const fullName = (data?.full_name as string | null) ?? (meta.full_name as string | undefined) ?? (meta.name as string | undefined) ?? '';
  profile = {
    guest,
    guestLeft: guest ? await guestQuestionsLeft() : null,
    id: session.user.id,
    email: session.user.email ?? null,
    fullName,
    provider: (session.user.app_metadata?.provider as string | undefined) ?? '',
    referralCode: (data?.referral_code as string | null | undefined) ?? null,
    ent: computeEntitlement(data ? { trial_ends_at: data.trial_ends_at as string, pro_expires_at: data.pro_expires_at as string | null } : null),
  };
  emit();
  // Unvan, sirket ve ad: hesaptaki bilgiler bu cihaza alinir (baska cihazda degistiyse).
  if (!guest) {
    lastProfileRefresh = Date.now();
    void syncProfileDetails(fullName).catch(() => {});
  }
  return profile;
}

// ---------------------------------------------------------------- misafir

/** Misafirin kalan soru hakki (sunucunun tuttugu sayactan). */
async function guestQuestionsLeft(): Promise<number> {
  if (!supabase) return GUEST_QUESTIONS;
  const { data } = await supabase.from('guest_usage').select('count').eq('kind', 'answer').maybeSingle();
  return Math.max(0, GUEST_QUESTIONS - ((data?.count as number | undefined) ?? 0));
}

/** Bir soru cevaplaninca ya da hak bitince misafirin kalan hakkini yeniler. */
export async function refreshGuestUsage(): Promise<void> {
  if (!profile?.guest) return;
  profile = { ...profile, guestLeft: await guestQuestionsLeft() };
  emit();
}

/** Misafir "uye ol" dediginde: misafir oturumu kapanir, giris ekrani uyelik adimiyla acilir. Notlar cihazda kalir. */
export async function becomeMember(): Promise<void> {
  setLoginIntent('signup');
  await logout(false);
}

let guestPromptShown = false;
/** Misafirin hakki bitince bir kez sorar: ucretsiz uye olmak ister mi? */
export async function promptGuestSignup(): Promise<void> {
  if (guestPromptShown || !profile?.guest) return;
  guestPromptShown = true;
  const ok = await confirm(
    tx('Misafir deneme hakkınız doldu'),
    tx('Notlarınız bu cihazda kalır. Ücretsiz üye olarak sorularınızı sormaya devam edebilirsiniz.'),
    tx('Ücretsiz üye ol'),
    false,
  );
  if (ok) await becomeMember();
  else guestPromptShown = false;
}

let proPromptShown = false;
/**
 * Ucretsiz uyenin gunluk hakki dolunca bir kez nazikce Hatt Pro'yu onerir.
 * Yalnizca ucretsiz (misafir olmayan) uyeye ve satin alma acikken gosterilir;
 * Pro kullanici ya da satin alma kapaliysa hic cikmaz. Reddederse tekrar
 * cikabilir (hak her gun yenilenir), ama ayni oturumda ust uste sorulmaz.
 */
export async function promptPro(): Promise<void> {
  if (proPromptShown) return;
  if (!profile || profile.guest || profile.ent.plan === 'pro') return;
  if (!purchasesAvailable()) return;
  proPromptShown = true;
  const ok = await confirm(
    tx('Bugünün ücretsiz hakkı doldu'),
    tx('Hatt Pro ile sınırsız okuma ve soruya geçebilirsiniz. Ücretsiz hakkınız yarın yenilenir.'),
    tx("Hatt Pro'ya geç"),
    false,
    tx('Belki sonra'),
  );
  proPromptShown = false;
  if (ok) {
    const { router } = await import('expo-router');
    router.push('/paywall');
  }
}

export async function updateName(name: string): Promise<void> {
  const session = getSession();
  if (!supabase || !session) return;
  const clean = name.trim().slice(0, 100);
  const { error } = await supabase.from('profiles').update({ full_name: clean }).eq('id', session.user.id);
  if (error) throw new Error(tx('Ad kaydedilemedi.'));
  await updateSettings({ profile: { ...getSettings().profile, name: clean } });
  if (profile) {
    profile = { ...profile, fullName: clean };
    emit();
  }
}

// ---------------------------------------------------------------- profil bilgileri
//
// Uye girisi varken profil bilgileri hesapla birlikte saklanir ve ayni hesapla girilen
// her cihazda ayni gorunur: ad hesabin profilinde (profiles.full_name), unvan, sirket,
// ilgi alanlari ve "hakkinda" hesabin kullanici bilgilerinde (user_metadata.hatt_profile; yalnizca
// hesap sahibi okur ve degistirir, yetki icin kullanilmaz). Misafirde ve giris
// yapilmamisken yalnizca bu cihazda kalir.

type ProfileDetails = Settings['profile'];
/** Bu cihazda degisen, hesaba henuz gonderilemeyen profil bilgisi var mi. */
const PROFILE_PENDING = 'profile:pending:v1';
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

function memberSession() {
  const s = getSession();
  return s && !s.user.is_anonymous ? s : null;
}

let profileTimer: ReturnType<typeof setTimeout> | null = null;

/** Profil bilgisini bu cihaza kaydeder; uye girisi varsa kisa bir sure sonra hesaba da. */
export function saveProfileDetails(patch: Partial<ProfileDetails>): void {
  void updateSettings({ profile: { ...getSettings().profile, ...patch } });
  if (!supabase || !memberSession()) return;
  void setJson(PROFILE_PENDING, true).catch(() => {});
  if (profileTimer) clearTimeout(profileTimer);
  profileTimer = setTimeout(() => {
    profileTimer = null;
    void pushProfileDetails().catch(() => {});
  }, 1500);
}

async function pushProfileDetails(): Promise<void> {
  const session = memberSession();
  if (!supabase || !session) return;
  const p = getSettings().profile;
  const name = clip(p.name, 100);
  if (name && name !== (profile?.fullName ?? '')) {
    const { error } = await supabase.from('profiles').update({ full_name: name }).eq('id', session.user.id);
    if (error) throw new Error(error.message);
    if (profile) {
      profile = { ...profile, fullName: name };
      emit();
    }
  }
  const { error } = await supabase.auth.updateUser({
    data: {
      hatt_profile: { role: clip(p.role, 100), company: clip(p.company, 100), about: clip(p.about, 500), interests: addOwnInterests([], p.interests) },
    },
  });
  if (error) throw new Error(error.message);
  await removeKey(PROFILE_PENDING);
}

/** Hesaptaki profil bilgilerini bu cihaza alir; bu cihazda gonderilmemis degisiklik varsa once onu gonderir. */
async function syncProfileDetails(fullName: string): Promise<void> {
  if (!supabase || !memberSession()) return;
  if (await getJson<boolean>(PROFILE_PENDING, false)) return pushProfileDetails();
  // Baska cihazda yapilan degisiklik icin guncel bilgi sunucudan alinir.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return;
  const raw = data.user.user_metadata?.hatt_profile as Record<string, unknown> | undefined;
  const cur = getSettings().profile;
  if (!raw || typeof raw !== 'object') {
    // Hesapta henuz yok (ilk kez): bu cihazdaki bilgiler hesaba alinir.
    if (fullName && fullName !== cur.name) await updateSettings({ profile: { ...cur, name: fullName } });
    if (cur.role || cur.company || cur.about || cur.interests.length || (!fullName && cur.name)) await pushProfileDetails();
    return;
  }
  const next: ProfileDetails = {
    name: fullName || cur.name,
    role: clip(raw.role, 100),
    company: clip(raw.company, 100),
    about: clip(raw.about, 500),
    // Eski surumler ilgi alanlarini yazmaz; hesapta yoksa bu cihazdakiler kalir.
    interests: Array.isArray(raw.interests) ? addOwnInterests([], raw.interests) : cur.interests,
  };
  const changed =
    next.name !== cur.name ||
    next.role !== cur.role ||
    next.company !== cur.company ||
    next.about !== cur.about ||
    next.interests.join('\n') !== cur.interests.join('\n');
  if (changed) {
    await updateSettings({ profile: next });
  }
  if (!fullName && cur.name) await pushProfileDetails();
}

/** Uye cikis yaparken: hesaptaki profil bilgileri bu cihazdan kaldirilir (gonderilemediyse kalir). */
async function forgetProfileDetails(): Promise<void> {
  if (!memberSession()) return;
  if (profileTimer) clearTimeout(profileTimer);
  profileTimer = null;
  if (await getJson<boolean>(PROFILE_PENDING, false)) await pushProfileDetails().catch(() => {});
  if (await getJson<boolean>(PROFILE_PENDING, false)) return;
  await updateSettings({ profile: { name: '', role: '', company: '', about: '', interests: [] } });
}

let lastProfileRefresh = 0;
/** Uygulama one gelince: baska cihazda degisen profil bilgileri (en fazla 5 dakikada bir). */
export function refreshProfileDetails(): void {
  if (!profile || profile.guest || Date.now() - lastProfileRefresh < 5 * 60_000) return;
  lastProfileRefresh = Date.now();
  void syncProfileDetails(profile.fullName).catch(() => {});
}

// ---------------------------------------------------------------- kullanicinin kendi anahtarlari
//
// Her kullanici kendi Gemini / Claude / ChatGPT anahtarini girer. Anahtar
// hesaba sifreli kaydedilir (Supabase Vault; yalnizca oturum sahibi okuyabilir)
// ve bu cihazin guvenli deposunda da tutulur. Cikis yapinca cihazdan silinir;
// boylece ayni cihazi kullanan baska biri onu goremez.

const OWN_PROVIDERS = ['gemini', 'claude', 'openai'] as const;
type OwnProvider = (typeof OWN_PROVIDERS)[number];
const isOwnProvider = (p: unknown): p is OwnProvider => typeof p === 'string' && (OWN_PROVIDERS as readonly string[]).includes(p);

async function applyAccountAi(row: { ai_own?: boolean; ai_provider?: string } | null): Promise<void> {
  if (!supabase) return;
  const { data, error } = await supabase.rpc('get_ai_keys');
  if (error) throw error;
  const keys = new Map(((data ?? []) as { provider: string; api_key: string }[]).map((r) => [r.provider, r.api_key]));
  for (const p of OWN_PROVIDERS) await setApiKey(p, keys.get(p) ?? '');
  const s = getSettings();
  const provider = isOwnProvider(row?.ai_provider) ? row.ai_provider : 'gemini';
  const useOwnAi = !!row?.ai_own;
  if (s.useOwnAi !== useOwnAi || (s.provider !== provider && s.provider !== 'server')) {
    await updateSettings({ useOwnAi, ...(s.provider === 'server' ? {} : { provider }) });
  }
}

/** Anahtari bu cihaza ve (giris yapildiysa) hesaba sifreli olarak kaydeder. Bos deger siler. */
export async function saveAiKey(provider: ProviderId, key: string): Promise<void> {
  await setApiKey(provider, key);
  const session = getSession();
  if (!supabase || !session || !isOwnProvider(provider)) return;
  const { error } = await supabase.rpc('set_ai_key', { p_provider: provider, p_key: key });
  if (error) throw new Error(tx('Anahtar bu cihaza kaydedildi ama hesabınıza kaydedilemedi. İnternet bağlantınızı kontrol edip tekrar kaydedin.'));
}

/** "Hatt'in yapay zekasi" / "Kendi anahtarim" ve saglayici secimi; hesapla birlikte saklanir. */
export async function setAiPreference(patch: { useOwnAi?: boolean; provider?: ProviderId }): Promise<void> {
  await updateSettings(patch);
  const session = getSession();
  if (!supabase || !session) return;
  const row: { ai_own?: boolean; ai_provider?: OwnProvider } = {};
  if (patch.useOwnAi !== undefined) row.ai_own = patch.useOwnAi;
  if (isOwnProvider(patch.provider)) row.ai_provider = patch.provider;
  if (Object.keys(row).length) await supabase.from('profiles').update(row).eq('id', session.user.id);
}

/** Cikista: anahtarlar ve secim bu cihazdan kaldirilir (hesapta kalir). */
async function forgetAccountAi(): Promise<void> {
  for (const p of OWN_PROVIDERS) await setApiKey(p, '');
  await updateSettings({ useOwnAi: false, ...(getSettings().provider === 'server' ? {} : { provider: 'gemini' as const }) });
  syncedFor = null;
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
  // Notlar yalnizca bu cihazdan silinir; hesaptaki notlar ve diger cihazlar etkilenmez.
  await suspendSync();
  for (const m of await listNotes()) await deleteNote(m.id, { localOnly: true });
  for (const m of getSettings().mcpServers) await setMcpToken(m.id, '');
  for (const k of Object.values(SECRET_KEYS)) await setSecret(k, '');
  if (Platform.OS !== 'web') await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await clearKv();
}

/**
 * Hesap uygulamanin icinden silinmez (urun karari). Silme talebi web
 * sayfasindan gelir; hesap Supabase panelinden (Authentication > Users)
 * silinir. Anahtarlar ve sayaclar silme tetikleyicileriyle kendiliginden gider.
 */
export async function logout(wipe: boolean): Promise<{ keptNotes: number }> {
  let keptNotes = 0;
  if (wipe) await wipeLocalData();
  else {
    // Hesapta saklanan notlar ve profil bilgileri bu cihazdan kaldirilir (gonderilemeyenler kalir).
    keptNotes = await removeAccountNotes().catch(() => 0);
    await forgetProfileDetails().catch(() => {});
    await forgetAccountAi();
  }
  await resetPurchases();
  await signOut();
  profile = null;
  emit();
  return { keptNotes };
}
