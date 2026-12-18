/**
 * Plan hesabi (uygulama ve sunucu ayni kodu kullanir).
 *
 * - Ucretsiz: suresiz. Notlari Google Gemini (ucretsiz model) okur.
 * - Hatt Pro: ucretli abonelik. Daha guclu yapay zeka ya da kendi yapay
 *   zekaniz; notlar yapay zeka egitiminde kullanilmaz.
 *
 * Uygulamadaki hesap yalnizca gosterim icindir; hangi modelin kullanilacagina
 * her zaman sunucu karar verir.
 */
export interface ProfileBilling {
  /** Eski surumlerden kalma deneme tarihi; artik plan hesabinda kullanilmaz. */
  trial_ends_at?: string | null;
  pro_expires_at: string | null;
}

export type Plan = 'free' | 'pro';

export interface Entitlement {
  plan: Plan;
  /** Pro abonelik bitis tarihi */
  proExpiresAt: string | null;
  /** Pro bitimine kalan tam gun (ucretsizde 0) */
  daysLeft: number;
}

const DAY = 86_400_000;

export function computeEntitlement(p: ProfileBilling | null, now = Date.now()): Entitlement {
  const pro = p?.pro_expires_at ? Date.parse(p.pro_expires_at) : NaN;
  if (!Number.isNaN(pro) && pro > now) {
    return { plan: 'pro', proExpiresAt: p!.pro_expires_at, daysLeft: Math.ceil((pro - now) / DAY) };
  }
  return { plan: 'free', proExpiresAt: p?.pro_expires_at ?? null, daysLeft: 0 };
}
