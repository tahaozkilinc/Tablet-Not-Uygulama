import { describe, expect, it } from 'vitest';

import { isDismissed, mergeInsights } from '../src/lib/insights';

const item = (text: string, kind: 'question' | 'task' = 'question') => ({ kind, text, original: text, due: null, assignee: null });

describe('silinen sorular', () => {
  it('kagitta yazsa da yeniden eklenmez', () => {
    const r = mergeInsights([], [item('Dolar kuru kaç TL?'), item('Raporu cuma bitir', 'task')], 1, ['Dolar kuru kaç TL?']);
    expect(r.insights.map((i) => i.text)).toEqual(['Raporu cuma bitir']);
    expect(r.added).toHaveLength(1);
  });

  it('benzer okunuş da silinmiş sayılır, farklı soru sayılmaz', () => {
    expect(isDismissed(item('dolar kuru kaç tl'), ['Dolar kuru kaç TL?'])).toBe(true);
    expect(isDismissed(item('Euro kuru kaç TL?'), ['Dolar kuru kaç TL?'])).toBe(false);
  });
});
