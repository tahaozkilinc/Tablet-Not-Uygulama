/** Basit onay penceresi (iOS / Android). */
import { Alert } from 'react-native';

export function confirm(title: string, message: string, okLabel = 'Sil', destructive = true): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Vazgeç', style: 'cancel', onPress: () => resolve(false) },
      { text: okLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });
}

export function notify(title: string, message: string) {
  Alert.alert(title, message);
}
