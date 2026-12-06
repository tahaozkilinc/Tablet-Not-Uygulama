/**
 * Gizlilik politikasi ve kullanim kosullari: uygulamanin icinde tarayici
 * penceresinde acilir (web'de yeni sekmede). Sayfa uygulamanin diline gore
 * Turkce ya da Ingilizce bolumune kayar.
 */
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';

import { getLang } from '../i18n';
import { config } from './config';

type LegalPage = 'privacy' | 'terms' | 'delete-account';

/** Hesap silme talebi sayfasi (Google Play uygulamanin icinden de ulasilabilmesini ister). */
function siteUrl(): string {
  return config.privacyUrl.replace(/\/legal\/privacy\.html.*$/, '');
}

export function legalUrl(kind: LegalPage): string {
  // Web'de sayfalar uygulamayla ayni sitededir: hangi adresten acildiysa oradan.
  const base =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? `${window.location.origin}${process.env.EXPO_BASE_URL ?? ''}/legal/${kind}.html`
      : kind === 'privacy'
        ? config.privacyUrl
        : kind === 'terms'
          ? config.termsUrl
          : `${siteUrl()}/legal/delete-account.html`;
  return getLang() === 'en' && !base.includes('#') ? `${base}#en` : base;
}

export function openLegal(kind: LegalPage): void {
  const url = legalUrl(kind);
  if (Platform.OS === 'web') {
    window.open(url, '_blank', 'noopener');
    return;
  }
  void WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
}
