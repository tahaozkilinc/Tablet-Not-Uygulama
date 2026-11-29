/**
 * Web: Skia'nin WebAssembly motoru (canvaskit.wasm) uygulama acilmadan once
 * yuklenmelidir. Skia kullanan ekranlar ancak bundan sonra yuklenir.
 */
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

export function loadSkia(): Promise<void> {
  return LoadSkiaWeb({ locateFile: (file: string) => `/${file}` });
}
