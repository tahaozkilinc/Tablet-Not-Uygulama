/** iOS ve Android: cihazin dil ayari. */
import { getLocales } from 'expo-localization';

export function deviceLanguage(): string {
  try {
    return getLocales()[0]?.languageCode ?? 'tr';
  } catch {
    return 'tr';
  }
}

/** Cihazin bolgesi (ulke kodu, ornegin TR). */
export function deviceRegion(): string {
  try {
    return (getLocales()[0]?.regionCode ?? '').toUpperCase();
  } catch {
    return '';
  }
}
