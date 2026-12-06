/** Web onizlemesi: guvenli depo olmadigindan tarayici depolamasi kullanilir. */
import AsyncStorage from '@react-native-async-storage/async-storage';

export async function getSecret(key: string): Promise<string> {
  return (await AsyncStorage.getItem('secret:' + key)) ?? '';
}

export async function setSecret(key: string, value: string): Promise<void> {
  if (value) await AsyncStorage.setItem('secret:' + key, value);
  else await AsyncStorage.removeItem('secret:' + key);
}
