/**
 * Web: Skia'nin WebAssembly motoru (canvaskit.wasm) uygulama acilmadan once
 * yuklenmelidir. Skia kullanan ekranlar ancak bundan sonra yuklenir.
 */
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

export function loadSkia(): Promise<void> {
  // Site bir alt klasorde yayinlandiysa (GitHub Pages) dosya da oradadir.
  const base = process.env.EXPO_BASE_URL ?? '';
  return LoadSkiaWeb({ locateFile: (file: string) => `${base}/${file}` });
}
