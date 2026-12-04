/**
 * Telefonda bildirimler: soru cevaplaninca haber verme ve bildirim izni.
 *
 * - Izin ilk acilista (startupPermissions.ts) kisa bir aciklamayla istenir; o an
 *   sorulamadiysa ilk soru sorulunca ya da ilk hatirlatici kurulurken. Kullanici
 *   "Simdi degil" derse bir daha kendiliginden sorulmaz, Ayarlar > Takvim ve
 *   hatirlatmalar'dan acilir.
 * - Cevap geldiginde, kullanici o notu ekranda gormuyorsa (uygulama arka
 *   plandaysa ya da baska bir ekrandaysa) bildirim gonderilir. Dokununca not acilir.
 */
import * as Notifications from 'expo-notifications';
// Enum adli olarak alinir: eslint-plugin-import ad alanindan erisimi cozemiyor.
import { AndroidImportance } from 'expo-notifications';
import { AppState, Linking, Platform } from 'react-native';

import { tx } from '../i18n';
import { confirm } from './confirm';
import { getJson, setJson } from './kv';
import { getNote } from './notes';
import { getSettings } from './settings';

const ANSWER_CHANNEL = 'answers';
const OFFERED_KEY = 'notifications.offered';
let channelReady = false;
let visibleNote: string | null = null;
const grantedListeners = new Set<() => void>();

/** Bildirim izni verildiginde cagrilir (hatirlaticilar o an kurulur). */
export function onNotificationsGranted(listener: () => void): () => void {
  grantedListeners.add(listener);
  return () => grantedListeners.delete(listener);
}

function granted(ok: boolean): boolean {
  if (ok) grantedListeners.forEach((l) => l());
  return ok;
}

/** Not ekrani acilip kapanirken cagrilir: o not ekrandayken bildirim gonderilmez. */
export function setVisibleNote(id: string | null): void {
  visibleNote = id;
}

export type NotificationPermission = 'granted' | 'ask' | 'blocked' | 'unsupported';

export async function notificationPermission(): Promise<NotificationPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return 'granted';
  return cur.canAskAgain ? 'ask' : 'blocked';
}

/** Izni sorar; izin daha once kapatildiysa telefonun ayarlarini acar. */
export async function requestNotifications(): Promise<boolean> {
  const state = await notificationPermission();
  if (state === 'granted') return true;
  if (state === 'unsupported') return false;
  if (state === 'blocked') {
    await Linking.openSettings().catch(() => {});
    return false;
  }
  await setJson(OFFERED_KEY, true);
  return granted((await Notifications.requestPermissionsAsync()).granted);
}

/** Bildirim izni bir kez soruldu ve reddedildi: bir daha kendiliginden sorulmaz. */
export async function markNotificationsOffered(): Promise<void> {
  await setJson(OFFERED_KEY, true);
}

/**
 * Izin yoksa bir kez, ne ise yaradigini anlatarak sorar. Kullanici uygulamayi
 * kullaniyorken (ekran acikken) sorulur; reddedilirse israr edilmez.
 */
export async function offerNotifications(): Promise<boolean> {
  const state = await notificationPermission();
  if (state === 'granted') return true;
  if (state !== 'ask' || AppState.currentState !== 'active') return false;
  if (await getJson(OFFERED_KEY, false)) return false;
  await setJson(OFFERED_KEY, true);
  const ok = await confirm(
    tx('Bildirim gönderelim mi?'),
    tx('Sorularınızın cevabı geldiğinde ve hatırlatma zamanı geldiğinde cihazınıza bildirim gönderelim. İstediğiniz zaman Ayarlar\'dan kapatabilirsiniz.'),
    tx('İzin ver'),
    false,
  );
  if (!ok) return false;
  return granted((await Notifications.requestPermissionsAsync()).granted);
}

async function ensureAnswerChannel() {
  if (channelReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANSWER_CHANNEL, {
    name: tx('Cevaplar'),
    description: tx('Sorularınızın cevabı geldiğinde'),
    importance: AndroidImportance.DEFAULT,
  });
  channelReady = true;
}

const short = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Cevap geldi: kullanici notu ekranda gormuyorsa bildirim gonderir. */
export async function notifyAnswer(noteId: string, insightId: string): Promise<void> {
  if (Platform.OS === 'web' || !getSettings().answerNotifications) return;
  if (AppState.currentState === 'active' && visibleNote === noteId) return;
  try {
    if ((await notificationPermission()) !== 'granted') return;
    const note = await getNote(noteId);
    const ins = note?.insights.find((i) => i.id === insightId);
    if (!note || !ins?.answer) return;
    await ensureAnswerChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: tx('Sorunuzun cevabı geldi'),
        body: `${ins.text}\n${short(ins.answer.replace(/\s+/g, ' '))}`,
        data: { noteId, insightId },
      },
      trigger: Platform.OS === 'android' ? { channelId: ANSWER_CHANNEL } : null,
    });
  } catch {
    // Bildirim gonderilemezse uygulama icindeki kirmizi rozet yine gorunur.
  }
}
