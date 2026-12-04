/**
 * Dil destegi: Turkce ve Ingilizce.
 *
 * Metinler kodda Turkce yazilir ve tx() ile cagrilir: tx('Yeni not'). Ingilizce
 * karsiliklari en.ts sozlugundedir; karsiligi olmayan metin Turkce kalir
 * (testler sozlugun eksiksiz oldugunu denetler).
 *
 * Degiskenler sirayla {0}, {1} ... ile yazilir: tx('{0} soru', n). Ingilizcede
 * tekil/cogul gerekirse sozlukte "tekil|cogul" yazilir; ilk sayi 1 ise tekil
 * secilir ("{0} question|{0} questions").
 *
 * Dil: kullanicinin secimi (Ayarlar > Sistem ayarlari > Dil) ya da cihazin
 * dili (Turkce degilse Ingilizce). Dil degisince her ekranin icerigi yeniden
 * (_layout.tsx agaci dil anahtariyla yeniden kurar).
 */
import { useSyncExternalStore } from 'react';

import { deviceLanguage } from './device';
import { EN } from './en';

export type Lang = 'tr' | 'en';
export type LangPref = 'auto' | Lang;

function deviceLang(): Lang {
  return /^tr\b/i.test(deviceLanguage()) ? 'tr' : 'en';
}

let current: Lang = deviceLang();
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return current;
}

/** Ayarlardaki tercih uygulanir ("auto": cihazin dili). */
export function applyLangPref(pref: LangPref | undefined): void {
  const next = !pref || pref === 'auto' ? deviceLang() : pref;
  if (next === current) return;
  current = next;
  listeners.forEach((l) => l());
}

/** Dil degisince yeniden cizilmesi gereken bilesenler icin. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => current,
  );
}

/** Tarih ve sayi bicimleri icin (Intl). */
export function locale(): string {
  return current === 'tr' ? 'tr-TR' : 'en-US';
}

export function translate(lang: Lang, text: string, args: (string | number)[]): string {
  const en = lang === 'en' ? EN[text] : undefined;
  let out = en ?? text;
  if (en?.includes('|')) {
    // Ingilizce tekil/cogul: "{0} question|{0} questions"
    const [one, many] = en.split('|');
    out = args.find((a) => typeof a === 'number') === 1 ? one : many;
  }
  return args.length ? out.replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : m)) : out;
}

let known: Set<string> | null = null;

/** Uygulamanin kendi metinlerinden biri mi (Turkce ya da Ingilizce, birebir)? */
export function isKnownText(text: string): boolean {
  known ??= new Set([...Object.keys(EN), ...Object.values(EN)]);
  return known.has(text);
}

/** Metni gecerli dile cevirir. (Bilesenlerde tema degiskeni `t` oldugu icin adi `tx`.) */
export function tx(text: string, ...args: (string | number)[]): string {
  return translate(current, text, args);
}
