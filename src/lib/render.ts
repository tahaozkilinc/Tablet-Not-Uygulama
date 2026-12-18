/**
 * Kalem darbelerini ekran disinda (offscreen) PNG gorsele cevirir. Yapay zekaya
 * giden goruntuler buradan uretilir. Darbeler vektor olarak saklandigi icin
 * her zaman temiz, beyaz zeminli, yuksek kontrastli bir gorsel elde edilir.
 */
import {
  ImageFormat,
  matchFont,
  PaintStyle,
  Skia,
  type SkFont,
  type SkPath,
  StrokeCap,
  StrokeJoin,
} from '@shopify/react-native-skia';
import { Platform } from 'react-native';

import {
  calibrationSteps,
  type CalibrationData,
  buildLegend,
} from './calibration';
import { type Bounds, contentBounds, fitStrokes, sliceForParts, strokeToSvgPath } from './ink';
import type { Stroke } from './types';

const pathCache = new Map<string, SkPath>();

/** Darbe kimligine gore onbelleklenmis Skia yolu. */
export function pathForStroke(stroke: Stroke): SkPath {
  let p = pathCache.get(stroke.id);
  if (!p) {
    p = Skia.Path.MakeFromSVGString(strokeToSvgPath(stroke.points)) ?? Skia.Path.Make();
    pathCache.set(stroke.id, p);
    if (pathCache.size > 20000) {
      const first = pathCache.keys().next().value;
      if (first) pathCache.delete(first);
    }
  }
  return p;
}

function makeInkPaint(color: string, width: number) {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Stroke);
  paint.setStrokeCap(StrokeCap.Round);
  paint.setStrokeJoin(StrokeJoin.Round);
  paint.setStrokeWidth(width);
  paint.setColor(Skia.Color(color));
  return paint;
}

/** Acik renkli kalemleri koyulastir: model icin kontrast onemli. */
function inkColorForAi(color: string): string {
  const c = color.toLowerCase();
  if (c === '#ffd60a' || c === '#ffcc00') return '#8a6d00';
  return color;
}

let labelFont: SkFont | null | undefined;
function getLabelFont(): SkFont | null {
  if (labelFont !== undefined) return labelFont;
  try {
    labelFont = matchFont({
      fontFamily: Platform.select({ ios: 'Helvetica', default: 'sans-serif' }),
      fontSize: 18,
      fontWeight: 'bold',
    });
  } catch {
    labelFont = null;
  }
  return labelFont;
}

export interface RenderOptions {
  /** Cikti gorsel genisligi (piksel). */
  targetWidth?: number;
  padding?: number;
  /** Okunabilirligi artirmak icin cizgileri bir miktar kalinlastirir. */
  boldness?: number;
}

/** Verilen darbeleri, icerik sinirlarina gore kirpip PNG (base64) olarak cizer. */
export function renderStrokesPng(strokes: Stroke[], opts: RenderOptions = {}): string | null {
  const b = contentBounds(strokes);
  if (!b) return null;
  return renderRegionPng(strokes, b, opts);
}

export function renderRegionPng(strokes: Stroke[], b: Bounds, opts: RenderOptions = {}): string | null {
  const padding = opts.padding ?? 24;
  const regionW = b.maxX - b.minX + padding * 2;
  const regionH = b.maxY - b.minY + padding * 2;
  // Claude, uzun kenari ~1568 pikselden buyuk gorselleri zaten kucultur.
  const targetW = Math.min(opts.targetWidth ?? 1200, 1568);
  let scale = targetW / Math.max(regionW, 400);
  if (regionH * scale > 1568) scale = 1568 / regionH;
  const w = Math.max(1, Math.ceil(regionW * scale));
  const h = Math.max(1, Math.ceil(regionH * scale));
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('#FFFFFF'));
  canvas.save();
  canvas.scale(scale, scale);
  canvas.translate(-b.minX + padding, -b.minY + padding);
  const boost = opts.boldness ?? 1.15;
  for (const s of strokes) {
    canvas.drawPath(pathForStroke(s), makeInkPaint(inkColorForAi(s.color), Math.max(2, s.width * boost)));
  }
  canvas.restore();
  surface.flush();
  const img = surface.makeImageSnapshot();
  const out = img.encodeToBase64(ImageFormat.PNG, 100);
  return out || null;
}

/**
 * Bir notu, yapay zekanin rahat okuyabilecegi parcalara (yaklasik bir A4 sayfasi
 * yuksekliginde) bolup her parcayi ayri gorsel olarak dondurur.
 */
