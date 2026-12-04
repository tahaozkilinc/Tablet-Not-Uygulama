/**
 * Hatirlatma bildirimlerinin yeniden kurulmasi (syncReminders): izin sonradan
 * verilince, telefon yeniden baslayinca ya da pil tasarrufu alarmlari silince
 * acik hatirlaticilar sabit kimlikle yeniden kurulur, eskiler cift gelmez.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Insight, Note } from '@/lib/types';

const scheduled: { identifier?: string; date: Date }[] = [];
const cancelled: string[] = [];
let permission = 'granted';
let notes: Note[] = [];
const patches: Record<string, Partial<Insight>> = {};

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } }));
vi.mock('expo-calendar', () => ({}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationChannelAsync: async () => null,
  setNotificationHandler: () => {},
  getExactAlarmPermissionsAsync: async () => ({ granted: true }),
  scheduleNotificationAsync: async (req: { identifier?: string; trigger: { date: Date } }) => {
    scheduled.push({ identifier: req.identifier, date: req.trigger.date });
    return req.identifier ?? 'random';
  },
  cancelScheduledNotificationAsync: async (id: string) => {
    cancelled.push(id);
  },
}));
vi.mock('@/lib/answerNotify', () => ({
  notificationPermission: async () => permission,
  offerNotifications: async () => permission === 'granted',
  onNotificationsGranted: () => () => {},
}));
vi.mock('@/lib/agenda', () => ({ reminderContent: (_n: Note, i: Insight) => ({ title: i.text, body: '' }) }));
vi.mock('@/lib/confirm', () => ({ confirm: async () => false }));
vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, d: unknown) => d, setJson: async () => {} }));
vi.mock('@/lib/settings', () => ({ getSettings: () => ({ reminderLeadMinutes: 15 }) }));
vi.mock('@/lib/notes', () => ({
  loadAllNotes: async () => notes,
  flushNoteSafe: async () => {},
  updateNote: (id: string, fn: (n: Note) => Partial<Note>) => {
    const n = notes.find((x) => x.id === id)!;
    n.insights = fn(n).insights ?? n.insights;
    for (const i of n.insights) patches[i.id] = i;
  },
}));

const { reminderNotificationId, syncReminders } = await import('@/lib/reminders');

const iso = (msFromNow: number) => {
  const d = new Date(Date.now() + msFromNow);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
};
const H = 3_600_000;
const ins = (over: Partial<Insight>): Insight => ({ id: 'x', kind: 'reminder', text: 'Is', status: 'open', due: iso(3 * H), createdAt: 0, ...over }) as Insight;
const note = (insights: Insight[], over: Partial<Note> = {}): Note => ({ id: 'n1', title: 'Not', insights, ...over }) as Note;

beforeEach(() => {
  scheduled.length = 0;
  cancelled.length = 0;
  permission = 'granted';
  for (const k of Object.keys(patches)) delete patches[k];
});

describe('syncReminders', () => {
  it('izin yoksa hicbir sey kurmaz ve izin sormaz', async () => {
    permission = 'ask';
    notes = [note([ins({ id: 'a' })])];
    await syncReminders();
    expect(scheduled).toEqual([]);
  });

  it('acik ve zamani gelmemis hatirlaticiyi sabit kimlikle, onceden-hatirlatma suresini dusup kurar', async () => {
    const due = iso(3 * H);
    notes = [note([ins({ id: 'a', due })])];
    await syncReminders();
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].identifier).toBe(reminderNotificationId('a'));
    expect(new Date(due).getTime() - scheduled[0].date.getTime()).toBe(15 * 60_000);
    expect(patches.a.notificationId).toBe(reminderNotificationId('a'));
  });

  it('eski surumun rastgele kimlikli bildirimini kaldirir (cift bildirim olmaz)', async () => {
    notes = [note([ins({ id: 'a', notificationId: 'eski-rastgele' })])];
    await syncReminders();
    expect(cancelled).toContain('eski-rastgele');
    expect(scheduled.map((s) => s.identifier)).toEqual([reminderNotificationId('a')]);
  });

  it('tamamlanan ya da zamani gecen isin bildirimini kaldirir', async () => {
    notes = [
      note([
        ins({ id: 'bitti', status: 'done', notificationId: reminderNotificationId('bitti') }),
        ins({ id: 'gecmis', due: iso(-H), notificationId: reminderNotificationId('gecmis') }),
      ]),
    ];
    await syncReminders();
    expect(scheduled).toEqual([]);
    expect(cancelled).toEqual(expect.arrayContaining([reminderNotificationId('bitti'), reminderNotificationId('gecmis')]));
    expect(patches.bitti.notificationId).toBeUndefined();
    expect(patches.gecmis.notificationId).toBeUndefined();
  });

  it('ornek nottaki hazir islere bildirim kurmaz; kullanicinin orada ekledigine kurar', async () => {
    notes = [note([ins({ id: 'ornek' }), ins({ id: 'elle', manual: true })], { sample: true })];
    await syncReminders();
    expect(scheduled.map((s) => s.identifier)).toEqual([reminderNotificationId('elle')]);
  });

  it('soru ve kararlara bildirim kurmaz', async () => {
    notes = [note([ins({ id: 'q', kind: 'question' }), ins({ id: 'k', kind: 'decision' })])];
    await syncReminders();
    expect(scheduled).toEqual([]);
  });
});
