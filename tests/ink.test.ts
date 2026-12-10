import { describe, expect, it } from 'vitest';

import { cellOfStroke, contentBounds, fitStrokes, groupStrokesByCell, hitTest, simplify, sliceByHeight, sliceForParts, strokeToSvgPath } from '@/lib/ink';
import type { Stroke } from '@/lib/types';

const stroke = (points: number[], id = 's1', width = 2): Stroke => ({ id, color: '#000', width, points, t: 1 });

describe('simplify', () => {
  it('removes collinear points but keeps endpoints', () => {
    const pts: number[] = [];
    for (let i = 0; i <= 100; i++) pts.push(i, 0);
    const out = simplify(pts, 0.5);
    expect(out).toEqual([0, 0, 100, 0]);
  });
  it('keeps corners', () => {
    const out = simplify([0, 0, 50, 0, 100, 0, 100, 50, 100, 100], 0.5);
    expect(out).toEqual([0, 0, 100, 0, 100, 100]);
  });
  it('handles a single point', () => {
    expect(simplify([3.333, 4.444])).toEqual([3.3, 4.4]);
  });
});

describe('strokeToSvgPath', () => {
  it('draws a dot for one point', () => {
    expect(strokeToSvgPath([10, 10])).toMatch(/^M10 10L/);
  });
  it('passes through every point (sharp corners survive simplification)', () => {
    const d = strokeToSvgPath([0, 0, 30, 100, 60, 0]);
    expect(d.startsWith('M0 0')).toBe(true);
    expect((d.match(/C/g) ?? []).length).toBe(2);
    // ikinci segment tepe noktasindan (30,100) baslar, yani egri koseye ulasir
    expect(d).toContain(' 30 100C');
    expect(d.endsWith(' 60 0')).toBe(true);
  });
});

describe('hitTest', () => {
  const s = stroke([0, 0, 100, 0]);
  it('hits near the segment', () => expect(hitTest(s, 50, 5, 5)).toBe(true));
  it('misses far away', () => expect(hitTest(s, 50, 30, 5)).toBe(false));
  it('misses outside the bounding box quickly', () => expect(hitTest(s, 500, 0, 5)).toBe(false));
});

describe('grid helpers', () => {
  const grid = { cols: 5, rows: 2, cellW: 192, cellH: 230, originX: 20, originY: 10 };
  it('assigns a stroke to the cell containing its center', () => {
    expect(cellOfStroke(stroke([30, 20, 100, 200]), grid)).toBe(0);
    expect(cellOfStroke(stroke([20 + 192 * 2 + 50, 300, 20 + 192 * 2 + 90, 360]), grid)).toBe(7);
    expect(cellOfStroke(stroke([5000, 5000, 5001, 5001]), grid)).toBe(-1);
  });
  it('groups strokes by cell', () => {
    const map = groupStrokesByCell([stroke([30, 20, 100, 200], 'a'), stroke([40, 30, 90, 190], 'b'), stroke([250, 50, 300, 100], 'c')], grid);
    expect(map.get(0)?.map((s) => s.id)).toEqual(['a', 'b']);
    expect(map.get(1)?.map((s) => s.id)).toEqual(['c']);
  });
});

describe('fitStrokes', () => {
  it('fits content inside the target box keeping aspect ratio', () => {
    const out = fitStrokes([stroke([100, 100, 300, 150], 'x', 2)], 400, 100, 10);
    const b = contentBounds(out)!;
    expect(b.minX).toBeGreaterThanOrEqual(0);
    expect(b.maxX).toBeLessThanOrEqual(400);
    expect(b.minY).toBeGreaterThanOrEqual(0);
    expect(b.maxY).toBeLessThanOrEqual(100);
  });
});

describe('sliceByHeight', () => {
  it('splits strokes into vertical slices and drops empty ones', () => {
    const slices = sliceByHeight([stroke([0, 10, 10, 20], 'a'), stroke([0, 3000, 10, 3010], 'b')], 1000);
    expect(slices.map((s) => s.map((x) => x.id))).toEqual([['a'], ['b']]);
  });
});

describe('sliceForParts', () => {
  const tall = (rows: number, perRow = 1): Stroke[] => {
    const out: Stroke[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < perRow; c++) out.push(stroke([c * 10, r * 1000, c * 10 + 5, r * 1000 + 5], `s${r}-${c}`));
    return out;
  };
  it('kisa not icin normal dilimler (sinir altinda)', () => {
    const parts = sliceForParts(tall(3), 1350, 8);
    expect(parts.length).toBeLessThanOrEqual(8);
    expect(parts.flat()).toHaveLength(3);
  });
  it('cok uzun not en fazla 8 parcaya iner ve hicbir darbe kaybolmaz', () => {
    const strokes = tall(100); // ~100.000 piksel yukseklik
    const parts = sliceForParts(strokes, 1350, 8);
    expect(parts.length).toBeLessThanOrEqual(8);
    expect(parts.flat()).toHaveLength(100);
    // Dikey sira korunur: her parcanin ilk darbesi bir oncekinden asagida.
    const firstY = parts.map((p) => Math.min(...p.map((s) => s.points[1])));
    for (let i = 1; i < firstY.length; i++) expect(firstY[i]).toBeGreaterThan(firstY[i - 1]);
  });
  it('tam sinirda (8 bant) 8 parca kalir', () => {
    const strokes: Stroke[] = [];
    for (let i = 0; i < 8; i++) strokes.push(stroke([0, i * 1350 + 10, 5, i * 1350 + 15], `b${i}`));
    const parts = sliceForParts(strokes, 1350, 8);
    expect(parts).toHaveLength(8);
  });
});
