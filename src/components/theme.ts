/**
 * Sade, Apple tarzi renk ve yazi olculeri. Acik ve koyu tema desteklenir;
 * yazi sayfasi (kagit) her iki temada da beyaz kalir.
 */
import { Platform, useColorScheme } from 'react-native';

const light = {
  background: '#F2F2F7',
  surface: '#FFFFFF',
  surfaceAlt: '#F7F7FA',
  separator: 'rgba(60,60,67,0.18)',
  label: '#1C1C1E',
  secondary: '#6E6E73',
  tertiary: '#AEAEB2',
  accent: '#007AFF',
  accentSoft: 'rgba(0,122,255,0.12)',
  danger: '#FF3B30',
  success: '#34C759',
  warning: '#FF9500',
  fill: 'rgba(120,120,128,0.12)',
  paper: '#FFFFFF',
  shadow: 'rgba(0,0,0,0.08)',
};

const dark: typeof light = {
  background: '#000000',
  surface: '#1C1C1E',
  surfaceAlt: '#2C2C2E',
  separator: 'rgba(84,84,88,0.6)',
  label: '#FFFFFF',
  secondary: '#AEAEB2',
  tertiary: '#636366',
  accent: '#0A84FF',
  accentSoft: 'rgba(10,132,255,0.2)',
  danger: '#FF453A',
  success: '#30D158',
  warning: '#FF9F0A',
  fill: 'rgba(120,120,128,0.24)',
  paper: '#FFFFFF',
  shadow: 'rgba(0,0,0,0.5)',
};

export type Palette = typeof light;

export function useTheme(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const font = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
});

export const type = {
  largeTitle: { fontSize: 34, fontWeight: '700' as const, letterSpacing: 0.3 },
  title: { fontSize: 22, fontWeight: '700' as const },
  headline: { fontSize: 17, fontWeight: '600' as const },
  body: { fontSize: 17, fontWeight: '400' as const },
  callout: { fontSize: 16, fontWeight: '400' as const },
  subhead: { fontSize: 15, fontWeight: '400' as const },
  footnote: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '400' as const },
};

/** Kalem renkleri (sade bir set). */
export const PEN_COLORS = ['#1C1C1E', '#0A63D6', '#D62F2F', '#1F8A4C', '#8A4FD6'];
export const PEN_WIDTHS = [1.8, 2.6, 4];
