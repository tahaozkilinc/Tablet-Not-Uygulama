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
import { AppState, Platform } from 'react-native';

import { reminderContent } from './agenda';
import { notificationPermission, offerNotifications, onNotificationsGranted } from './answerNotify';
import { confirm } from './confirm';
import { parseIso } from './dates';
import { getJson, setJson } from './kv';
import { type Nudge, NUDGE_PREFIX, planNudges, type PlanEvent, HORIZON_DAYS } from './nudgePlan';
import { flushNoteSafe, loadNotesWithOpenItems, updateNote } from './notes';
import { getSettings } from './settings';
import type { Insight, Note } from './types';
import { tx } from '../i18n';

const CHANNEL_ID = 'reminders';
const NUDGE_CHANNEL = 'nudges';
const EXACT_OFFERED_KEY = 'notifications.exactOffered';
let channelReady = false;

/**
 * Her hatirlaticinin bildirimi sabit bir kimlikle kurulur: ayni hatirlatici
 * yeniden kurulunca eskisinin yerine gecer, cift bildirim olusmaz. Boylece
 * uygulama her acildiginda hepsi guvenle yeniden kurulabilir (telefon yeniden
 * baslayinca ya da pil tasarrufu uygulamayi durdurunca silinen alarmlar geri gelir).
 */
export const reminderNotificationId = (insightId: string) => `hatt-r-${insightId}`;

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
  // Izin sonradan verilirse daha once kurulamamis hatirlatmalar hemen kurulur.
  onNotificationsGranted(() => void syncReminders());
  // Uygulama one gelince (en fazla 10 dakikada bir) alarmlar tazelenir: pil
  // tasarrufu uygulamayi durdurup alarmlari sildiyse geri kurulur.
  AppState.addEventListener('change', (state) => {
    if (state === 'active' && Date.now() - lastSync > 10 * 60_000) void syncReminders();
  });
}

async function ensureChannel() {
  if (channelReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: tx('Hatırlatıcılar'),
    importance: AndroidImportance.HIGH,
  });
  // Ayri kategori: kullanici telefonun ayarlarindan yalnizca bunlari kapatabilir.
  await Notifications.setNotificationChannelAsync(NUDGE_CHANNEL, {
    name: tx("Hatt'tan hatırlatmalar"),
    description: tx('Günün planı, toplantıdan 1 saat önce ve uzun aradan sonra'),
    importance: AndroidImportance.DEFAULT,
  });
  channelReady = true;
}

/** Hatirlatici kurulurken: izin yoksa once ne ise yaradigi anlatilarak bir kez sorulur. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  return offerNotifications();
}

/**
 * Android 12 ve sonrasinda bildirimin tam saatinde gelmesi "Alarmlar ve
 * hatirlaticilar" iznine baglidir; Android 14'te yeni kurulan uygulamalarda bu
 * izin kapali gelir. Izin yoksa Android hatirlatmayi bir saate kadar geciktirebilir.
 */
export async function exactAlarmsAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  } catch {
    return true;
  }
}

/** "Alarmlar ve hatirlaticilar" ayar ekranini acar; kullanici donunce sonucu verir. */
export async function requestExactAlarms(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const granted = (await Notifications.requestExactAlarmPermissionsAsync()).granted;
    if (granted) void syncReminders();
    return granted;
  } catch {
    return false;
  }
}

/** Ilk zamanli hatirlaticida bir kez, ne ise yaradigi anlatilarak sorulur; israr edilmez. */
async function offerExactAlarms(): Promise<void> {
  if (Platform.OS !== 'android' || AppState.currentState !== 'active') return;
  if (await exactAlarmsAllowed()) return;
  if (await getJson(EXACT_OFFERED_KEY, false)) return;
  await setJson(EXACT_OFFERED_KEY, true);
  const ok = await confirm(
    tx('Hatırlatmalar tam saatinde gelsin mi?'),
    tx('Telefonunuz bunun için "Alarmlar ve hatırlatıcılar" iznini istiyor. Açılan ekranda Hatt için izni açıp geri dönmeniz yeterli. İzin vermezseniz hatırlatmalar bir saate kadar gecikebilir.'),
    tx('Ayarları aç'),
    false,
    tx('Şimdi değil'),
  );
  if (ok) await requestExactAlarms();
}

export function reminderTime(insight: Insight, leadMinutes: number): Date | null {
  const due = parseIso(insight.due);
  if (!due) return null;
  return new Date(due.getTime() - leadMinutes * 60_000);
}

