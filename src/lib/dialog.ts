/**
 * Uygulama ici onay / bilgi penceresi (web). Tarayicinin kendi kutusu
 * ("... sitesinin mesaji") yerine uygulamanin sade penceresi gosterilir;
 * DialogHost (_layout.tsx) bunu cizer. iOS ve Android'de sistemin kendi
 * penceresi (Alert) kullanilir.
 */
import { useSyncExternalStore } from 'react';

export interface DialogRequest {
  title: string;
  message: string;
  okLabel: string;
  /** Yoksa yalnizca tek dugme (bilgi penceresi). */
  cancelLabel?: string;
  destructive?: boolean;
  resolve: (ok: boolean) => void;
}

let queue: DialogRequest[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showDialog(d: Omit<DialogRequest, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    queue = [...queue, { ...d, resolve }];
    emit();
  });
}

export function closeDialog(ok: boolean): void {
  const [first, ...rest] = queue;
  if (!first) return;
  queue = rest;
  emit();
  first.resolve(ok);
}

export function useDialog(): DialogRequest | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => queue[0] ?? null,
    () => queue[0] ?? null,
  );
}
