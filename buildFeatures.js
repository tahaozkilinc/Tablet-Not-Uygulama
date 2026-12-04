// Derlemeye hangi istege bagli ozelliklerin girecegi (app.config.ts, metro.config.js ve
// react-native.config.js birlikte kullanir; boylece uc yer ayni karari verir).
//
// Reklam ve uygulama ici satin alma yalnizca kimlikleri verilen derlemeye girer. Kimlik yoksa bu
// ozellikler zaten kapalidir (bkz. src/lib/ads.ts ve src/lib/purchases.ts); o zaman kutuphaneleri
// de pakete konmaz: Google Mobile Ads ve RevenueCat Android kodunun buyuk bir kismini olusturur.
const ads = !!process.env.ADMOB_ANDROID_APP_ID || !!process.env.ADMOB_IOS_APP_ID || process.env.EXPO_PUBLIC_ADS_PREVIEW === '1';
const purchases = !!process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || !!process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;

module.exports = { ads, purchases };
