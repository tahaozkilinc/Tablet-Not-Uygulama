/**
 * Misafir (uye olmadan deneyen) kullanicinin acamayacagi ekranlar: ayarlar,
 * profil, takvim, kalibrasyon, abonelik. Misafir yalnizca tek bir notta birkac
 * soru sorarak sistemi tanir; bu ekranlara adresle gelse de notlara doner.
 */
import { Redirect } from 'expo-router';
import type { ComponentType } from 'react';

import { useIsGuest } from '@/lib/auth';

export function membersOnly<P extends object>(Screen: ComponentType<P>): ComponentType<P> {
  return function MembersOnly(props: P) {
    if (useIsGuest()) return <Redirect href="/" />;
    return <Screen {...props} />;
  };
}
