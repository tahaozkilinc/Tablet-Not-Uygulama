// Metro ayarlari: Expo'nun varsayilanlari + telefon paketinden kullanilmayan parcalarin cikarilmasi.
//
// Uygulamayi kucultmek icin, telefonda (Android / iOS) calismayacak moduller bos modulle
// degistirilir. Web surumu etkilenmez.
// - Material Symbols yazi tipi (yaklasik 1 MB): expo-router'in yalnizca "native tabs"
//   ozelligi kullanir; Hatt kendi cizgi ikonlarini (components/Icon.tsx) kullanir.
// - RevenueCat'in tarayici kutuphanesi: yalnizca Expo Go ve web'deki onizleme modunda
//   kullanilir; gercek uygulamada satin alma telefonun kendi modulunden yapilir.
// - Reklam ve satin alma kutuphaneleri, kimlikleri verilmeyen derlemede (bkz. buildFeatures.js):
//   yerel kodlari da baglanmaz (react-native.config.js), ozellikler zaten kapalidir.
const { getDefaultConfig } = require('expo/metro-config');

const { ads, purchases } = require('./buildFeatures');

const config = getDefaultConfig(__dirname);

const NATIVE_STUBS = new Set([
  '@expo-google-fonts/material-symbols/400Regular',
  '@revenuecat/purchases-js-hybrid-mappings',
  ...(ads ? [] : ['react-native-google-mobile-ads']),
  ...(purchases ? [] : ['react-native-purchases']),
]);

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== 'web' && NATIVE_STUBS.has(moduleName)) return { type: 'empty' };
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
