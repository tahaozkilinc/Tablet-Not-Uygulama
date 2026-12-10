/** Not dosyalarinin kucuk tutulmasi: kalem noktalari kisa metne cevrilir, eski bicim de okunur. */
import { describe, expect, it } from 'vitest';

import sample from '@/lib/sampleInk.json';
import { decodeNote, decodePoints, encodeNote, encodePoints } from '@/lib/noteCodec';
import type { Note } from '@/lib/types';

function note(strokes: number[][]): Note {
  return {
    id: 'n_test',
    title: 'Deneme',
    createdAt: 1,
    updatedAt: 2,
    height: 1600,
    strokes: strokes.map((points, i) => ({ id: `s${i}`, color: '#1C1C1E', width: 2.6, points, t: 1000 + i })),
    texts: [{ id: 't1', x: 10, y: 64, text: 'Merhaba', color: '#000', t: 5 }],
    analysis: null,
    insights: [],
    meeting: null,
    textEdited: false,
  };
}

// Ornek el yazisi, uygulamadaki gibi sayfa birimine olceklenip 0,1'e yuvarlanmis.
const sampleStrokes = (sample as { scale: number; strokes: number[][] }).strokes.map((s) =>
  s.map((v) => Math.round((v * 1.37 + 0.123) * 10) / 10),
);

describe('kalem noktalari', () => {
  it('0,1 hassasiyetle aynen geri okunur (negatif, buyuk ve ondalikli sayilar)', () => {
    const pts = [0, 0, 12.3, -4.5, 999.9, 100000.1, -0.1, 0.1, 523.4, 523.4, 3e7, -3e7];
    expect(decodePoints(encodePoints(pts))).toEqual(pts);
  });

  it('rastgele darbeler bozulmadan doner', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 50; k++) {
      const pts: number[] = [];
      let x = rnd() * 1000;
      let y = rnd() * 5000;
      for (let i = 0; i < 200; i++) {
        x += (rnd() - 0.5) * 20;
        y += (rnd() - 0.5) * 20;
        pts.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
      }
      expect(decodePoints(encodePoints(pts))).toEqual(pts);
    }
  });

  it('bozuk veri hata verir', () => {
    expect(() => decodePoints('A*')).toThrow();
    expect(() => decodePoints('g')).toThrow(); // devami var ama bitti
    expect(() => decodePoints('A')).toThrow(); // tek koordinat
    expect(decodePoints('')).toEqual([]);
  });
});

describe('not dosyasi', () => {
  it('yeni bicimde kaydedilen not aynen geri okunur', () => {
    const n = note(sampleStrokes);
    const stored = JSON.parse(JSON.stringify(encodeNote(n)));
    expect(stored.v).toBe(2);
    expect(Array.isArray(stored.strokes[0])).toBe(true);
    expect(decodeNote(stored)).toEqual(n);
  });

  it('eski bicimdeki (points dizili) not da okunur', () => {
    const n = note(sampleStrokes.slice(0, 3));
    expect(decodeNote(JSON.parse(JSON.stringify(n)))).toEqual(n);
  });

  it('el yazili not dosyasi en az ucte bire yakin kuculur', () => {
    const n = note(sampleStrokes);
    const before = JSON.stringify(n).length;
    const after = JSON.stringify(encodeNote(n)).length;
    expect(after / before).toBeLessThan(0.4);
  });

  it('bozuk darbe notun geri kalanini engellemez; not olmayan veri reddedilir', () => {
    const stored = JSON.parse(JSON.stringify(encodeNote(note(sampleStrokes.slice(0, 2)))));
    stored.strokes[0][4] = '***';
    expect(decodeNote(stored)?.strokes).toHaveLength(1);
    expect(decodeNote(null)).toBeNull();
    expect(decodeNote({ title: 'x' })).toBeNull();
  });

  it('eski surumden kalan eksik alanlar tamamlanir', () => {
    const n = decodeNote({ id: 'a', title: 'x', strokes: [] });
    expect(n?.insights).toEqual([]);
    expect(n?.textEdited).toBe(false);
  });
});
