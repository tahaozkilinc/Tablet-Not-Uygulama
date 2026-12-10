/** iOS / Android: oturum guvenli depoda (Anahtar Zinciri / Keystore), parcali. */
import * as SecureStore from 'expo-secure-store';

import { createChunkedStorage } from './chunkedStorage';

export const sessionStorage = createChunkedStorage({
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
  del: (k) => SecureStore.deleteItemAsync(k),
});