/** Bildirimi kurar (izin sormadan). Ayni hatirlatici icin oncekinin yerine gecer. */
async function arm(note: Note, insight: Insight, at: Date): Promise<string> {
  await ensureChannel();
  // Bildirim ne oldugunu (baslik) ve hangi toplantidan geldigini (govde) yazar.
  const { title, body } = reminderContent(note, insight);
  return Notifications.scheduleNotificationAsync({
    identifier: reminderNotificationId(insight.id),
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

/** Yerel bildirim kurar; kurulamazsa null. */
export async function scheduleReminder(note: Note, insight: Insight, leadMinutes: number): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const at = reminderTime(insight, leadMinutes);
  if (!at || at.getTime() < Date.now() + 30_000) return null;
  if (!(await ensureNotificationPermission())) return null;
  await offerExactAlarms();
  try {
    return await arm(note, insight, at);
  } catch {
    return null;
  }
}

let syncing: Promise<void> | null = null;
let lastSync = 0;

/**
 * Acik ve zamani gelmemis butun hatirlaticilarin bildirimini yeniden kurar,
 * tamamlanmis ya da zamani gecmis olanlarinkini kaldirir. Izin sormaz; izin
 * yoksa bir sey yapmaz. Uygulama acilinca, one gelince ve izin verilince calisir:
 * izin sonradan acildiysa daha once kurulamamis hatirlatmalar da kurulur.
 */
export function syncReminders(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  syncing ??= doSync().finally(() => {
    syncing = null;
  });
  return syncing;
}

async function doSync(): Promise<void> {
  lastSync = Date.now();
  try {
    if ((await notificationPermission()) !== 'granted') return;
    const lead = getSettings().reminderLeadMinutes;
    const now = Date.now();
    // Yalnizca acik isi olan notlar yuklenir (butun notlar bellege alinmaz).
    const notes = await loadNotesWithOpenItems();
    const armed = new Set<string>();
    for (const note of notes) {
      let changed = false;
      for (const ins of note.insights) {
        if (ins.kind !== 'task' && ins.kind !== 'reminder') continue;
        // Ornek nottaki hazir isler ornektir, bildirim kurulmaz; kullanicinin
        // orada ekledigi ya da degistirdigi hatirlaticilar kurulur.
        if (note.sample && !ins.manual && !ins.edited) continue;
        const stable = reminderNotificationId(ins.id);
        // Eski surumlerde rastgele kimlikle kurulmus bildirim: cift gelmesin diye kaldirilir.
        if (ins.notificationId && ins.notificationId !== stable) await cancelReminder(ins.notificationId);
        const at = reminderTime(ins, lead);
        const wanted = ins.status !== 'done' && !!at && at.getTime() >= now + 30_000;
        let id: string | undefined;
        if (wanted) {
          id = await arm(note, ins, at!).catch(() => undefined);
          if (id) armed.add(id);
        } else if (ins.notificationId) {
          await cancelReminder(stable);
        }
        const next = wanted ? id : undefined;
        if (next !== ins.notificationId) {
          changed = true;
          updateNote(note.id, (n) => ({
            insights: n.insights.map((i) => (i.id === ins.id ? { ...i, notificationId: next } : i)),
          }));
        }
      }
      if (changed) await flushNoteSafe(note.id);
    }
    // Yuklenmeyen notlarda kalmis (is bitmis, baska cihazda tamamlanmis ya da not silinmis)
    // hatirlatma bildirimleri kaldirilir.
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
    for (const req of scheduled) {
      const reminder = req.identifier.startsWith('hatt-r-') || typeof req.content?.data?.insightId === 'string';
      if (reminder && !armed.has(req.identifier)) await cancelReminder(req.identifier);
    }
    await syncNudges(notes);
  } catch {
    // Bir sonraki acilista yeniden denenir.
  }
}

/** Sabah plani, toplantidan 1 saat once ve uzun ara bildirimlerini yeniden kurar. */
async function syncNudges(notes: Note[]): Promise<void> {
  let wanted: Nudge[] = [];
  if (getSettings().nudges) {
    const taskDays: Date[] = [];
    const hattEvents = new Set<string>();
    for (const note of notes) {
      for (const ins of note.insights) {
        if (ins.calendarItemId) hattEvents.add(ins.calendarItemId);
        if ((ins.kind !== 'task' && ins.kind !== 'reminder') || ins.status === 'done') continue;
        if (note.sample && !ins.manual && !ins.edited) continue;
        const due = parseIso(ins.due);
        if (due) taskDays.push(due);
      }
    }
    wanted = planNudges(new Date(), taskDays, await calendarEvents(hattEvents));
  }
  const keep = new Set(wanted.map((n) => n.id));
  const existing = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  for (const req of existing) {
    if (req.identifier.startsWith(NUDGE_PREFIX) && !keep.has(req.identifier)) await cancelReminder(req.identifier);
  }
  if (!wanted.length) return;
  await ensureChannel();
  for (const n of wanted) {
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: { title: n.title, body: n.body, data: { route: n.route } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: NUDGE_CHANNEL },
    }).catch(() => undefined);
  }
}

/** Telefon takvimindeki toplantilar (izin verildiyse; izin burada sorulmaz). Hatt'in ekledikleri haric. */
async function calendarEvents(hattEvents: Set<string>): Promise<PlanEvent[]> {
  try {
    if (!(await Calendar.getCalendarPermissions()).granted) return [];
    const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    if (!cals.length) return [];
    const now = new Date();
    const events = await Calendar.listEvents(cals, now, new Date(now.getTime() + (HORIZON_DAYS + 1) * 86_400_000));
    return events
      .filter((e) => !e.allDay && !hattEvents.has(e.id) && !/Hatt uygulamasından eklendi|Added from Hatt/.test(e.notes ?? ''))
      .map((e) => ({ id: e.id, title: e.title ?? '', start: new Date(e.startDate) }))
      .filter((e) => !Number.isNaN(e.start.getTime()));
  } catch {
    return [];
  }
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
