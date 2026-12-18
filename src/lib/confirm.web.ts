/** Web: tarayicinin kutusu yerine uygulamanin kendi penceresi (bkz. dialog.ts). */
import { tx } from '../i18n';
import { showDialog } from './dialog';

export function confirm(title: string, message: string, okLabel = tx('Sil'), destructive = true, cancelLabel = tx('Vazgeç')): Promise<boolean> {
  return showDialog({ title, message, okLabel, cancelLabel, destructive });
}

export function notify(title: string, message: string) {
  void showDialog({ title, message, okLabel: tx('Tamam') });
}
