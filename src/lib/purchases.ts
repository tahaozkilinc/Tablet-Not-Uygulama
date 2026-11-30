/**
 * Uygulama ici abonelik (App Store / Google Play) - RevenueCat uzerinden.
 * Odeme bilgisi uygulamaya hic gelmez; Apple ve Google'in kendi odeme
 * ekranlari kullanilir. Satin alma sonrasi sunucu durumu RevenueCat'ten
 * dogrulayip hesaba yazar (istemcinin beyanina guvenilmez).
 */
import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL, type PurchasesPackage } from 'react-native-purchases';

import { config } from './config';
import { tx } from '../i18n';

let configuredFor: string | null = null;

function apiKey(): string {
  return Platform.OS === 'ios' ? config.revenueCatIosKey : config.revenueCatAndroidKey;
}

export function purchasesAvailable(): boolean {
  return !!apiKey();
}

/** Giris yapan kullaniciyla RevenueCat'i esler (app_user_id = hesap kimligi). */
export async function initPurchases(userId: string): Promise<void> {
  if (!purchasesAvailable()) return;
  if (configuredFor === null) {
    Purchases.setLogLevel(LOG_LEVEL.WARN);
    Purchases.configure({ apiKey: apiKey(), appUserID: userId });
    configuredFor = userId;
  } else if (configuredFor !== userId) {
    await Purchases.logIn(userId);
    configuredFor = userId;
  }
}

export async function resetPurchases(): Promise<void> {
  if (!configuredFor) return;
  try {
    await Purchases.logOut();
  } catch {
    // anonim kullanicida hata verebilir
  }
  configuredFor = null;
}

export interface PlanOption {
  id: string;
  title: string;
  price: string;
  period: string;
  pkg: PurchasesPackage;
}

export async function getPlanOptions(): Promise<PlanOption[]> {
  if (!purchasesAvailable()) return [];
  const offerings = await Purchases.getOfferings();
  const pkgs = offerings.current?.availablePackages ?? [];
  return pkgs.map((p) => ({
    id: p.identifier,
    title: p.packageType === 'ANNUAL' ? tx('Yıllık') : p.packageType === 'MONTHLY' ? tx('Aylık') : p.product.title,
    price: p.product.priceString,
    period: p.packageType === 'ANNUAL' ? tx('yıl') : p.packageType === 'MONTHLY' ? tx('ay') : '',
    pkg: p,
  }));
}

/** true: satin alindi, false: kullanici vazgecti. */
export async function buy(option: PlanOption): Promise<boolean> {
  try {
    await Purchases.purchasePackage(option.pkg);
    return true;
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) return false;
    throw new Error(tx('Satın alma tamamlanamadı. Ödemeniz alınmadıysa tekrar deneyebilirsiniz.'));
  }
}

export async function restore(): Promise<void> {
  if (!purchasesAvailable()) return;
  await Purchases.restorePurchases();
}

export function manageSubscriptionsUrl(): string {
  return Platform.OS === 'ios'
    ? 'https://apps.apple.com/account/subscriptions'
    : 'https://play.google.com/store/account/subscriptions?package=com.hattnotes.app';
}
