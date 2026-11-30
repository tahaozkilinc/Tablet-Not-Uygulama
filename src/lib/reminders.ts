/**
 * Hatirlaticilar:
 * 1) Hatt'ın kendi takvimi ve kendi bildirimi (her zaman). Bildirim, isin ne
 *    oldugunu ve hangi toplantiya istinaden oldugunu yazar.
 * 2) Istege bagli (varsayilan kapali) olarak cihazin kendi uygulamalarina kayit:
 *    - iOS: Hatirlaticilar (Reminders) uygulamasi
 *    - Android: Takvim uygulamasi (Android'de ortak bir hatirlatici API'si yok)
 */
import * as Calendar from 'expo-calendar';
import * as Notifications from 'expo-notifications';
// Enum adli olarak alinir: eslint-plugin-import ad alanindan erisimi cozemiyor.
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { reminderContent } from './agenda';
import { parseIso } from './dates';
import type { Insight, Note } from './types';
import { tx } from '../i18n';

const CHANNEL_ID = 'reminders';
let channelReady = false;

export function initNotifications() {
  if (Platform.OS === 'web') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  if (channelReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: tx('Hatırlatıcılar'),
    importance: AndroidImportance.HIGH,
  });
  channelReady = true;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

export function reminderTime(insight: Insight, leadMinutes: number): Date | null {
  const due = parseIso(insight.due);
  if (!due) return null;
  return new Date(due.getTime() - leadMinutes * 60_000);
}

/** Yerel bildirim kurar; kurulamazsa null. */
export async function scheduleReminder(note: Note, insight: Insight, leadMinutes: number): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const at = reminderTime(insight, leadMinutes);
  if (!at || at.getTime() < Date.now() + 30_000) return null;
  if (!(await ensureNotificationPermission())) return null;
  await ensureChannel();
  // Bildirim ne oldugunu (baslik) ve hangi toplantidan geldigini (govde) yazar.
  const { title, body } = reminderContent(note, insight);
  return Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: { noteId: note.id, insightId: insight.id },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      channelId: CHANNEL_ID,
    },
  });
}

export async function cancelReminder(notificationId: string | undefined) {
  if (!notificationId || Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch {
    // zaten calmis ya da silinmis olabilir
  }
}

async function writableCalendar(entity: Calendar.EntityTypes): Promise<Calendar.ExpoCalendar | null> {
  const cals = await Calendar.getCalendars(entity);
  const writable = cals.filter((c) => c.allowsModifications);
  return writable.find((c) => c.isPrimary) ?? writable[0] ?? null;
}

/**
 * Gorevi cihazin kendi uygulamasina ekler. Basarili olursa kaydin kimligini
 * dondurur. Izin verilmezse ya da uygun takvim yoksa null.
 */
export async function addToSystem(note: Note, insight: Insight, leadMinutes: number): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const due = parseIso(insight.due);
  const notes = tx('{0}{1}\nHatt uygulamasından eklendi.', reminderContent(note, insight).body, insight.original && insight.original !== insight.text ? `\nYazılan: ${insight.original}` : '');
  try {
    if (Platform.OS === 'ios') {
      const perm = await Calendar.requestRemindersPermissions();
      if (!perm.granted) return null;
      const cal = await writableCalendar(Calendar.EntityTypes.REMINDER);
      if (!cal) return null;
      const r = await cal.createReminder({
        title: insight.text,
        notes,
        dueDate: due ?? undefined,
        alarms: due ? [{ relativeOffset: -leadMinutes }] : undefined,
      });
      return r.id ?? null;
    }
    // Android: takvime 30 dakikalik bir etkinlik olarak ekle.
    if (!due) return null;
    const perm = await Calendar.requestCalendarPermissions();
    if (!perm.granted) return null;
    const cal = await writableCalendar(Calendar.EntityTypes.EVENT);
    if (!cal) return null;
    const ev = await cal.createEvent({
      title: insight.text,
      notes,
      startDate: due,
      endDate: new Date(due.getTime() + 30 * 60_000),
      alarms: [{ relativeOffset: -leadMinutes }],
    });
    return ev.id ?? null;
  } catch {
    return null;
  }
}
