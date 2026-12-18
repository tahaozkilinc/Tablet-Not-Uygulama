/**
 * Geri gitme. Ekran uygulamanin ilk sayfasi olarak acildiysa (sayfa yenilendi,
 * baglantiyla acildi, tarayici sekmeyi geri yukledi) gidilecek gecmis yoktur;
 * o zaman geri dugmesi kullaniciyi notlara (ya da verilen sayfaya) goturur.
 */
import { type Href, router } from 'expo-router';

export function goBack(fallback: Href = '/'): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
