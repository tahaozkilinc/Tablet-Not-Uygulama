/** Web onizlemesi: tarayici depolamasi (yalnizca deneme icin). */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const sessionStorage = {
  getItem: (k: string) => AsyncStorage.getItem(k),
  setItem: (k: string, v: string) => AsyncStorage.setItem(k, v),
  removeItem: (k: string) => AsyncStorage.removeItem(k),
};
