import { describe, expect, it } from 'vitest';

import { addOwnInterests, interestLine, MAX_OWN_INTERESTS, mergeInterests, ownInterestLine, splitInterestDraft } from '../src/lib/interests';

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

describe('kullanıcının yazdığı ilgi alanları', () => {
  it('boşluk bırakılan kelime kaydedilir, yazılmakta olan kutuda kalır', () => {
    expect(splitInterestDraft('finans')).toEqual({ words: [], rest: 'finans' });
    expect(splitInterestDraft('finans ')).toEqual({ words: ['finans'], rest: '' });
    expect(splitInterestDraft('finans vergi fut')).toEqual({ words: ['finans', 'vergi'], rest: 'fut' });
    expect(splitInterestDraft(' ')).toEqual({ words: [], rest: '' });
  });
  it('virgül gerekmez; yazılırsa ya da noktalama varsa temizlenir', () => {
    expect(splitInterestDraft('vergi,futbol, ')).toEqual({ words: ['vergi', 'futbol'], rest: '' });
    expect(addOwnInterests([], ['#futbol.', '"KDV"'])).toEqual(['futbol', 'KDV']);
  });
  it('aynı kelime iki kez eklenmez, sıra korunur', () => {
    let list = addOwnInterests([], ['Finans', 'vergi']);
    list = addOwnInterests(list, ['finans', 'İhracat', 'VERGİ']);
    expect(list).toEqual(['Finans', 'vergi', 'İhracat']);
  });
  it('en fazla sınır kadar kelime tutar ve tuhaf değerleri atar', () => {
    const many = Array.from({ length: MAX_OWN_INTERESTS + 10 }, (_, i) => `konu${i}`);
    expect(addOwnInterests([], many)).toHaveLength(MAX_OWN_INTERESTS);
    expect(addOwnInterests([], [42, null, '', 'tamam'])).toEqual(['tamam']);
    expect(addOwnInterests([], ['a'.repeat(80)])[0]).toHaveLength(40);
  });
  it('yapay zekaya giden satır', () => {
    expect(ownInterestLine(['finans', 'futbol'])).toBe('Kendi belirttiği ilgi alanları: finans, futbol');
    expect(ownInterestLine([])).toBe('');
    expect(ownInterestLine(undefined)).toBe('');
  });
});
