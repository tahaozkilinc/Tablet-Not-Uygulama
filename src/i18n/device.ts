/**
 * Cihazin dili: tarayicida tarayicinin dili; Node'da (sunucu, testler) Turkce.
 * (Node 21+ da `navigator` tanimlar; bu yuzden tarayici `document` ile ayirt edilir.)
 * iOS ve Android'de device.native.ts kullanilir.
 */
export function deviceLanguage(): string {
  if (typeof document !== 'undefined' && typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language;
  }
  return 'tr';
}

/** Cihazin bolgesi (ulke kodu, ornegin TR). Tarayicida dil etiketinden okunur. */
export function deviceRegion(): string {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return '';
  const tags = [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  for (const t of tags) {
    const m = /^[a-z]{2,3}[-_]([A-Z]{2})\b/i.exec(t);
    if (m) return m[1].toUpperCase();
  }
  return '';
}
