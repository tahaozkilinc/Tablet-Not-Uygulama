/**
 * Internetsiz calisma: yazilan not internet yokken okunamazsa bekleyen listeye
 * girer; baglanti gelince okunur, bulunan sorular cevaplanir. Internet yokken
 * cevaplanamayan soru da baglanti gelince cevaplanir. Okumayi durdurmak notu
 * listeden cikarir.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiError } from '../src/ai/claude';
import type { AnalysisResult } from '../src/ai/schema';
import type { Insight, Note } from '../src/lib/types';

let note: Note;
const kv = new Map<string, unknown>();
let online = false;
const analyzeCalls: number[] = [];
const notified: string[] = [];

vi.mock('@/lib/kv', () => ({
  getJson: async (k: string, f: unknown) => (kv.has(k) ? structuredClone(kv.get(k)) : f),
  setJson: async (k: string, v: unknown) => {
    kv.set(k, structuredClone(v));
  },
}));
vi.mock('@/lib/notes', () => ({
  getNote: async (id: string) => (id === note.id ? note : null),
  updateNote: (_id: string, patch: Partial<Note> | ((n: Note) => Partial<Note>)) => {
    note = { ...note, ...(typeof patch === 'function' ? patch(note) : patch) };
  },
  flushNote: async () => {},
}));
vi.mock('@/lib/render', () => ({ renderNoteImageParts: () => [], renderCalibrationSheet: () => null, renderStrokesPng: () => null }));
vi.mock('@/lib/calibration', () => ({
  addCorrections: async () => {},
  correctionHints: () => [],
  getCalibration: () => ({ samples: {} }),
  loadCalibration: async () => ({ samples: {} }),
  setSheet: async () => {},
}));
vi.mock('@/lib/reminders', () => ({ addToSystem: async () => null, cancelReminder: async () => {}, scheduleReminder: async () => null }));
vi.mock('@/lib/lasso', () => ({ researchQuery: () => '', selectedTypedText: () => '' }));
vi.mock('@/lib/account', () => ({ featuresActive: () => true, loadProfile: async () => null, promptGuestSignup: async () => {}, refreshGuestUsage: async () => {} }));
vi.mock('@/lib/answerNotify', () => ({
  notifyAnswer: async (_n: string, insightId: string) => {
    notified.push(insightId);
  },
  offerNotifications: async () => {},
  setAnswerWorkCheck: () => {},
}));
vi.mock('@/lib/auth', () => ({ accessToken: async () => 'token' }));
vi.mock('@/lib/config', () => ({ accountsEnabled: true, serverEnabled: true, config: { apiUrl: 'https://example.invalid' } }));
vi.mock('@/lib/settings', () => ({
  getSettings: () => ({
    useOwnAi: false,
    profile: { name: '', role: '', company: '', about: '', interests: [] },
    glossary: [],
    interests: [],
    autoAnswer: true,
    webSearch: false,
    mcpServers: [],
    research: { mode: 'builtin', serverId: null, tool: null, argName: '', sendContext: true },
  }),
  getApiKey: async () => null,
  getMcpToken: async () => null,
  updateSettings: async () => {},
}));
vi.mock('../src/ai/remote', () => ({
  analyzeRemote: async () => {
    analyzeCalls.push(Date.now());
    if (!online) throw new AiError('Sunucuya baglanilamadi.', 'network');
    return {
      title: 'Toplanti',
      text: 'KDV orani ne?',
      summary: 'Ozet',
      uncertain: [],
      items: [{ kind: 'question', text: 'KDV orani ne?', original: 'KDV orani ne?', due: null, assignee: null }],
      newTerms: [],
      topics: [],
    } satisfies AnalysisResult;
  },
  answerRemote: async () => {
    if (!online) throw new AiError('Sunucuya baglanilamadi.', 'network');
    return { answer: 'Yuzde 20', sources: [] };
  },
  // Cevap yolu artik AKIS kullanir: cevrimdisi ag hatasi verir, cevrimici parcayi yazar.
  answerStreamRemote: async (_base: string, _token: string, _input: unknown, onDelta: (full: string) => void) => {
    if (!online) throw new AiError('Sunucuya baglanilamadi.', 'network');
    onDelta('Yuzde 20');
    return { answer: 'Yuzde 20', sources: [] };
  },
  StreamUnsupported: class StreamUnsupported extends Error {},
  listModelsRemote: async () => [],
}));

const ai = await import('../src/ai');
const { pendingWork, resetPendingForTests } = await import('../src/ai/pending');

const fresh = (): Note =>
  ({
    id: 'n1',
    title: '',
    createdAt: 1,
    updatedAt: 1,
    height: 1000,
    strokes: [],
    texts: [{ id: 't1', x: 40, y: 64, text: 'KDV orani ne?', t: 5, color: '#000' }],
    analysis: null,
    insights: [],
  }) as unknown as Note;

describe('internetsiz calisma', () => {
  beforeEach(() => {
    kv.clear();
    resetPendingForTests();
    note = fresh();
    online = false;
    analyzeCalls.length = 0;
    notified.length = 0;
  });

  it('internet yokken okunamayan not baglanti gelince okunur ve sorusu cevaplanir', async () => {
    ai.queueRead('n1');
    await ai.readNote('n1');
    expect(note.analysis).toBeNull();
    expect((await pendingWork()).reads).toEqual(['n1']);

    // Uygulama kapanip acilsa da liste cihazda kalir.
    resetPendingForTests();
    expect((await pendingWork()).reads).toEqual(['n1']);

    online = true;
    await ai.resumePendingWork();
    expect(note.analysis?.text).toBe('KDV orani ne?');
    expect((await pendingWork()).reads).toEqual([]);
    await vi.waitFor(() => expect(note.insights[0]?.status).toBe('answered'));
    expect(note.insights[0].answer).toBe('Yuzde 20');
    expect(notified).toHaveLength(1);
  });

  it('baglanti hala yoksa her denemede bir kez denenir ve not listede kalir', async () => {
    ai.queueRead('n1');
    await ai.resumePendingWork();
    await ai.resumePendingWork();
    expect(analyzeCalls).toHaveLength(2);
    expect((await pendingWork()).reads).toEqual(['n1']);
  });

  it('okunmus ve yeni yazisi olmayan not listeden duser', async () => {
    note = { ...fresh(), analysis: { title: '', text: 'x', rawText: 'x', summary: '', uncertain: [], analyzedAt: 1, strokesUntil: 5 } } as Note;
    ai.queueRead('n1');
    online = true;
    await ai.resumePendingWork();
    expect(analyzeCalls).toHaveLength(0);
    expect((await pendingWork()).reads).toEqual([]);
  });

  it('internet yokken cevaplanamayan soru baglanti gelince cevaplanir', async () => {
    const q: Insight = { id: 'q1', kind: 'question', text: 'KDV orani ne?', original: 'KDV orani ne?', due: null, assignee: null, status: 'open', createdAt: 1 };
    note = { ...fresh(), insights: [q], analysis: { title: '', text: 'KDV orani ne?', rawText: '', summary: '', uncertain: [], analyzedAt: 1, strokesUntil: 5 } } as Note;
    await ai.answerInsight('n1', 'q1');
    expect(note.insights[0].status).toBe('error');
    expect(note.insights[0].answer).toContain('İnternet bağlantısı yok');
    expect((await pendingWork()).answers).toEqual([{ noteId: 'n1', insightId: 'q1' }]);

    online = true;
    await ai.resumePendingWork();
    expect(note.insights[0].status).toBe('answered');
    expect((await pendingWork()).answers).toEqual([]);
    expect(notified).toEqual(['q1']);
  });

  it('okumayi durdurmak notu bekleyen listeden cikarir', async () => {
    ai.queueRead('n1');
    await vi.waitFor(async () => expect((await pendingWork()).reads).toEqual(['n1']));
    ai.stopReading('n1');
    await vi.waitFor(async () => expect((await pendingWork()).reads).toEqual([]));
  });
});
