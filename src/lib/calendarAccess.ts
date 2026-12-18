/**
 * Telefon takvimi izni. Ilk acilista bir kez sorulur (startupPermissions.ts);
 * sonra yalnizca kullanici Ayarlar > Takvim ve hatirlatmalar'dan istediginde.
 * Kullanici daha once "bir daha sorma" dediyse telefonun ayarlari acilir.
 */
import * as Calendar from 'expo-calendar';
import { Linking, Platform } from 'react-native';

export type CalendarAccess = 'granted' | 'ask' | 'blocked' | 'unsupported';

export async function calendarAccess(): Promise<CalendarAccess> {
  if (Platform.OS === 'web') return 'unsupported';
  try {
    const p = await Calendar.getCalendarPermissions();
    if (p.granted) return 'granted';
    return p.canAskAgain ? 'ask' : 'blocked';
  } catch {
    return 'unsupported';
  }
}

/** Izni ister; daha once kalici olarak reddedildiyse telefon ayarlarini acar. */
export async function requestCalendarAccess(): Promise<CalendarAccess> {
  const now = await calendarAccess();
  if (now === 'granted' || now === 'unsupported') return now;
  if (now === 'blocked') {
    await Linking.openSettings().catch(() => {});
    return 'blocked';
  }
  try {
    const p = await Calendar.requestCalendarPermissions();
    if (p.granted) return 'granted';
    return p.canAskAgain ? 'ask' : 'blocked';
  } catch {
    return 'unsupported';
  }
}
