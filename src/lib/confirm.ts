/** Basit onay penceresi (iOS / Android). */
import { Alert } from 'react-native';

import { tx } from '../i18n';

export function confirm(title: string, message: string, okLabel = tx('Sil'), destructive = true, cancelLabel = tx('Vazgeç')): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
      { text: okLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });
}

export function notify(title: string, message: string) {
  Alert.alert(title, message);
}
