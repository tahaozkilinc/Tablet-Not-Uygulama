/**
 * Web giris noktasi.
 *
 * Skia'nin (kalem cizimi) WebAssembly motoru CanvasKit, uygulamanin geri kalani
 * ICERI ALINMADAN once yuklenmelidir. @shopify/react-native-skia'nin web
 * surumunde `Skia` nesnesi, modul ILK import edildigi anda `global.CanvasKit`'i
 * yakalar (Skia.web.js: `export const Skia = JsiSkApi(global.CanvasKit)`).
 * CanvasKit o an tanimli degilse `Skia` kalici olarak bozuk kalir ve kalem
 * ekrani (not editoru) acilinca "Cannot read properties of undefined
 * (reading 'PathBuilder')" ile coker; sonradan CanvasKit yuklense bile duzelmez.
 *
 * Bu yuzden once CanvasKit'i yukleyip (LoadSkiaWeb yalnizca motoru yukler, Skia
 * JS API'sini import etmez), ardindan asil uygulamayi (expo-router/entry) iceri
 * aliriz. Boylece Skia dogru CanvasKit'e baglanir.
 */
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

// Site bir alt klasorde yayinlandiysa (ornegin GitHub Pages alt yolu) dosya da
// oradadir; kokte yayinda (hattnote.com) base bos olur ve /canvaskit.wasm olur.
const base = process.env.EXPO_BASE_URL ?? '';

LoadSkiaWeb({ locateFile: (file) => `${base}/${file}` })
  .catch((e) => {
    // CanvasKit yuklenemezse bile uygulamayi acalim: liste, ayarlar ve hesap
    // ekranlari calismaya devam eder (yalnizca kalem ekrani Skia ister).
    console.error('[Hatt] CanvasKit yuklenemedi', e);
  })
  .finally(() => {
    require('expo-router/entry');
  });
