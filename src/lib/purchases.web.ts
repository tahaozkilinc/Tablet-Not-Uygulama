/** Web onizlemesi: magaza odemesi yoktur. */
import { tx } from '../i18n';
export interface PlanOption {
  id: string;
  title: string;
  price: string;
  period: string;
  pkg: unknown;
}

export const purchasesAvailable = () => false;
export async function initPurchases(_userId: string) {}
export async function resetPurchases() {}
export async function getPlanOptions(): Promise<PlanOption[]> {
  return [];
}
export async function buy(_o: PlanOption): Promise<boolean> {
  throw new Error(tx('Web sürümünde satın alma yok.'));
}
export async function restore() {}
export const manageSubscriptionsUrl = () => 'https://apps.apple.com/account/subscriptions';
