/** Yapay zeka cevabinin dogrulanmasi (zod olmadan, elle yazilmis sema). */
import { describe, expect, it } from 'vitest';

import { ANALYSIS_JSON_SCHEMA, parseAnalysis } from '@/ai/schema';

const ok = {
  title: 'Baslik',
  text: 'Metin',
  summary: 'Ozet',
  items: [{ kind: 'question', text: 'Soru?', original: 'soru', due: '2026-12-05T10:00:00+03:00', assignee: null }],
  uncertain: [{ read: 'Ahmet', alternatives: ['Ahmed'] }],
  newTerms: [],
  topics: ['vergi'],
};

describe('parseAnalysis', () => {
  it('gecerli cevabi oldugu gibi dondurur, fazla alanlari atar', () => {
    expect(parseAnalysis({ ...ok, fazla: 1, items: [{ ...ok.items[0], extra: true }] })).toEqual(ok);
  });
  it('konu listesi yoksa bos sayar; tarih ve kisi yoksa null sayar', () => {
    const { topics: _t, ...noTopics } = ok;
    expect(parseAnalysis(noTopics)?.topics).toEqual([]);
    const item = { kind: 'task', text: 'Is', original: 'is' };
    expect(parseAnalysis({ ...ok, items: [item] })?.items[0]).toEqual({ ...item, due: null, assignee: null });
  });
  it('bicimsiz cevaplari reddeder', () => {
    expect(parseAnalysis(null)).toBeNull();
    expect(parseAnalysis('metin')).toBeNull();
    expect(parseAnalysis({ ...ok, title: 5 })).toBeNull();
    expect(parseAnalysis({ ...ok, items: [{ ...ok.items[0], kind: 'baska' }] })).toBeNull();
    expect(parseAnalysis({ ...ok, items: [{ ...ok.items[0], due: 5 }] })).toBeNull();
    expect(parseAnalysis({ ...ok, newTerms: [1] })).toBeNull();
    expect(parseAnalysis({ ...ok, uncertain: [{ read: 'x' }] })).toBeNull();
  });
  it('sema kati: her nesnede butun alanlar zorunlu ve fazladan alan yok', () => {
    const walk = (s: Record<string, unknown>): void => {
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false);
        expect([...(s.required as string[])].sort()).toEqual(Object.keys(s.properties as object).sort());
        for (const v of Object.values(s.properties as Record<string, Record<string, unknown>>)) walk(v);
      }
      if (s.type === 'array') walk(s.items as Record<string, unknown>);
    };
    walk(ANALYSIS_JSON_SCHEMA as unknown as Record<string, unknown>);
  });
});
