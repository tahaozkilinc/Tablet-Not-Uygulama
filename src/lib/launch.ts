/**
 * Acilis animasyonu bitti mi? Ilk acilis tanitimi (welcome) gibi tam ekran
 * pencereler animasyon bitmeden acilmaz; iOS'ta tam ekran pencere animasyonun
 * ustune cikardi.
 */
import { useSyncExternalStore } from 'react';

let done = false;
const listeners = new Set<() => void>();

export function markIntroDone(): void {
  if (done) return;
  done = true;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useIntroDone(): boolean {
  return useSyncExternalStore(subscribe, () => done, () => done);
}
