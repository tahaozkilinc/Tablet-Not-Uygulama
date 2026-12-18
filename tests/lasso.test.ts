/**
 * Kalem tusuyla secim: daire icine alma, alti cizme, dokunma ve okunan
 * secimden arastirma sorusu.
 */
import { describe, expect, it } from 'vitest';

import { lassoShape, researchQuery, selectedTypedText, selectionFromLasso } from '@/lib/lasso';
import type { NoteText, Stroke } from '@/lib/types';

const stroke = (id: string, x: number, y: number, w = 40, h = 30): Stroke => ({
  id,
  color: '#000',
  width: 2,
  t: 0,
  // Kucuk bir zikzak: bir harf / kelime parcasi.
  points: [x, y, x + w * 0.25, y + h, x + w * 0.5, y, x + w * 0.75, y + h, x + w, y],
});

function circle(cx: number, cy: number, rx: number, ry: number, n = 24): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
  }
  return out;
}

const text = (id: string, x: number, y: number, t: string): NoteText => ({ id, x, y, text: t, color: '#000', size: 28, t: 0 });

describe('kalem tusuyla secim', () => {
  // Iki satir: ust satirda "a" ve "b" (y ~ 140), alt satirda "c" (y ~ 270).
  const strokes = [stroke('a', 120, 130), stroke('b', 180, 130), stroke('c', 120, 260)];

  it('daire icine alinan darbeler secilir, disaridakiler secilmez', () => {
    const sel = selectionFromLasso(circle(170, 145, 90, 45), strokes);
    expect(sel.strokes.map((s) => s.id).sort()).toEqual(['a', 'b']);
  });

  it('yarisindan azi icerde kalan darbe secilmez', () => {
    // Daire yalnizca "b"nin sol ucuna degiyor.
    const sel = selectionFromLasso(circle(130, 145, 30, 40), strokes);
    expect(sel.strokes.map((s) => s.id)).toEqual(['a']);
  });

  it('alti cizilen satir secilir (alttaki satir secilmez)', () => {
    const line = [110, 172, 160, 174, 230, 173];
    expect(lassoShape(line)).toBe('underline');
    const sel = selectionFromLasso(line, strokes);
    expect(sel.strokes.map((s) => s.id).sort()).toEqual(['a', 'b']);
  });

  it('dokunus, dokunulan kelimeyi ve ayni satirdaki komsusunu secer', () => {
    const tap = [140, 145, 142, 146];
    expect(lassoShape(tap)).toBe('tap');
    const sel = selectionFromLasso(tap, strokes);
    expect(sel.strokes.map((s) => s.id).sort()).toEqual(['a', 'b']);
  });

  it('bos yere cizilen daire hicbir sey secmez', () => {
    expect(selectionFromLasso(circle(700, 700, 60, 40), strokes).strokes).toEqual([]);
    expect(selectionFromLasso([], strokes).strokes).toEqual([]);
  });

  it('klavyeyle yazilan kutular da secilir; bos kutu secilmez', () => {
    const texts = [text('t1', 120, 128, 'KDV oranı'), text('t2', 600, 128, 'uzak'), text('t3', 130, 130, '  ')];
    const sel = selectionFromLasso(circle(200, 150, 120, 50), [], texts);
    expect(sel.texts.map((t) => t.id)).toEqual(['t1']);
  });

  it('secilen metinler sirayla birlesir', () => {
    expect(selectedTypedText([text('b', 300, 64, 'ikinci'), text('a', 100, 64, 'birinci'), text('c', 0, 128, 'alt')])).toBe('birinci ikinci alt');
  });

  it('arastirma sorusu tek satir ve sinirli uzunlukta', () => {
    expect(researchQuery('Faiz\n  oranları  ', 'TCMB')).toBe('Faiz oranları TCMB');
    expect(researchQuery('', '')).toBe('');
    const long = researchQuery('x'.repeat(500), '');
    expect(long.length).toBeLessThanOrEqual(300);
    expect(long.endsWith('…')).toBe(true);
  });
});
