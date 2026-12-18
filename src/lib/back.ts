/**
 * Android donanim geri tusu. Acik bir katman (diyalog, panel, palet) varken geri
 * tusu once onu kapatmali; ekrani kapatip kullaniciyi bir ustteki (ya da ana) ekrana
 * atmamali. handler true dondururse olay tuketilir ve ekran acik kalir; false
 * dondururse varsayilan davranis (bir ekran geri) calisir.
 *
 * iOS ve web'de donanim geri tusu yoktur; hook orada bir sey yapmaz.
 */
import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

export function useAndroidBack(handler: () => boolean, enabled = true): void {
  // handler her render'da yeniden olusabilir; ref ile tutup dinleyiciyi yalnizca
  // enabled degisince yeniden kurariz.
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (Platform.OS !== 'android' || !enabled) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => ref.current());
    return () => sub.remove();
  }, [enabled]);
}
