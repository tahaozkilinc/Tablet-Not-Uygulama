/**
 * Murekkep (kalem darbesi) yardimcilari. Bu dosya platformdan bagimsizdir ve
 * Skia'ya bagli degildir; bu sayede birim testleri dogrudan calisir.
 */
import type { Stroke } from './types';

let counter = 0;
export function uid(prefix = ''): string {
  counter = (counter + 1) % 1_000_000;
  return (
    prefix +
    Date.now().toString(36) +
    Math.floor(Math.random() * 1e9).toString(36) +
    counter.toString(36)
  );
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function strokeBounds(points: number[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function contentBounds(strokes: Stroke[]): Bounds | null {
  if (strokes.length === 0) return null;
  const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const s of strokes) {
    const sb = strokeBounds(s.points);
    b.minX = Math.min(b.minX, sb.minX - s.width);
    b.minY = Math.min(b.minY, sb.minY - s.width);
    b.maxX = Math.max(b.maxX, sb.maxX + s.width);
    b.maxY = Math.max(b.maxY, sb.maxY + s.width);
  }
  return b;
}

function perpendicularDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Ramer-Douglas-Peucker sadeleştirme. Gorunumu bozmadan nokta sayisini
 * genellikle %60-80 azaltir; dosyalar ve yapay zeka istekleri kuculur.
 */
export function simplify(points: number[], tolerance = 0.6): number[] {
  const n = points.length / 2;
  if (n <= 2) return roundPoints(points);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    const ax = points[first * 2];
    const ay = points[first * 2 + 1];
    const bx = points[last * 2];
    const by = points[last * 2 + 1];
    for (let i = first + 1; i < last; i++) {
      const d = perpendicularDistance(points[i * 2], points[i * 2 + 1], ax, ay, bx, by);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(points[i * 2], points[i * 2 + 1]);
  }
  return roundPoints(out);
}

export function roundPoints(points: number[]): number[] {
  return points.map((v) => Math.round(v * 10) / 10);
}

/**
 * Noktalardan yumusak bir SVG yolu uretir. Catmull-Rom egrisi kullanilir: egri
 * her noktanin tam ustunden gecer, bu yuzden sadeleştirilmis darbelerde bile
 * V, A, M gibi harflerin keskin koseleri korunur.
 * Tek noktali darbeler (nokta, i'nin noktasi) kucuk bir cizgi olur.
 */
export function strokeToSvgPath(points: number[]): string {
  const n = points.length / 2;
  if (n === 0) return '';
  const f = (v: number) => (Math.round(v * 10) / 10).toString();
  if (n === 1) {
    const x = points[0];
    const y = points[1];
    return `M${f(x)} ${f(y)}L${f(x + 0.1)} ${f(y + 0.1)}`;
  }
  if (n === 2) {
    return `M${f(points[0])} ${f(points[1])}L${f(points[2])} ${f(points[3])}`;
  }
  const px = (i: number) => points[Math.max(0, Math.min(n - 1, i)) * 2];
  const py = (i: number) => points[Math.max(0, Math.min(n - 1, i)) * 2 + 1];
  let d = `M${f(px(0))} ${f(py(0))}`;
  for (let i = 0; i < n - 1; i++) {
    const c1x = px(i) + (px(i + 1) - px(i - 1)) / 6;
    const c1y = py(i) + (py(i + 1) - py(i - 1)) / 6;
    const c2x = px(i + 1) - (px(i + 2) - px(i)) / 6;
    const c2y = py(i + 1) - (py(i + 2) - py(i)) / 6;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(px(i + 1))} ${f(py(i + 1))}`;
  }
  return d;
}

/** Silgi: (x, y) noktasinin darbeye uzakligi radius'tan kucukse true. */
export function hitTest(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const p = stroke.points;
  const r = radius + stroke.width / 2;
  const b = strokeBounds(p);
  if (x < b.minX - r || x > b.maxX + r || y < b.minY - r || y > b.maxY + r) return false;
  if (p.length === 2) return Math.hypot(p[0] - x, p[1] - y) <= r;
  for (let i = 0; i < p.length - 2; i += 2) {
    if (perpendicularDistance(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= r) return true;
  }
  return false;
}

/** Izgara hucresine dusen darbeleri bulur (kalibrasyon sayfasi icin). */
export interface GridSpec {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  originX: number;
  originY: number;
}

export function cellOfStroke(stroke: Stroke, grid: GridSpec): number {
  const b = strokeBounds(stroke.points);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const col = Math.floor((cx - grid.originX) / grid.cellW);
  const row = Math.floor((cy - grid.originY) / grid.cellH);
  if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return -1;
  return row * grid.cols + col;
}

export function groupStrokesByCell(strokes: Stroke[], grid: GridSpec): Map<number, Stroke[]> {
  const map = new Map<number, Stroke[]>();
  for (const s of strokes) {
    const c = cellOfStroke(s, grid);
    if (c < 0) continue;
    const list = map.get(c) ?? [];
    list.push(s);
    map.set(c, list);
  }
  return map;
}

/** Darbeleri (0,0) noktasina tasiyip verilen kare kutuya sigacak sekilde olcekler. */
export function normalizeStrokes(strokes: Stroke[], box: number, padding = 8): Stroke[] {
  return fitStrokes(strokes, box, box, padding);
}

/** Darbeleri en-boy oranini koruyarak boxW x boxH dikdortgenine ortalar. */
export function fitStrokes(strokes: Stroke[], boxW: number, boxH: number, padding = 8): Stroke[] {
  const b = contentBounds(strokes);
  if (!b) return [];
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  const scale = Math.min((boxW - padding * 2) / w, (boxH - padding * 2) / h, 1.5);
  const ox = (boxW - w * scale) / 2;
  const oy = (boxH - h * scale) / 2;
  return strokes.map((s) => ({
    ...s,
    width: Math.max(1.5, s.width * scale),
    points: s.points.map((v, i) =>
      i % 2 === 0 ? (v - b.minX) * scale + ox : (v - b.minY) * scale + oy,
    ),
  }));
}

/** Darbeleri dikey olarak dilimlere ayirir (uzun sayfalari parca parca analiz etmek icin). */
export function sliceByHeight(strokes: Stroke[], sliceHeight: number): Stroke[][] {
  const slices: Stroke[][] = [];
  for (const s of strokes) {
    const b = strokeBounds(s.points);
    const idx = Math.max(0, Math.floor(((b.minY + b.maxY) / 2) / sliceHeight));
    while (slices.length <= idx) slices.push([]);
    slices[idx].push(s);
  }
  return slices.filter((sl) => sl.length > 0);
}

/**
 * Notu en fazla maxParts dilime ayirir. Uzun bir notta dilim sayisi siniri
 * asacaksa dilim yuksekligi buyutulur; yuvarlamadan oturu yine de bir fazla
 * cikarsa son dilimler tek dilimde birlestirilir. Boylece not icerigi
 * kaybolmadan her zaman en fazla maxParts parca uretilir (bkz. renderNoteImageParts;
 * sunucu da pageImages icin ayni siniri uygular). Dilimler dikey sirada kalir.
 */
export function sliceForParts(strokes: Stroke[], sliceHeight: number, maxParts: number): Stroke[][] {
  const full = contentBounds(strokes);
  let eff = sliceHeight;
  if (full) {
    const span = full.maxY - full.minY;
    if (span > sliceHeight * maxParts) eff = Math.ceil(span / maxParts) + 1;
  }
  const slices = sliceByHeight(strokes, eff);
  if (slices.length <= maxParts) return slices;
  return [...slices.slice(0, maxParts - 1), slices.slice(maxParts - 1).flat()];
}
