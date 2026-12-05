/**
 * app.json'u genisletir.
 *
 * HATT_WEB_BASE_URL verilirse web surumu o alt klasore gore derlenir.
 * HATT_VERSION_CODE: Play'e giden her surumun artan Android surum kodu.
 *
 * Uygulamada reklam yoktur; reklam kimligi (AD_ID) izinleri kalici olarak
 * engellenir; boylece Play'in veri guvenligi formunda "reklam kimligi
 * kullanilmiyor" denebilir.
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

// GitHub Pages gibi bir alt klasorde yayinlanan web surumu icin (ornek: /Tablet-Not-Uygulama).
const WEB_BASE_URL = process.env.HATT_WEB_BASE_URL || '';
const VERSION_CODE = Number(process.env.HATT_VERSION_CODE) || undefined;
const AD_ID_PERMISSIONS = [
  'com.google.android.gms.permission.AD_ID',
  'android.permission.ACCESS_ADSERVICES_AD_ID',
  'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
  'android.permission.ACCESS_ADSERVICES_TOPICS',
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  ...(WEB_BASE_URL ? { experiments: { ...(config.experiments ?? {}), baseUrl: WEB_BASE_URL } } : {}),
  // Surum kodu yalnizca Play derlemesinde verilir; yoksa anahtar hic eklenmez
  // (null degeri yapilandirmada {} olarak cikiyor ve ekranda "[object Object]" yaziyordu).
  extra: { ...(config.extra ?? {}), ...(VERSION_CODE ? { buildNumber: VERSION_CODE } : {}) },
  android: {
    ...config.android,
    ...(VERSION_CODE ? { versionCode: VERSION_CODE } : {}),
    blockedPermissions: [...(config.android?.blockedPermissions ?? []), ...AD_ID_PERMISSIONS],
  },
  plugins: [
    ...(config.plugins ?? []),
    // Play Store derlemesi yukleme anahtariyla imzalanir (bkz. plugins/withReleaseSigning.js).
    './plugins/withReleaseSigning',
  ],
});
