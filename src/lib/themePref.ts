/**
 * Secili renk temasi ve acik / koyu / sistem tercihi (Ayarlar > Gorunum).
 * React Native'e bagli degildir: ayarlar yuklenince ve degisince burada
 * guncellenir, theme.ts buradan okur.
 */
import { useSyncExternalStore } from 'react';

export type ThemeId = 'hatt' | 'lacivert' | 'orman' | 'murdum' | 'grafit';
export type ColorMode = 'light' | 'dark' | 'system';
export const THEME_IDS: ThemeId[] = ['hatt', 'lacivert', 'orman', 'murdum', 'grafit'];

let pref: { id: ThemeId; mode: ColorMode } = { id: 'hatt', mode: 'light' };
const listeners = new Set<() => void>();

export function applyThemePref(id: ThemeId | undefined, mode: ColorMode | undefined): void {
  const next = { id: id && THEME_IDS.includes(id) ? id : 'hatt', mode: mode ?? 'light' } as const;
  if (next.id === pref.id && next.mode === pref.mode) return;
  pref = next;
  listeners.forEach((l) => l());
}

export function useThemePref(): { id: ThemeId; mode: ColorMode } {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pref,
    () => pref,
  );
}
