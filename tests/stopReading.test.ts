/**
 * Okumayi durdurmak: suren okuma hemen biter, gelen sonuc nota yazilmaz ve
 * sonra baslatilan okuma normal calisir.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnalysisResult } from '../src/ai/schema';
import type { Note } from '../src/lib/types';

const note = {
  id: 'n1',
  title: '',
  createdAt: 1,
  updatedAt: 1,
  height: 1000,
  strokes: [],
  texts: [{ id: 't1', x: 40, y: 64, text: 'Toplanti notu', t: 5, color: '#000' }],
  analysis: null,
  insights: [],
} as unknown as Note;

const updates: unknown[] = [];
let pending: { resolve: (r: AnalysisResult) => void }[] = [];

vi.mock('@/lib/notes', () => ({
  getNote: async () => note,
  updateNote: (_id: string, patch: unknown) => updates.push(patch),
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
vi.mock('@/lib/account', () => ({ featuresActive: () => false, promptGuestSignup: async () => {}, refreshGuestUsage: async () => {} }));
vi.mock('@/lib/answerNotify', () => ({ notifyAnswer: async () => {}, offerNotifications: async () => {}, setAnswerWorkCheck: () => {} }));
vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, f: unknown) => f, setJson: async () => {} }));
vi.mock('@/lib/auth', () => ({ accessToken: async () => 'token' }));
vi.mock('@/lib/config', () => ({ accountsEnabled: true, serverEnabled: true, config: { apiUrl: 'https://example.invalid' } }));
vi.mock('@/lib/settings', () => ({
  getSettings: () => ({ useOwnAi: false, profile: { name: '', role: '', company: '', about: '' }, glossary: [], interests: [], autoAnswer: false }),
  getApiKey: async () => null,
  getMcpToken: async () => null,
  updateSettings: async () => {},
}));
vi.mock('../src/ai/remote', () => ({
  analyzeRemote: () => new Promise<AnalysisResult>((resolve) => pending.push({ resolve })),
  answerRemote: async () => ({}),
  listModelsRemote: async () => [],
}));

const result = (text: string) => ({ title: 'Baslik', text, summary: 'Ozet', uncertain: [], items: [], newTerms: [] }) as unknown as AnalysisResult;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('okumayi durdurma', () => {
  beforeEach(() => {
    updates.length = 0;
    pending = [];
  });

  it('durdurulan okuma hemen biter ve sonucu nota yazilmaz', async () => {
    const ai = await import('../src/ai');
    const done = ai.readNote('n1');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    ai.stopReading('n1');
    await done;
    // Sunucunun cevabi durdurduktan sonra gelse de nota islenmez.
    pending[0].resolve(result('gec gelen'));
    await tick();
    expect(updates).toHaveLength(0);

    // Sonra baslatilan okuma normal calisir.
    const again = ai.readNote('n1');
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1].resolve(result('yeni okuma'));
    await again;
    expect(updates).toHaveLength(1);
    expect(JSON.stringify(updates[0])).toContain('yeni okuma');
  });
});
