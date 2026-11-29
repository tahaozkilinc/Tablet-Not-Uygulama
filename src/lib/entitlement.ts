/**
 * Abonelik durumu hesabi (uygulama ve sunucu ayni kodu kullanir).
 * 1 ay ucretsiz deneme, sonra ucretli "Kalem Pro". Uygulamadaki hesap yalnizca
 * gosterim icindir; ucretli ozelliklere erisimi her zaman sunucu denetler.
 */
export interface ProfileBilling {
  trial_ends_at: string | null;
  pro_expires_at: string | null;
}

export type Plan = 'trial' | 'pro' | 'expired';

export interface Entitlement {
  active: boolean;
  plan: Plan;
  trialEndsAt: string | null;
  proExpiresAt: string | null;
  /** Deneme ya da abonelik bitimine kalan tam gun */
  daysLeft: number;
}

const DAY = 86_400_000;

export function computeEntitlement(p: ProfileBilling | null, now = Date.now()): Entitlement {
  const trial = p?.trial_ends_at ? Date.parse(p.trial_ends_at) : NaN;
  const pro = p?.pro_expires_at ? Date.parse(p.pro_expires_at) : NaN;
  if (!Number.isNaN(pro) && pro > now) {
    return { active: true, plan: 'pro', trialEndsAt: p!.trial_ends_at, proExpiresAt: p!.pro_expires_at, daysLeft: Math.ceil((pro - now) / DAY) };
  }
  if (!Number.isNaN(trial) && trial > now) {
    return { active: true, plan: 'trial', trialEndsAt: p!.trial_ends_at, proExpiresAt: p?.pro_expires_at ?? null, daysLeft: Math.ceil((trial - now) / DAY) };
  }
  return { active: false, plan: 'expired', trialEndsAt: p?.trial_ends_at ?? null, proExpiresAt: p?.pro_expires_at ?? null, daysLeft: 0 };
}