export function renderNoteImages(strokes: Stroke[], sliceHeight = 1350): string[] {
  return renderNoteImageParts(strokes, sliceHeight).map((p) => p.png);
}

/**
 * Yapay zekaya en fazla kac gorsel gonderilir. Sunucu da ayni siniri uygular
 * (bkz. server/validate.ts, pageImages max). Cok uzun bir not bu sayiyi asmasin
 * diye dilim yuksekligi buyutulur; boylece not kirpilmadan birkac gorsele sigar.
 */
export const MAX_NOTE_PARTS = 8;

/** Gorseller ve her birinin sayfada kapladigi yukseklik araligi (klavye yazisini yerlestirmek icin). */
export function renderNoteImageParts(
  strokes: Stroke[],
  sliceHeight = 1350,
  maxParts = MAX_NOTE_PARTS,
): { png: string; top: number; bottom: number }[] {
  // En fazla maxParts parca (icerik kaybolmadan); sunucu da ayni siniri uygular.
  const slices = sliceForParts(strokes, sliceHeight, maxParts);
  const out: { png: string; top: number; bottom: number }[] = [];
  for (const sl of slices) {
    const b = contentBounds(sl);
    if (!b) continue;
    // Sayfa genisligini koru ki satir duzeni ve girintiler anlasilsin.
    const region: Bounds = { minX: Math.min(b.minX, 0), maxX: Math.max(b.maxX, 1000), minY: b.minY, maxY: b.maxY };
    const png = renderRegionPng(sl, region, { targetWidth: 1300 });
    if (png) out.push({ png, top: Math.round(b.minY), bottom: Math.round(b.maxY) });
  }
  return out;
}

/**
 * Kalibrasyon orneklerinden referans sayfasi olusturur: her ornek bir kutuda,
 * kutunun ustunde dogru karakterin basili hali bulunur.
 */
export function renderCalibrationSheet(data: CalibrationData): { png: string; legend: string } | null {
  const charItems: string[] = [];
  const wordItems: string[] = [];
  for (const step of calibrationSteps()) {
    for (const it of step.items) {
      if (!data.samples[it]?.length) continue;
      (step.shape === 'word' ? wordItems : charItems).push(it);
    }
  }
  if (charItems.length + wordItems.length === 0) return null;

  const cell = 96;
  const labelH = 26;
  const cols = 12;
  const wordCellW = cell * 4;
  const wordCols = 3;
  const charRows = Math.ceil(charItems.length / cols);
  const wordRows = Math.ceil(wordItems.length / wordCols);
  const width = cols * cell;
  const height = (charRows + wordRows) * (cell + labelH) + 16;
  const surface = Skia.Surface.MakeOffscreen(width, height) ?? Skia.Surface.Make(width, height);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('#FFFFFF'));
  const grid = Skia.Paint();
  grid.setStyle(PaintStyle.Stroke);
  grid.setStrokeWidth(1);
  grid.setColor(Skia.Color('#C7C7CC'));
  const labelPaint = Skia.Paint();
  labelPaint.setColor(Skia.Color('#007AFF'));
  const font = getLabelFont();

  const rows: string[][] = [];
  const drawCell = (item: string, x: number, y: number, w: number) => {
    canvas.drawRect(Skia.XYWHRect(x + 1, y + 1, w - 2, cell + labelH - 2), grid);
    if (font) canvas.drawText(item, x + 8, y + 20, labelPaint, font);
    const strokes = fitStrokes(data.samples[item], w, cell, 8);
    canvas.save();
    canvas.translate(x, y + labelH);
    for (const s of strokes) {
      const p = Skia.Path.MakeFromSVGString(strokeToSvgPath(s.points));
      if (p) canvas.drawPath(p, makeInkPaint('#000000', Math.max(2, s.width)));
    }
    canvas.restore();
  };

  charItems.forEach((it, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (!rows[r]) rows[r] = [];
    rows[r].push(it);
    drawCell(it, c * cell, r * (cell + labelH), cell);
  });
  wordItems.forEach((it, i) => {
    const r = Math.floor(i / wordCols);
    const c = i % wordCols;
    const rr = charRows + r;
    if (!rows[rr]) rows[rr] = [];
    rows[rr].push(it);
    drawCell(it, c * wordCellW, rr * (cell + labelH), wordCellW);
  });
  surface.flush();
  const png = surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100);
  return png ? { png, legend: buildLegend(rows) } : null;
}
