/**
 * API anahtarlari cihazin guvenli deposunda (iOS Anahtar Zinciri,
 * Android Keystore) saklanir; normal ayarlarla birlikte tutulmaz.
 */
import * as SecureStore from 'expo-secure-store';

export async function getSecret(key: string): Promise<string> {
  try {
    return (await SecureStore.getItemAsync(key)) ?? '';
  } catch {
    return '';
  }
}

export async function setSecret(key: string, value: string): Promise<void> {
  if (value) await SecureStore.setItemAsync(key, value);
  else await SecureStore.deleteItemAsync(key);
}
