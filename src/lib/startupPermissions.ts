/**
 * Ilk acilista bildirim ve takvim izni (bir kez).
 *
 * Kisa bir aciklamadan sonra telefonun kendi izin pencereleri acilir:
 * - Bildirim: hatirlatmalar, Hatt'tan hatirlatmalar ve cevap bildirimleri icin.
 * - Takvim: yeni nota toplanti adini onermek ve toplantidan 1 saat once haber vermek icin.
 * Yalnizca henuz sorulmamis izinler istenir; kullanici "Simdi degil" derse bir
 * daha kendiliginden sorulmaz, Ayarlar > Takvim ve hatirlatmalar'dan acilir.
 */
import { AppState, Platform } from 'react-native';

import { tx } from '../i18n';
import { markNotificationsOffered, notificationPermission, requestNotifications } from './answerNotify';
import { calendarAccess, requestCalendarAccess } from './calendarAccess';
import { confirm } from './confirm';
import { getJson, setJson } from './kv';
import { syncReminders } from './reminders';

const ASKED_KEY = 'permissions.startupAsked';
let running = false;

export async function askStartupPermissions(): Promise<void> {
  if (Platform.OS === 'web' || running || AppState.currentState !== 'active') return;
  running = true;
  try {
    if (await getJson(ASKED_KEY, false)) return;
    const [notif, cal] = await Promise.all([notificationPermission(), calendarAccess()]);
    const needNotif = notif === 'ask';
    const needCal = cal === 'ask';
    await setJson(ASKED_KEY, true);
    if (!needNotif && !needCal) return;

    const [title, message] =
      needNotif && needCal
        ? [
            tx('Bildirim ve takvim izni'),
            tx('Hatt size hatırlatma gönderebilsin ve toplantılarınızdan önce haber verebilsin diye bildirim ve takvim izni istiyor. İstediğiniz zaman Ayarlar\'dan kapatabilirsiniz.'),
          ]
        : needNotif
          ? [
              tx('Bildirim izni'),
              tx('Hatt size hatırlatma ve sorularınızın cevabını bildirimle gönderebilsin diye izin istiyor. İstediğiniz zaman Ayarlar\'dan kapatabilirsiniz.'),
            ]
          : [
              tx('Takvim izni'),
              tx('Hatt yeni notunuza toplantının adını yazabilsin ve toplantılarınızdan önce haber verebilsin diye takvim izni istiyor. İstediğiniz zaman Ayarlar\'dan kapatabilirsiniz.'),
            ];
    const ok = await confirm(title, message, tx('İzin ver'), false, tx('Şimdi değil'));
    if (!ok) {
      // Reddedildi: not ya da hatirlatici eklenirken bildirim izni yeniden sorulmaz.
      await markNotificationsOffered();
      return;
    }
    if (needNotif) await requestNotifications();
    if (needCal) await requestCalendarAccess();
    // Takvim izni verildiyse toplantidan 1 saat once bildirimleri hemen kurulur.
    await syncReminders();
  } catch {
    // Izin sorulamazsa uygulama normal acilir; izinler Ayarlar'dan verilebilir.
  } finally {
    running = false;
  }
}
