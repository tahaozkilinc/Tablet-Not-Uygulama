/**
 * Yeni not acildiginda takvimde su an devam eden (ya da birazdan baslayacak)
 * toplantiyi bulur. Bulursa notun basligi toplanti adi olur ve katilimcilar
 * yapay zekaya baglam olarak verilir.
 */
import * as Calendar from 'expo-calendar';
import { Platform } from 'react-native';

import type { MeetingInfo } from './types';
import { tx } from '../i18n';

export async function findCurrentMeeting(now = new Date()): Promise<MeetingInfo | null> {
  if (Platform.OS === 'web') return null;
  try {
    const perm = await Calendar.getCalendarPermissions();
    let granted = perm.granted;
    if (!granted && perm.canAskAgain) granted = (await Calendar.requestCalendarPermissions()).granted;
    if (!granted) return null;
    const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    if (cals.length === 0) return null;
    const from = new Date(now.getTime() - 60 * 60_000);
    const to = new Date(now.getTime() + 20 * 60_000);
    const events = await Calendar.listEvents(cals, from, to);
    const candidates = events
      .filter((e) => !e.allDay)
      .map((e) => ({ e, start: new Date(e.startDate), end: new Date(e.endDate) }))
      // Devam eden ya da 20 dakika icinde baslayacak toplantilar
      .filter(({ start, end }) => end.getTime() > now.getTime() && start.getTime() < to.getTime())
      .sort((a, b) => Math.abs(a.start.getTime() - now.getTime()) - Math.abs(b.start.getTime() - now.getTime()));
    const hit = candidates[0];
    if (!hit) return null;
    let attendees: string[] = [];
    try {
      attendees = (await hit.e.getAttendees())
        .filter((a) => !a.isCurrentUser)
        .map((a) => a.name)
        .filter(Boolean)
        .slice(0, 20);
    } catch {
      attendees = [];
    }
    return {
      eventTitle: hit.e.title || tx('Toplantı'),
      start: hit.start.toISOString(),
      end: hit.end.toISOString(),
      attendees,
      location: hit.e.location,
    };
  } catch {
    return null;
  }
}
