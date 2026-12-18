/**
 * Cevap bildirimi: her soru icin ayri bildirim gonderilmez. O sirada cevaplanan
 * butun sorular bitince tek "Sorulariniz cevaplanmistir" bildirimi gider; yenisi
 * oncekinin yerine gecer (sabit kimlik).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Note } from '@/lib/types';

type Req = { identifier?: string; content: { title: string; body: string; data: Record<string, unknown> } };
const sent: Req[] = [];
let appState = 'background';
const notes: Record<string, Note> = {};

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    get currentState() {
      return appState;
    },
  },
  Linking: { openSettings: async () => {} },
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
  requestPermissionsAsync: async () => ({ granted: true }),
  setNotificationChannelAsync: async () => null,
  scheduleNotificationAsync: async (req: Req) => {
    sent.push(req);
    return req.identifier ?? 'x';
  },
}));
vi.mock('@/lib/notes', () => ({ getNote: async (id: string) => notes[id] ?? null }));
vi.mock('@/lib/settings', () => ({ getSettings: () => ({ answerNotifications: true }) }));
vi.mock('@/lib/confirm', () => ({ confirm: async () => true }));
vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, f: unknown) => f, setJson: async () => {} }));

const { ANSWERS_NOTIFICATION_ID, flushAnswers, notifyAnswer, setAnswerWorkCheck, setVisibleNote } = await import('@/lib/answerNotify');

const answered = (id: string, title: string, qs: string[]): Note =>
  ({
    id,
    title,
    insights: qs.map((q) => ({ id: q, kind: 'question', text: q, original: q, due: null, assignee: null, status: 'answered', answer: 'Cevap', createdAt: 1 })),
  }) as unknown as Note;

describe('cevap bildirimi', () => {
  beforeEach(() => {
    sent.length = 0;
    appState = 'background';
    setVisibleNote(null);
    setAnswerWorkCheck(() => false);
    for (const k of Object.keys(notes)) delete notes[k];
  });

  it('ayni anda cevaplanan sorular icin tek bildirim gider', async () => {
    notes.n1 = answered('n1', 'Butce toplantisi', ['a', 'b', 'c']);
    await notifyAnswer('n1', 'a');
    await notifyAnswer('n1', 'b');
    await notifyAnswer('n1', 'c');
    expect(sent).toHaveLength(0);
    await flushAnswers();
    expect(sent).toHaveLength(1);
    expect(sent[0].identifier).toBe(ANSWERS_NOTIFICATION_ID);
    expect(sent[0].content.title).toBe('Sorularınız cevaplanmıştır');
    expect(sent[0].content.body).toContain('3 sorunun');
    expect(sent[0].content.data).toEqual({ noteId: 'n1' });
  });

  it('baska sorular hala cevaplaniyorsa beklenir, hepsi bitince tek bildirim', async () => {
    notes.n1 = answered('n1', 'Toplanti', ['a', 'b']);
    let busy = true;
    setAnswerWorkCheck(() => busy);
    await notifyAnswer('n1', 'a');
    await flushAnswers();
    expect(sent).toHaveLength(0);
    await notifyAnswer('n1', 'b');
    busy = false;
    await flushAnswers();
    expect(sent).toHaveLength(1);
    expect(sent[0].content.body).toContain('2 sorunun');
  });

  it('tek soru: tekil baslik; birden cok not: not listesi acilir', async () => {
    notes.n1 = answered('n1', '', ['a']);
    await notifyAnswer('n1', 'a');
    await flushAnswers();
    expect(sent[0].content.title).toBe('Sorunuz cevaplanmıştır');

    notes.n2 = answered('n2', 'Satis', ['b']);
    await notifyAnswer('n1', 'a');
    await notifyAnswer('n2', 'b');
    await flushAnswers();
    expect(sent[1].content.title).toBe('Sorularınız cevaplanmıştır');
    expect(sent[1].content.data).toEqual({ route: '/' });
    // Yeni bildirim oncekinin yerine gecer.
    expect(sent[1].identifier).toBe(sent[0].identifier);
  });

  it('not ekrandaysa bildirim gitmez', async () => {
    notes.n1 = answered('n1', 'Toplanti', ['a']);
    appState = 'active';
    setVisibleNote('n1');
    await notifyAnswer('n1', 'a');
    await flushAnswers();
    expect(sent).toHaveLength(0);
  });
});
