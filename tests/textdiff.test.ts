import { describe, expect, it } from 'vitest';

import { diffWords, mergeCorrections } from '@/lib/textdiff';

describe('diffWords', () => {
  it('finds replaced words', () => {
    expect(diffWords('KDV ne denek?', 'KDV ne demek?')).toEqual([{ read: 'denek', correct: 'demek' }]);
  });
  it('finds multi-word replacements', () => {
    expect(diffWords('istatistik verileri arastir', 'istatistiki verileri araştır')).toEqual([
      { read: 'istatistik', correct: 'istatistiki' },
      { read: 'arastir', correct: 'araştır' },
    ]);
  });
  it('records case-only corrections', () => {
    expect(diffWords('toplantı ahmet ile', 'toplantı Ahmet ile')).toEqual([{ read: 'ahmet', correct: 'Ahmet' }]);
  });
  it('ignores pure insertions and deletions', () => {
    expect(diffWords('bir iki', 'bir iki üç')).toEqual([]);
    expect(diffWords('bir iki üç', 'bir üç')).toEqual([]);
  });
  it('returns nothing for identical text', () => {
    expect(diffWords('aynı metin', 'aynı metin')).toEqual([]);
  });
});

describe('mergeCorrections', () => {
  it('counts repeats and sorts by frequency', () => {
    let list = mergeCorrections([], [{ read: 'a', correct: 'b' }], 1);
    list = mergeCorrections(list, [{ read: 'c', correct: 'd' }], 2);
    list = mergeCorrections(list, [{ read: 'c', correct: 'd' }], 3);
    expect(list[0]).toMatchObject({ read: 'c', correct: 'd', count: 2, lastSeen: 3 });
    expect(list[1]).toMatchObject({ read: 'a', correct: 'b', count: 1 });
  });
});
