/**
 * Supabase ve RevenueCat ile sunucu tarafi baglanti (yalnizca sunucuda calisir).
 * service_role anahtari RLS'i atlar; bu yuzden SADECE sunucu ortam
 * degiskeninde durur, uygulamaya asla konmaz. Kimlikler sorguya eklenmeden
 * once UUID bicimi zorunlu kilinir.
 */
import { isUuid } from './auth';
import type { ProfileBilling, ProStatus, RcSubscriber } from './billing';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

function assertUuid(uid: string) {
  if (!isUuid(uid)) throw new Error('invalid uid');
}

export function supabaseAdmin(url: string, serviceKey: string, fetchImpl: Fetch = fetch) {
  const base = url.replace(/\/$/, '');
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };
  return {
    async get(uid: string): Promise<ProfileBilling | null> {
      assertUuid(uid);
      const r = await fetchImpl(`${base}/rest/v1/profiles?id=eq.${uid}&select=trial_ends_at,pro_expires_at`, { headers });
      if (!r.ok) throw new Error(`profiles ${r.status}`);
      const rows = (await r.json()) as ProfileBilling[];
      return rows[0] ?? null;
    },
    async setPro(uid: string, s: ProStatus): Promise<void> {
      assertUuid(uid);
      const r = await fetchImpl(`${base}/rest/v1/profiles?id=eq.${uid}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({ pro_expires_at: s.expiresAt, pro_product_id: s.productId, pro_store: s.store }),
      });
      if (!r.ok) throw new Error(`profiles patch ${r.status}`);
    },
    async deleteUser(uid: string): Promise<void> {
      assertUuid(uid);
      const r = await fetchImpl(`${base}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
      if (!r.ok && r.status !== 404) throw new Error(`delete user ${r.status}`);
    },
  };
}

export function revenueCat(secretKey: string, fetchImpl: Fetch = fetch) {
  return {
    async subscriber(uid: string): Promise<RcSubscriber> {
      assertUuid(uid);
      const r = await fetchImpl(`https://api.revenuecat.com/v1/subscribers/${uid}`, {
        headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' },
      });
      if (!r.ok) throw new Error(`revenuecat ${r.status}`);
      return (await r.json()) as RcSubscriber;
    },
  };
}

/** Kalici gunluk kullanim sayaci: veritabanindaki bump_ai_usage() ile atomik artirir. */
export function usageCounter(url: string, serviceKey: string, fetchImpl: Fetch = fetch) {
  const base = url.replace(/\/$/, '');
  return async (uid: string, kind: 'analyze' | 'answer', limit: number): Promise<boolean> => {
    assertUuid(uid);
    const r = await fetchImpl(`${base}/rest/v1/rpc/bump_ai_usage`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: uid, p_kind: kind, p_limit: limit }),
    });
    if (!r.ok) throw new Error(`usage ${r.status}`);
    return (await r.json()) === true;
  };
}

/** Misafir sayaci: bump_guest_usage() ile omur boyu hak ve gunluk toplam tavan. */
export function guestCounter(url: string, serviceKey: string, fetchImpl: Fetch = fetch) {
  const base = url.replace(/\/$/, '');
  return async (uid: string, kind: 'analyze' | 'answer', limit: number, globalLimit: number, delta: 1 | -1 = 1): Promise<'ok' | 'user_limit' | 'global_limit'> => {
    assertUuid(uid);
    const r = await fetchImpl(`${base}/rest/v1/rpc/bump_guest_usage`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: uid, p_kind: kind, p_limit: limit, p_global: globalLimit, p_delta: delta }),
    });
    if (!r.ok) throw new Error(`guest usage ${r.status}`);
    const v = (await r.json()) as string;
    return v === 'user_limit' || v === 'global_limit' ? v : 'ok';
  };
}
