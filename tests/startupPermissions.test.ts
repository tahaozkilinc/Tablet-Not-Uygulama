/**
 * Ilk acilista bildirim ve takvim izni: bir kez, kisa bir aciklamayla; yalnizca
 * henuz sorulmamis izinler istenir, reddedilirse israr edilmez.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let notif = 'ask';
let cal = 'ask';
let answer = true;
const kv = new Map<string, unknown>();
const asked: { title: string; message: string }[] = [];
const calls: string[] = [];

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: { currentState: 'active' } }));
vi.mock('@/lib/answerNotify', () => ({
  notificationPermission: async () => notif,
  requestNotifications: async () => {
    calls.push('bildirim');
    return true;
  },
  markNotificationsOffered: async () => {
    calls.push('reddedildi');
  },
}));
vi.mock('@/lib/calendarAccess', () => ({
  calendarAccess: async () => cal,
  requestCalendarAccess: async () => {
    calls.push('takvim');
    return 'granted';
  },
}));
vi.mock('@/lib/confirm', () => ({
  confirm: async (title: string, message: string) => {
    asked.push({ title, message });
    return answer;
  },
}));
vi.mock('@/lib/kv', () => ({
  getJson: async (k: string, d: unknown) => (kv.has(k) ? kv.get(k) : d),
  setJson: async (k: string, v: unknown) => {
    kv.set(k, v);
  },
}));
vi.mock('@/lib/reminders', () => ({
  syncReminders: async () => {
    calls.push('kur');
  },
}));

const { askStartupPermissions } = await import('@/lib/startupPermissions');

beforeEach(() => {
  notif = 'ask';
  cal = 'ask';
  answer = true;
  kv.clear();
  asked.length = 0;
  calls.length = 0;
});

describe('askStartupPermissions', () => {
  it('iki izni tek aciklamayla ister, sonra hatirlatmalari kurar', async () => {
    await askStartupPermissions();
    expect(asked).toHaveLength(1);
    expect(asked[0].title).toBe('Bildirim ve takvim izni');
    expect(asked[0].message).toContain("Ayarlar'dan kapatabilirsiniz");
    expect(calls).toEqual(['bildirim', 'takvim', 'kur']);
  });

  it('yalnizca bir kez sorar', async () => {
    await askStartupPermissions();
    await askStartupPermissions();
    expect(asked).toHaveLength(1);
  });

  it('yalnizca eksik izni ister', async () => {
    notif = 'granted';
    await askStartupPermissions();
    expect(asked[0].title).toBe('Takvim izni');
    expect(calls).toEqual(['takvim', 'kur']);
  });

  it('izinler tamsa ya da kalici olarak kapatildiysa hic sormaz', async () => {
    notif = 'granted';
    cal = 'blocked';
    await askStartupPermissions();
    expect(asked).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('"Simdi degil" denirse telefonun izin penceresi acilmaz ve bir daha sorulmaz', async () => {
    answer = false;
    await askStartupPermissions();
    expect(calls).toEqual(['reddedildi']);
    answer = true;
    await askStartupPermissions();
    expect(asked).toHaveLength(1);
  });
});
