/**
 * Gizlilik politikasi ve kullanim kosullari: uygulamanin icinde tarayici
 * penceresinde acilir (web'de yeni sekmede). Sayfa uygulamanin diline gore
 * Turkce ya da Ingilizce bolumune kayar.
 */
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';

import { getLang } from '../i18n';
import { config } from './config';

export function legalUrl(kind: 'privacy' | 'terms'): string {
  const base = kind === 'privacy' ? config.privacyUrl : config.termsUrl;
  return getLang() === 'en' && !base.includes('#') ? `${base}#en` : base;
}

export function openLegal(kind: 'privacy' | 'terms'): void {
  const url = legalUrl(kind);
  if (Platform.OS === 'web') {
    window.open(url, '_blank', 'noopener');
    return;
  }
  void WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
}
