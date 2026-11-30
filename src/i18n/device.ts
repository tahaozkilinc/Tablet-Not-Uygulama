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
