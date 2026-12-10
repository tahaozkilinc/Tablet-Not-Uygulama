/**
 * Istek kirpmasi: uygulama yapay zeka sunucusuna gondermeden once her alani
 * sunucunun kabul ettigi sinira indirir. Boylece cok uzun bir not, uzun bir
 * sozluk ya da birikmis duzeltmeler "Eksik ya da gecersiz alanlar" hatasina
 * yol acmaz. Sinirlar server/validate.ts ile birebir ayni olmalidir.
 */
import { describe, expect, it } from 'vitest';

import { clampAnalyze, clampAnswer } from '../src/ai/remote';
import type { AnalyzeInput, AnswerInput } from '../src/ai/schema';

const img = (n: number) => 'A'.repeat(n);

function analyze(over: Partial<AnalyzeInput> = {}): AnalyzeInput {
  return {
    model: '',
    pageImages: [img(100)],
    personal: { profile: { name: 'Ada', role: 'Mudur', about: 'x' }, glossary: ['KDV'], corrections: 'a', calibrationSheet: null },
    now: '2026-12-05',
    meeting: null,
    previousText: null,
    typedText: null,
    ...over,
  };
}

describe('clampAnalyze', () => {
  it('en fazla 8 gorsel gider, fazlasi atilir', () => {
    const out = clampAnalyze(analyze({ pageImages: Array.from({ length: 20 }, () => img(50)) }));
    expect(out.pageImages).toHaveLength(8);
  });
  it('gecersiz ya da cok buyuk gorsel elenir', () => {
    const out = clampAnalyze(analyze({ pageImages: [img(100), img(3_000_001), 'kisa', 'not base64!!'] }));
    expect(out.pageImages).toEqual([img(100)]);
  });
  it('sozluk en fazla 300 terim ve her terim en fazla 60 karakter', () => {
    const glossary = Array.from({ length: 500 }, (_, i) => `terim-${i}-${'u'.repeat(80)}`);
    const out = clampAnalyze(analyze({ personal: { ...analyze().personal, glossary } }));
    expect(out.personal.glossary).toHaveLength(300);
    expect(out.personal.glossary.every((g) => g.length <= 60)).toBe(true);
  });
  it('onceki metin, yazilan metin ve duzeltmeler sinira kirpilir', () => {
    const out = clampAnalyze(
      analyze({
        previousText: 'p'.repeat(25_000),
        typedText: 't'.repeat(25_000),
        personal: { ...analyze().personal, corrections: 'c'.repeat(9000) },
      }),
    );
    expect(out.previousText).toHaveLength(20_000);
    expect(out.typedText).toHaveLength(20_000);
    expect(out.personal.corrections).toHaveLength(8000);
  });
  it('profil ve toplanti alanlari kirpilir, null degerler korunur', () => {
    const out = clampAnalyze(
      analyze({
        personal: { ...analyze().personal, profile: { name: 'n'.repeat(200), role: 'r'.repeat(300), about: 'a'.repeat(2000) } },
        meeting: { eventTitle: 'e'.repeat(400), start: 's', end: 'e', attendees: Array.from({ length: 80 }, () => 'Katılımcı'), location: null },
      }),
    );
    expect(out.personal.profile.name).toHaveLength(100);
    expect(out.personal.profile.role).toHaveLength(200);
    expect(out.personal.profile.about).toHaveLength(1000);
    expect(out.meeting?.eventTitle).toHaveLength(300);
    expect(out.meeting?.attendees).toHaveLength(40);
    expect(out.meeting?.location).toBeNull();
  });
  it('cok buyuk kalibrasyon gorseli sayfayi dusurur', () => {
    const out = clampAnalyze(analyze({ personal: { ...analyze().personal, calibrationSheet: { png: img(3_000_001), legend: 'x' } } }));
    expect(out.personal.calibrationSheet).toBeNull();
  });
});

function answer(over: Partial<AnswerInput> = {}): AnswerInput {
  return {
    model: '',
    question: 'KDV nedir?',
    kind: 'question',
    noteText: 'metin',
    noteTitle: 'baslik',
    now: '2026-12-05',
    webSearch: false,
    profile: { name: 'Ada', role: 'Mudur', about: 'x' },
    mcpServers: [],
    ...over,
  };
}

describe('clampAnswer', () => {
  it('soru, not metni ve basligi sinira kirpilir', () => {
    const out = clampAnswer(answer({ question: 'q'.repeat(3000), noteText: 'n'.repeat(25_000), noteTitle: 't'.repeat(400) }));
    expect(out.question).toHaveLength(2000);
    expect(out.noteText).toHaveLength(20_000);
    expect(out.noteTitle).toHaveLength(300);
  });
  it('en fazla 5 MCP sunucusu gider', () => {
    const mcpServers = Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, url: 'https://ornek.com' }));
    expect(clampAnswer(answer({ mcpServers })).mcpServers).toHaveLength(5);
  });
});
