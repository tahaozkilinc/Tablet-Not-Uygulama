/**
 * Abonelik: 1 ay ucretsiz deneme, sonra ucretli "Kalem Pro".
 *
 * Kaynaklar:
 * - Deneme bitis tarihi: Supabase "profiles.trial_ends_at" (kayitta veritabani yazar).
 * - Abonelik: App Store / Google Play satin almalari RevenueCat uzerinden. Sunucu
 *   RevenueCat'e kendi gizli anahtariyla sorar (istemcinin soyledigine guvenmez)
 *   ve sonucu "profiles.pro_expires_at" alanina yazar.
 */
export { computeEntitlement, type Entitlement, type Plan, type ProfileBilling } from '../src/lib/entitlement';

/** RevenueCat /v1/subscribers yanitindan yetki bitis tarihini hesaplar. */
export interface RcSubscriber {
  subscriber?: {
    entitlements?: Record<
      string,
      { expires_date?: string | null; grace_period_expires_date?: string | null; product_identifier?: string; purchase_date?: string }
    >;
    subscriptions?: Record<string, { store?: string; is_sandbox?: boolean; expires_date?: string | null }>;
  };
}

export interface ProStatus {
  expiresAt: string | null;
  productId: string | null;
  store: string | null;
}

export function proStatusFrom(sub: RcSubscriber, entitlementId: string, allowSandbox: boolean): ProStatus {
  const ent = sub.subscriber?.entitlements?.[entitlementId];
  if (!ent) return { expiresAt: null, productId: null, store: null };
  const product = ent.product_identifier ?? null;
  const s = product ? sub.subscriber?.subscriptions?.[product] : undefined;
  if (s?.is_sandbox && !allowSandbox) return { expiresAt: null, productId: null, store: null };
  // Omur boyu satin alma: bitis tarihi yok -> uzak bir tarih
  if (ent.expires_date == null) return { expiresAt: '9999-12-31T00:00:00.000Z', productId: product, store: s?.store ?? null };
  const dates = [ent.expires_date, ent.grace_period_expires_date].filter(Boolean).map((d) => Date.parse(d as string));
  const max = Math.max(...dates.filter((d) => !Number.isNaN(d)));
  return { expiresAt: Number.isFinite(max) ? new Date(max).toISOString() : null, productId: product, store: s?.store ?? null };
}

/** Webhook olayindan yenilenmesi gereken kullanici kimliklerini toplar (aktarimlar dahil). */
export function userIdsFromEvent(event: Record<string, unknown>, isUuid: (v: unknown) => boolean): string[] {
  const ids = new Set<string>();
  const add = (v: unknown) => {
    if (isUuid(v)) ids.add((v as string).toLowerCase());
  };
  add(event.app_user_id);
  add(event.original_app_user_id);
  for (const k of ['aliases', 'transferred_from', 'transferred_to']) {
    const arr = event[k];
    if (Array.isArray(arr)) arr.slice(0, 20).forEach(add);
  }
  return [...ids].slice(0, 10);
}
