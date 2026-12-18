/**
 * Kalem tusuyla secim: kullanici kalemin yan tusunu basili tutup bir yaziyi
 * daire icine alir ya da altini cizer; secilen darbeler ve metin kutulari bulunur.
 *
 * - Daire / serbest cizgi: darbenin noktalarinin en az yarisi cizginin icinde
 *   kalan darbeler secilir (cizgi kendiliginden kapatilir).
 * - Yatay, ince bir cizgi: "alti cizildi" sayilir; cizginin ustundeki satir secilir.
 * - Cok kucuk bir dokunus: dokunulan yerin cevresindeki darbeler secilir.
 *
 * React Native'e bagli degildir (birim testleri icin).
 */
import { type Bounds, strokeBounds } from './ink';
import type { NoteText, Stroke } from './types';

/** Defter satir araligi (InkCanvas.LINE_GAP ile ayni). */
const LINE = 64;

export interface Selection {
  strokes: Stroke[];
  texts: NoteText[];
}

function pointInPolygon(x: number, y: number, poly: number[]): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2];
    const yi = poly[i * 2 + 1];
    const xj = poly[j * 2];
    const yj = poly[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

const inRect = (x: number, y: number, r: Bounds) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;

/** Darbenin noktalarinin ne kadari kosulu sagliyor (0-1). */
function share(points: number[], test: (x: number, y: number) => boolean): number {
  const n = points.length / 2;
  if (n === 0) return 0;
  let hit = 0;
  for (let i = 0; i < points.length; i += 2) if (test(points[i], points[i + 1])) hit++;
  return hit / n;
}

/** Metin kutusunun yaklasik ilk satirinin ortasi (sayfa birimi). */
const textAnchor = (t: NoteText) => ({ x: t.x + 12, y: t.y + (t.size ?? 34) / 2 + 6 });

export type LassoShape = 'circle' | 'underline' | 'tap';

export function lassoShape(points: number[]): LassoShape {
  const b = strokeBounds(points);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  if (w < 24 && h < 24) return 'tap';
  if (h < LINE * 0.4 && w > h * 3) return 'underline';
  return 'circle';
}

export function selectionFromLasso(points: number[], strokes: Stroke[], texts: NoteText[] = []): Selection {
  if (points.length < 2) return { strokes: [], texts: [] };
  const b = strokeBounds(points);
  const shape = lassoShape(points);
  let test: (x: number, y: number) => boolean;
  if (shape === 'tap') {
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const r: Bounds = { minX: cx - LINE * 0.8, maxX: cx + LINE * 0.8, minY: cy - LINE * 0.6, maxY: cy + LINE * 0.6 };
    test = (x, y) => inRect(x, y, r);
  } else if (shape === 'underline') {
    // Alti cizilen satir: cizginin hemen ustundeki bir satir yuksekligi.
    const r: Bounds = { minX: b.minX - 8, maxX: b.maxX + 8, minY: b.minY - LINE * 1.15, maxY: b.maxY + 6 };
    test = (x, y) => inRect(x, y, r);
  } else {
    test = (x, y) => pointInPolygon(x, y, points);
  }
  // Dokunusta darbenin kucuk bir kismi bile yeterli; daire ve alti cizmede en az yarisi.
  const need = shape === 'tap' ? 0.01 : 0.5;
  const picked = strokes.filter((s) => share(s.points, test) >= need);
  // Dokunusta ve alti cizmede, secilen darbelere komsu ayni satirdaki darbeler de eklenir
  // (kelimenin yarim kalmamasi icin).
  let out = picked;
  if (shape === 'tap' && picked.length) {
    const pb = picked.map((s) => strokeBounds(s.points));
    const box: Bounds = {
      minX: Math.min(...pb.map((x) => x.minX)) - LINE * 0.5,
      maxX: Math.max(...pb.map((x) => x.maxX)) + LINE * 0.5,
      minY: Math.min(...pb.map((x) => x.minY)),
      maxY: Math.max(...pb.map((x) => x.maxY)),
    };
    out = strokes.filter((s) => {
      const sb = strokeBounds(s.points);
      const cy = (sb.minY + sb.maxY) / 2;
      return sb.maxX >= box.minX && sb.minX <= box.maxX && cy >= box.minY && cy <= box.maxY;
    });
  }
  const pickedTexts = texts.filter((t) => t.text.trim() && test(textAnchor(t).x, textAnchor(t).y));
  return { strokes: out, texts: pickedTexts };
}

/** Secilen metin kutularinin yazisi (yukaridan asagi, soldan saga). */
export function selectedTypedText(texts: NoteText[]): string {
  return [...texts]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((t) => t.text.trim())
    .filter(Boolean)
    .join(' ');
}

/** Okunan secimden arastirma sorusu: tek satir, makul uzunlukta. */
export function researchQuery(read: string, typed: string): string {
  const joined = [read, typed]
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  return joined.length > 300 ? `${joined.slice(0, 297).trimEnd()}…` : joined;
}
