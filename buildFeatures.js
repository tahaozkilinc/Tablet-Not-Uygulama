// Derlemeye hangi istege bagli ozelliklerin girecegi (app.config.ts, metro.config.js ve
// react-native.config.js birlikte kullanir; boylece uc yer ayni karari verir).
//
// Uygulama ici satin alma (Hatt Pro) yalnizca RevenueCat anahtari verilen derlemeye girer.
// Anahtar yoksa ozellik zaten kapalidir (bkz. src/lib/purchases.ts); o zaman RevenueCat
// kutuphanesi de pakete konmaz (Android kodunun buyuk bir kismini olusturur, uygulama kuculur).
const purchases = !!process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || !!process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;

module.exports = { purchases };
