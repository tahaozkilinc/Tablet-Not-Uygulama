/**
 * Play Store icin imza: derleme ortaminda yukleme anahtari (upload key) varsa
 * Android "release" derlemesi onunla imzalanir. Yoksa (deneme APK'si) eskisi
 * gibi hata ayiklama anahtari kullanilir.
 *
 * Ortam degiskenleri (GitHub Actions'ta gizli degerlerden gelir):
 *   HATT_UPLOAD_STORE_FILE      anahtar deposu dosyasinin tam yolu
 *   HATT_UPLOAD_STORE_PASSWORD  sifre
 *   HATT_UPLOAD_KEY_ALIAS       anahtar adi
 *   HATT_UPLOAD_KEY_PASSWORD    anahtar sifresi
 *
 * Anahtar ve sifreler depoya asla yazilmaz; yalnizca derleme sirasinda okunur.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `
        release {
            if (System.getenv('HATT_UPLOAD_STORE_FILE')) {
                storeFile file(System.getenv('HATT_UPLOAD_STORE_FILE'))
                storePassword System.getenv('HATT_UPLOAD_STORE_PASSWORD')
                keyAlias System.getenv('HATT_UPLOAD_KEY_ALIAS')
                keyPassword System.getenv('HATT_UPLOAD_KEY_PASSWORD')
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes('HATT_UPLOAD_STORE_FILE')) return cfg;
    const withConfig = src.replace(/(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/, `$1${RELEASE_SIGNING}`);
    const withRelease = withConfig.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
      "$1signingConfig System.getenv('HATT_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
    );
    if (withConfig === src || withRelease === withConfig) {
      throw new Error('withReleaseSigning: android/app/build.gradle beklenen bicimde degil; imza ayari eklenemedi.');
    }
    cfg.modResults.contents = withRelease;
    return cfg;
  });
};
