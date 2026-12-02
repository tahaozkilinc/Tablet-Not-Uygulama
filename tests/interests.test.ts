import { describe, expect, it } from 'vitest';

import { interestLine, mergeInterests } from '../src/lib/interests';

describe('gizli ilgi alanları', () => {
  it('konuları sayar, en sık geçenler öne çıkar', () => {
    let list = mergeInterests([], ['Vergi', 'e-ticaret'], 1);
    list = mergeInterests(list, ['vergi', 'futbol'], 2);
    expect(list[0]).toEqual({ topic: 'vergi', count: 2, last: 2 });
    expect(interestLine(list)).toBe('Notlarından anlaşılan ilgi alanları: vergi, futbol, e-ticaret');
  });
  it('hassas konuları saklamaz', () => {
    const list = mergeInterests([], ['sağlık sorunları', 'siyaset', 'din', 'proje yönetimi'], 1);
    expect(list.map((i) => i.topic)).toEqual(['proje yönetimi']);
  });
  it('en fazla 15 konu tutar', () => {
    const many = Array.from({ length: 30 }, (_, i) => `konu ${i}`);
    let list: ReturnType<typeof mergeInterests> = [];
    for (let i = 0; i < 6; i++) list = mergeInterests(list, many.slice(i * 5, i * 5 + 5), i);
    expect(list).toHaveLength(15);
  });
});
