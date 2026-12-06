/** Kullanicinin duzelttigi ve elle ekledigi hatirlaticilar yeniden okumada korunur. */
import { describe, expect, it } from 'vitest';

import { mergeInsights } from '@/lib/insights';
import type { Insight } from '@/lib/types';

const base = (over: Partial<Insight>): Insight => ({
  id: 'i1',
  kind: 'task',
  text: 'Raporu cuma gonder',
  original: 'raporu cuma gonder',
  due: '2026-12-04T17:00:00+03:00',
  assignee: null,
  status: 'open',
  createdAt: 1,
  ...over,
});

describe('duzenlenen hatirlaticilar', () => {
  it('duzeltilen metin ve not yapay zekanin okumasiyla ezilmez', () => {
    const ex = base({ text: 'Raporu cuma 15:00 gonder, Ayse de gorsun', detail: 'ekleri unutma', edited: true });
    const r = mergeInsights([ex], [{ kind: 'task', text: 'Raporu cuma gönder', original: 'raporu cuma gonder', due: '2026-12-05T17:00:00+03:00', assignee: null }]);
    expect(r.insights).toHaveLength(1);
    expect(r.insights[0].text).toBe('Raporu cuma 15:00 gonder, Ayse de gorsun');
    expect(r.insights[0].detail).toBe('ekleri unutma');
    expect(r.insights[0].due).toBe('2026-12-04T17:00:00+03:00');
  });

  it('elle eklenen hatirlatici kagitta yazmasa da silinmez', () => {
    const manual = base({ id: 'm1', text: 'Mehmeti ara', original: 'Mehmeti ara', manual: true, edited: true });
    const r = mergeInsights([manual], []);
    expect(r.insights.map((i) => i.id)).toEqual(['m1']);
    expect(r.removed).toHaveLength(0);
  });

  it('duzenlenmemis ve kagittan silinmis acik gorev kaldirilir', () => {
    const r = mergeInsights([base({})], []);
    expect(r.insights).toHaveLength(0);
    expect(r.removed).toHaveLength(1);
  });
});
