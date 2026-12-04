/**
 * app.json'u genisletir: reklam (AdMob) uygulama kimlikleri derleme ortamindan
 * gelir. Tanimli degilse Google'in TEST kimlikleri kullanilir (gercek gelir
 * olusmaz); magazaya gondermeden once ADMOB_ANDROID_APP_ID ve ADMOB_IOS_APP_ID
 * EAS / GitHub ortam degiskeni olarak verilmelidir.
 *
 * HATT_WEB_BASE_URL verilirse web surumu o alt klasore gore derlenir.
 * HATT_VERSION_CODE: Play'e giden her surumun artan Android surum kodu.
 *
 * Reklam kimligi (AdMob) verilmeyen magaza derlemesinde reklam gosterilmez; o
 * zaman reklam kutuphanesi ve reklam kimligi izinleri de uygulamadan cikarilir
 * (Play'in veri guvenligi formunda "reklam kimligi kullanilmiyor" denebilsin diye).
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

const TEST_ANDROID = 'ca-app-pub-3940256099942544~3347511713';
const TEST_IOS = 'ca-app-pub-3940256099942544~1458002511';

// GitHub Pages gibi bir alt klasorde yayinlanan web surumu icin (ornek: /Tablet-Not-Uygulama).
const WEB_BASE_URL = process.env.HATT_WEB_BASE_URL || '';
const VERSION_CODE = Number(process.env.HATT_VERSION_CODE) || undefined;
// Reklam kimligi verilmeyen derlemede reklam kutuphanesi de pakete konmaz (bkz. buildFeatures.js).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ads: ADS_ON } = require('./buildFeatures') as { ads: boolean; purchases: boolean };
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
    blockedPermissions: [...(config.android?.blockedPermissions ?? []), ...(ADS_ON ? [] : AD_ID_PERMISSIONS)],
  },
  plugins: [
    ...(config.plugins ?? []),
    // Play Store derlemesi yukleme anahtariyla imzalanir (bkz. plugins/withReleaseSigning.js).
    './plugins/withReleaseSigning',
    ...(ADS_ON
      ? [
          [
            'react-native-google-mobile-ads',
            {
              androidAppId: process.env.ADMOB_ANDROID_APP_ID || TEST_ANDROID,
              iosAppId: process.env.ADMOB_IOS_APP_ID || TEST_IOS,
              // Onay alinmadan olcum baslamaz.
              delayAppMeasurementInit: true,
            },
          ] as [string, Record<string, unknown>],
        ]
      : []),
  ],
});
