/**
 * app.json'u genisletir: reklam (AdMob) uygulama kimlikleri derleme ortamindan
 * gelir. Tanimli degilse Google'in TEST kimlikleri kullanilir (gercek gelir
 * olusmaz); magazaya gondermeden once ADMOB_ANDROID_APP_ID ve ADMOB_IOS_APP_ID
 * EAS / GitHub ortam degiskeni olarak verilmelidir.
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

const TEST_ANDROID = 'ca-app-pub-3940256099942544~3347511713';
const TEST_IOS = 'ca-app-pub-3940256099942544~1458002511';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  plugins: [
    ...(config.plugins ?? []),
    [
      'react-native-google-mobile-ads',
      {
        androidAppId: process.env.ADMOB_ANDROID_APP_ID || TEST_ANDROID,
        iosAppId: process.env.ADMOB_IOS_APP_ID || TEST_IOS,
        // Onay alinmadan olcum baslamaz.
        delayAppMeasurementInit: true,
      },
    ],
  ],
});
