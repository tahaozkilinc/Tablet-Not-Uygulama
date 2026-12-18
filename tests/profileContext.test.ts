/**
 * Profil > Ilgi alanlariniz: kullanicinin yazdigi kelimeler yapay zekaya giden
 * profile ve okumada tercih edilen yazilislara eklenir; notlardan ogrenilen
 * gizli ilgi alanlari ve terimler de arka planda gitmeye devam eder.
 */
import { describe, expect, it, vi } from 'vitest';

import type { Settings } from '../src/lib/settings';

vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, f: unknown) => f, setJson: async () => {} }));
vi.mock('@/lib/notes', () => ({ getNote: async () => null, updateNote: () => {}, flushNote: async () => {} }));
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
vi.mock('@/lib/answerNotify', () => ({ notifyAnswer: async () => {}, offerNotifications: async () => {}, setAnswerWorkCheck: () => {} }));
vi.mock('@/lib/auth', () => ({ accessToken: async () => 'token' }));
vi.mock('@/lib/config', () => ({ accountsEnabled: true, serverEnabled: true, config: { apiUrl: 'https://example.invalid' } }));
vi.mock('@/lib/settings', () => ({ getSettings: () => ({}), getApiKey: async () => null, getMcpToken: async () => null, updateSettings: async () => {} }));

const { promptProfile, readingGlossary } = await import('../src/ai');

function settings(profile: Partial<Settings['profile']>, rest: Partial<Settings> = {}): Settings {
  return {
    profile: { name: 'Ayşe Yılmaz', role: 'Finans Müdürü', company: 'Hatt A.Ş.', about: '', interests: [], ...profile },
    glossary: [],
    interests: [],
    ...rest,
  } as Settings;
}

describe('profil bağlamı', () => {
  it('yazılan ilgi alanları ve notlardan öğrenilenler birlikte gider', () => {
    const p = promptProfile(settings({ interests: ['vergi', 'ihracat'] }, { interests: [{ topic: 'e-ticaret', count: 3, last: 1 }] }));
    expect(p.name).toBe('Ayşe Yılmaz');
    expect(p.role).toBe('Finans Müdürü, Hatt A.Ş.');
    expect(p.about).toBe('Kendi belirttiği ilgi alanları: vergi, ihracat. Notlarından anlaşılan ilgi alanları: e-ticaret');
  });
  it('ilgi alanı yazılmadıysa yalnızca öğrenilenler gider', () => {
    const p = promptProfile(settings({}, { interests: [{ topic: 'futbol', count: 1, last: 1 }] }));
    expect(p.about).toBe('Notlarından anlaşılan ilgi alanları: futbol');
  });
  it('okumada yazılan kelimeler ve gizli terimler birlikte, tekrarsız kullanılır', () => {
    const g = readingGlossary(settings({ interests: ['KDV', 'futbol'] }, { glossary: ['kdv', 'Ahmet Bey'] }));
    expect(g).toEqual(['KDV', 'futbol', 'Ahmet Bey']);
  });
  it('eski kayıtta ilgi alanı alanı yoksa hata vermez', () => {
    const s = settings({}, { glossary: ['Ahmet Bey'] });
    delete (s.profile as Partial<Settings['profile']>).interests;
    expect(readingGlossary(s)).toEqual(['Ahmet Bey']);
    expect(promptProfile(s).about).toBe('');
  });
});
