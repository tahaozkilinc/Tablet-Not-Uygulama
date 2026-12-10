/**
 * Android paketini kucultur: kullanilmayan resim cozuculeri cikarilir.
 *
 * - Hareketli GIF: uygulamada GIF yok.
 * - Fresco'nun WebP eklentisi: Android 7 (Hatt'in en dusuk surumu) ve sonrasi WebP'yi
 *   zaten kendisi acar; eklenti yalnizca cok eski telefonlar icindir.
 *
 * Kullanilmayan kaynaklarin silinmesi (shrinkResources) app.json'daki
 * expo-build-properties ayariyla acilir; React Native'in paketledigi resim ve yazi
 * tipleri res/raw/keep.xml ile korunur.
 */
const { withGradleProperties } = require('expo/config-plugins');

const PROPS = { 'expo.gif.enabled': 'false', 'expo.webp.enabled': 'false', 'expo.webp.animated': 'false' };

module.exports = function withSmallerAndroid(config) {
  return withGradleProperties(config, (c) => {
    for (const [key, value] of Object.entries(PROPS)) {
      const item = c.modResults.find((p) => p.type === 'property' && p.key === key);
      if (item) item.value = value;
      else c.modResults.push({ type: 'property', key, value });
    }
    return c;
  });
};
