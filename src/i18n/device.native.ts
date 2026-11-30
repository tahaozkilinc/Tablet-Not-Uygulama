/** iOS ve Android: cihazin dil ayari. */
import { getLocales } from 'expo-localization';

export function deviceLanguage(): string {
  try {
    return getLocales()[0]?.languageCode ?? 'tr';
  } catch {
    return 'tr';
  }
}
