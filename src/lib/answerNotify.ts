/**
 * Telefonda bildirimler: soru cevaplaninca haber verme ve bildirim izni.
 *
 * - Izin ilk acilista (startupPermissions.ts) kisa bir aciklamayla istenir; o an
 *   sorulamadiysa ilk soru sorulunca ya da ilk hatirlatici kurulurken. Kullanici
 *   "Simdi degil" derse bir daha kendiliginden sorulmaz, Ayarlar > Takvim ve
 *   hatirlatmalar'dan acilir.
 * - Cevap geldiginde, kullanici o notu ekranda gormuyorsa (uygulama arka
 *   plandaysa ya da baska bir ekrandaysa) bildirim gonderilir. Her soru icin ayri
 *   bildirim gonderilmez: o sirada cevaplanan butun sorular bitince tek bir
 *   "Sorulariniz cevaplanmistir" bildirimi gider. Yeni bildirim oncekinin yerine
 *   gecer (bildirim alaninda ust uste birikmez). Dokununca not (birden cok notsa
 *   not listesi) acilir. Hatirlaticilar bundan etkilenmez, her biri kendi zamaninda gelir.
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
/** Cevap bildiriminin sabit kimligi: yenisi oncekinin yerine gecer. */
export const ANSWERS_NOTIFICATION_ID = 'hatt-answers';
/** Son cevaptan sonra bu kadar beklenir (ayni anda gelen cevaplar tek bildirimde toplanir). */
const SETTLE_MS = 3_000;
/** Cevaplar cok uzun surerse hazir olanlar icin bildirim en gec bu surede gider. */
const MAX_WAIT_MS = 120_000;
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

// ---------------------------------------------------------------- cevap bildirimi

let batch: { noteId: string; insightId: string }[] = [];
let firstAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let workInProgress: () => boolean = () => false;

/** Yapay zeka katmani bildirir: baska sorular hala cevaplaniyor mu. */
export function setAnswerWorkCheck(check: () => boolean): void {
  workInProgress = check;
}

const onScreen = (noteId: string) => AppState.currentState === 'active' && visibleNote === noteId;

/** Cevap geldi: bildirim, o sirada cevaplanan sorularin hepsi bitince tek sefer gider. */
export async function notifyAnswer(noteId: string, insightId: string): Promise<void> {
  if (Platform.OS === 'web' || !getSettings().answerNotifications) return;
  if (onScreen(noteId)) return;
  if (!batch.length) firstAt = Date.now();
  batch.push({ noteId, insightId });
  arm();
}

function arm() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flushAnswers(), SETTLE_MS);
}

/** Bekleyen cevaplar icin tek bildirim gonderir (testlerde dogrudan cagrilir). */
export async function flushAnswers(): Promise<void> {
  timer = null;
  if (!batch.length) return;
  // Baska sorular hala cevaplaniyorsa onlar da bitsin; hepsi tek bildirimde.
  if (workInProgress() && Date.now() - firstAt < MAX_WAIT_MS) {
    arm();
    return;
  }
  const items = batch;
  batch = [];
  try {
    if ((await notificationPermission()) !== 'granted') return;
    const titles = new Map<string, string>();
    let count = 0;
    for (const it of items) {
      // Kullanici bu arada notu actiysa cevabi zaten gordu.
      if (onScreen(it.noteId)) continue;
      const note = await getNote(it.noteId);
      const ins = note?.insights.find((i) => i.id === it.insightId);
      if (!note || ins?.status !== 'answered' || !ins.answer) continue;
      count += 1;
      titles.set(note.id, note.title.trim());
    }
    if (!count) return;
    const ids = [...titles.keys()];
    const only = ids.length === 1 ? titles.get(ids[0]) : '';
    const body =
      ids.length > 1
        ? tx('{0} notta {1} sorunun cevabı hazır. Görmek için dokunun.', ids.length, count)
        : only
          ? count === 1
            ? tx('"{0}" notundaki sorunun cevabı hazır. Görmek için dokunun.', short(only, 60))
            : tx('"{0}" notundaki {1} sorunun cevabı hazır. Görmek için dokunun.', short(only, 60), count)
          : count === 1
            ? tx('Sorunuzun cevabı hazır. Görmek için dokunun.')
            : tx('{0} sorunun cevabı hazır. Görmek için dokunun.', count);
    await ensureAnswerChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: ANSWERS_NOTIFICATION_ID,
      content: {
        title: count === 1 ? tx('Sorunuz cevaplanmıştır') : tx('Sorularınız cevaplanmıştır'),
        body,
        data: ids.length === 1 ? { noteId: ids[0] } : { route: '/' },
      },
      trigger: Platform.OS === 'android' ? { channelId: ANSWER_CHANNEL } : null,
    });
  } catch {
    // Bildirim gonderilemezse uygulama icindeki kirmizi rozet yine gorunur.
  }
}
