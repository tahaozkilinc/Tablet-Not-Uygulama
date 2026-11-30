/**
 * Hatt gorsel kimligi: murekkep ve kagit.
 * - Sicak kagit zemin, murekkep rengi yazi ve birincil dugmeler
 * - Tek vurgu rengi; varsayilan kiremit (hat sanatindaki kirmizi murekkep)
 * - Basliklarda serif (Fraunces), metinde sade grotesk (DM Sans)
 * - Ince kenarli kartlar, kucuk koseler; golgeler yok
 * Yazi sayfasi (kagit) her temada acik renk kalir.
 *
 * Renk temalari (Ayarlar > Gorunum): her biri acik ve koyu halde. Yazi
 * renkleri her temada zemine karsi en az 4.5:1 kontrast (WCAG AA).
 */
import { useColorScheme } from 'react-native';

import { type ThemeId, useThemePref } from '@/lib/themePref';

const light = {
  background: '#F5F2EB',
  surface: '#FFFEFB',
  surfaceAlt: '#EEEAE1',
  separator: 'rgba(40,33,22,0.12)',
  border: 'rgba(40,33,22,0.14)',
  /** Kalem rengi dugmelerinin ince kenari (koyu temada siyah renk de secilebilsin). */
  swatchRing: 'rgba(40,33,22,0.18)',
  label: '#1F1C17',
  secondary: '#6B655B',
  tertiary: '#736D61',
  accent: '#B8492A',
  accentSoft: 'rgba(184,73,42,0.10)',
  ink: '#1F1C17',
  onInk: '#FFFEFB',
  danger: '#B3261E',
  dangerSoft: 'rgba(179,38,30,0.08)',
  success: '#2A7549',
  warning: '#975A00',
  warningSoft: 'rgba(151,90,0,0.12)',
  fill: 'rgba(31,28,23,0.06)',
  paper: '#FFFEFB',
  shadow: 'rgba(0,0,0,0.06)',
};

const dark: typeof light = {
  background: '#15130F',
  surface: '#1F1C17',
  surfaceAlt: '#2A2620',
  separator: 'rgba(243,239,230,0.12)',
  border: 'rgba(243,239,230,0.16)',
  swatchRing: 'rgba(243,239,230,0.55)',
  label: '#F3EFE6',
  secondary: '#B2AA9C',
  tertiary: '#948D81',
  accent: '#E07A55',
  accentSoft: 'rgba(224,122,85,0.16)',
  ink: '#F3EFE6',
  onInk: '#15130F',
  danger: '#F2706A',
  dangerSoft: 'rgba(242,112,106,0.14)',
  success: '#5CB87F',
  warning: '#E0A040',
  warningSoft: 'rgba(224,160,64,0.16)',
  fill: 'rgba(243,239,230,0.08)',
  paper: '#FFFEFB',
  shadow: 'rgba(0,0,0,0.4)',
};

export type Palette = typeof light;
export type { ColorMode, ThemeId } from '@/lib/themePref';

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Temanin degistirdigi renkler: zemin, yuzey ve vurgu. Digerleri ortaktir. */
function variant(base: Palette, bg: string, surface: string, surfaceAlt: string, accent: string, soft: number): Palette {
  return { ...base, background: bg, surface, surfaceAlt, accent, accentSoft: rgba(accent, soft) };
}

export const THEMES: Record<ThemeId, { light: Palette; dark: Palette }> = {
  hatt: { light, dark },
  lacivert: {
    light: variant(light, '#F1F3F7', '#FFFFFF', '#E6EAF1', '#2D4F8E', 0.1),
    dark: variant(dark, '#10131A', '#1A1F29', '#242A36', '#8EAAE6', 0.16),
  },
  orman: {
    light: variant(light, '#F0F3EE', '#FFFFFE', '#E5EAE2', '#2E6A4C', 0.1),
    dark: variant(dark, '#0F1411', '#18201B', '#212B25', '#7CC79D', 0.16),
  },
  murdum: {
    light: variant(light, '#F6F1F3', '#FFFDFE', '#EEE5EA', '#7D3B6C', 0.1),
    dark: variant(dark, '#151013', '#211A1E', '#2C2228', '#D693C3', 0.16),
  },
  grafit: {
    light: variant(light, '#F3F3F1', '#FFFFFF', '#E8E8E5', '#45433F', 0.08),
    dark: variant(dark, '#121212', '#1C1C1C', '#262626', '#CFCBC4', 0.14),
  },
};

/** Gecerli tema: koyu mu? (Durum cubugu ve sistem dugmeleri icin.) */
export function useIsDark(): boolean {
  const { mode } = useThemePref();
  const system = useColorScheme();
  return mode === 'dark' || (mode === 'system' && system === 'dark');
}

export function useTheme(): Palette {
  const { id } = useThemePref();
  const isDark = useIsDark();
  return THEMES[id][isDark ? 'dark' : 'light'];
}

/** Yuklenen yazi tipi aileleri (src/app/_layout.tsx). */
export const fonts = {
  body: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
  display: 'Fraunces_600SemiBold',
  displayBold: 'Fraunces_700Bold',
};

/** Geriye donuk uyumluluk: TextInput gibi yerlerde varsayilan govde yazi tipi. */
export const font = fonts.body;

/** Kalinlik degerine gore dogru yazi tipi dosyasi (Android sahte kalinlik uretmez). */
export function bodyFamily(weight?: string | number): string {
  const w = String(weight ?? '400');
  if (w === 'bold' || w === '700' || w === '800' || w === '900') return fonts.bold;
  if (w === '600') return fonts.semibold;
  if (w === '500') return fonts.medium;
  return fonts.body;
}

export const type = {
  largeTitle: { fontSize: 30, fontFamily: fonts.display, letterSpacing: -0.3 },
  title: { fontSize: 22, fontFamily: fonts.display, letterSpacing: -0.2 },
  headline: { fontSize: 16, fontFamily: fonts.semibold },
  body: { fontSize: 16, fontFamily: fonts.body },
  callout: { fontSize: 15, fontFamily: fonts.body },
  subhead: { fontSize: 14, fontFamily: fonts.body },
  footnote: { fontSize: 13, fontFamily: fonts.body },
  caption: { fontSize: 12, fontFamily: fonts.body },
  /** Kucuk, aralikli bolum basliklari */
  overline: { fontSize: 11, fontFamily: fonts.semibold, letterSpacing: 1.1 },
};

/** Yazi sayfasi: her iki temada da sicak beyaz kagit. */
export const PAPER = {
  bg: '#FFFEFB',
  line: '#E9E3D6',
  grid: '#EFEAE0',
  margin: '#EDCBBE',
  muted: '#A59E92',
  /** Kagit ustundeki murekkep ve kucuk yazilar (koyu temada da kagit beyaz kalir). */
  ink: '#1F1C17',
  caption: '#736D61',
  hairline: '#DCD5C8',
  thumb: 'rgba(40,33,22,0.22)',
};

/** Kalem renkleri (sade bir set). */
export const PEN_COLORS = ['#1F1C17', '#1D4ED8', '#B8492A', '#2E7D4F', '#6D28D9'];
export const PEN_WIDTHS = [1.8, 2.6, 4];

export const radius = { sm: 6, md: 10, lg: 14 };
