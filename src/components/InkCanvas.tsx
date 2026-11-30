/**
 * El yazisi tuvali.
 *
 * - Tek parmak ya da kalem: yazar (ya da silgi secildiyse siler).
 * - Iki parmak: sayfayi asagi/yukari kaydirir.
 * - "Yalnizca kalemle yaz" acikken parmak her zaman kaydirir; bu, avucunuzu
 *   ekrana dayayarak yazarken istenmeyen cizgileri onler.
 *
 * Cizim sirasindaki aktif cizgi UI is parcaciginda (Reanimated worklet) uretilir,
 * boylece kalem gecikmesi minimumda kalir. Kalem kalkinca darbe JS tarafina
 * gonderilir ve notun kalici darbelerine eklenir.
 */
import {
  Canvas,
  createPicture,
  Group,
  PaintStyle,
  Path,
  Picture,
  Skia,
  type SkPathBuilder,
  StrokeCap,
  StrokeJoin,
} from '@shopify/react-native-skia';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View, type ViewStyle } from 'react-native';
import { GestureDetector, PointerType, usePanGesture } from 'react-native-gesture-handler';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { hitTest, simplify, uid } from '@/lib/ink';
import { pathForStroke } from '@/lib/render';
import { PAGE_WIDTH, type Stroke } from '@/lib/types';

import { PAPER } from './theme';

/** pen: yazar, eraser: siler, hand: sayfayi elle (parmak ya da fare) kaydirir. */
export type InkTool = 'pen' | 'eraser' | 'hand';

export interface InkCanvasProps {
  strokes: Stroke[];
  /** Sayfa yuksekligi (sayfa birimi). */
  height: number;
  tool: InkTool;
  color: string;
  width: number;
  onAddStroke: (stroke: Stroke) => void;
  onEraseStrokes?: (ids: string[]) => void;
  /** Silgi hareketi bitti (geri al icin tek adim olarak gruplamak uzere). */
  onEraseEnd?: () => void;
  /** Sayfanin sonuna yaklasildiginda yeni yukseklik istenir. */
  onGrow?: (height: number) => void;
  /** Kalem her dokundugunda (canli analiz zamanlayicisini sifirlamak icin). */
  onActivity?: () => void;
  scrollable?: boolean;
  pencilOnly?: boolean;
  /** Arka plan: cizgili defter, kareli ya da duz. */
  paper?: 'lined' | 'grid' | 'plain';
  /** Tuvalin icine (sayfa koordinatlarinda) cizilecek ek Skia ogeleri. */
  overlay?: ReactNode;
  style?: ViewStyle;
}

const LINE_GAP = 64;
const ERASER_RADIUS = 14;

function makePaint(color: string, width: number) {
  const p = Skia.Paint();
  p.setAntiAlias(true);
  p.setStyle(PaintStyle.Stroke);
  p.setStrokeCap(StrokeCap.Round);
  p.setStrokeJoin(StrokeJoin.Round);
  p.setStrokeWidth(width);
  p.setColor(Skia.Color(color));
  return p;
}

export function InkCanvas({
  strokes,
  height,
  tool,
  color,
  width,
  onAddStroke,
  onEraseStrokes,
  onEraseEnd,
  onGrow,
  onActivity,
  scrollable = true,
  pencilOnly = false,
  paper = 'lined',
  overlay,
  style,
}: InkCanvasProps) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const scale = size.w > 0 ? size.w / PAGE_WIDTH : 1;

  const scaleSV = useSharedValue(scale);
  const scrollY = useSharedValue(0);
  const maxScroll = useSharedValue(0);
  const toolSV = useSharedValue<InkTool>(tool);
  const pencilOnlySV = useSharedValue(pencilOnly);
  const scrollableSV = useSharedValue(scrollable);

  const livePath = useSharedValue(Skia.Path.Make());
  const liveBuilder = useSharedValue<SkPathBuilder | null>(null);
  /** Kalem kalktiktan sonra, JS tarafinda kalici darbe olusana kadar gosterilen cizgi. */
  const pendingPath = useSharedValue(Skia.Path.Make());
  const pendingBuilder = useSharedValue<SkPathBuilder | null>(null);
  const livePoints = useSharedValue<number[]>([]);
  const mode = useSharedValue<0 | 1 | 2>(0); // 0 bos, 1 yaziyor, 2 kaydiriyor
  const eraserX = useSharedValue(-1000);
  const eraserY = useSharedValue(-1000);

  useEffect(() => {
    scaleSV.value = scale;
    maxScroll.value = Math.max(0, height * scale - size.h);
    if (scrollY.value > maxScroll.value) scrollY.value = maxScroll.value;
  }, [scale, height, size.h, scaleSV, maxScroll, scrollY]);
  useEffect(() => {
    toolSV.value = tool;
  }, [tool, toolSV]);
  useEffect(() => {
    pencilOnlySV.value = pencilOnly;
    scrollableSV.value = scrollable;
  }, [pencilOnly, scrollable, pencilOnlySV, scrollableSV]);

  const commitStroke = useCallback(
    (points: number[]) => {
      if (points.length < 2) return;
      const s: Stroke = {
        id: uid('s'),
        color,
        width,
        points: simplify(points, 0.5),
        t: Date.now(),
      };
      onAddStroke(s);
      let maxY = 0;
      for (let i = 1; i < points.length; i += 2) maxY = Math.max(maxY, points[i]);
      if (onGrow && maxY > height - 500) onGrow(height + 900);
    },
    [color, width, onAddStroke, onGrow, height],
  );

  const eraseAt = useCallback(
    (x: number, y: number) => {
      if (!onEraseStrokes) return;
      const hits = strokes.filter((s) => hitTest(s, x, y, ERASER_RADIUS)).map((s) => s.id);
      if (hits.length) onEraseStrokes(hits);
    },
    [strokes, onEraseStrokes],
  );

  const ping = useCallback(() => onActivity?.(), [onActivity]);
  const eraseEnd = useCallback(() => onEraseEnd?.(), [onEraseEnd]);

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 2,
    onBegin: (e) => {
      'worklet';
      const s = scaleSV.value;
      const px = e.x / s;
      const py = (e.y + scrollY.value) / s;
      const fingerScrolls = pencilOnlySV.value && e.pointerType === PointerType.TOUCH;
      if (e.numberOfPointers >= 2 || fingerScrolls || toolSV.value === 'hand') {
        mode.value = scrollableSV.value ? 2 : 0;
        return;
      }
      mode.value = 1;
      if (toolSV.value === 'eraser') {
        eraserX.value = px;
        eraserY.value = py;
        scheduleOnRN(eraseAt, px, py);
        return;
      }
      const b = Skia.PathBuilder.Make();
      b.moveTo(px, py);
      b.lineTo(px + 0.01, py + 0.01);
      liveBuilder.value = b;
      livePath.value = b.build();
      livePoints.value = [px, py];
      scheduleOnRN(ping);
    },
    onUpdate: (e) => {
      'worklet';
      const s = scaleSV.value;
      if (e.numberOfPointers >= 2 && mode.value === 1 && toolSV.value === 'pen') {
        // Ikinci parmak geldi: kisa bir baslangic cizgisini iptal et ve kaydirmaya gec.
        if (livePoints.value.length < 24 && scrollableSV.value) {
          liveBuilder.value = null;
          livePath.value = Skia.Path.Make();
          livePoints.value = [];
          mode.value = 2;
        }
      }
      if (mode.value === 2) {
        const next = Math.min(maxScroll.value, Math.max(0, scrollY.value - e.changeY));
        scrollY.set(next);
        return;
      }
      if (mode.value !== 1) return;
      const px = e.x / s;
      const py = (e.y + scrollY.value) / s;
      if (toolSV.value === 'eraser') {
        const dx = px - eraserX.value;
        const dy = py - eraserY.value;
        if (dx * dx + dy * dy > 16) {
          eraserX.value = px;
          eraserY.value = py;
          scheduleOnRN(eraseAt, px, py);
        }
        return;
      }
      const pts = livePoints.value;
      const n = pts.length;
      const lx = pts[n - 2];
      const ly = pts[n - 1];
      const dx = px - lx;
      const dy = py - ly;
      if (dx * dx + dy * dy < 0.64) return;
      livePoints.modify((arr) => {
        'worklet';
        arr.push(px, py);
        return arr;
      });
      const b = liveBuilder.value;
      if (!b) return;
      b.quadTo(lx, ly, (lx + px) / 2, (ly + py) / 2);
      livePath.value = b.build();
    },
    onFinalize: () => {
      'worklet';
      if (mode.value === 1 && toolSV.value === 'pen' && livePoints.value.length >= 2) {
        const pts = livePoints.value.slice();
        const pb = pendingBuilder.value ?? Skia.PathBuilder.Make();
        pb.addPath(livePath.value);
        pendingBuilder.value = pb;
        pendingPath.value = pb.build();
        liveBuilder.value = null;
        livePath.value = Skia.Path.Make();
        livePoints.value = [];
        // Not: burada "etkinlik" sinyali gonderilmez; aksi halde darbe eklenince
        // kurulan otomatik okuma zamanlayicisi hemen iptal olur.
        scheduleOnRN(commitStroke, pts);
      }
      if (mode.value === 1 && toolSV.value === 'eraser') scheduleOnRN(eraseEnd);
      eraserX.value = -1000;
      eraserY.value = -1000;
      mode.value = 0;
    },
  });

  // Kalici darbeler cizildiginde bekleyen cizgiyi temizle.
  useEffect(() => {
    pendingBuilder.value = null;
    pendingPath.value = Skia.Path.Make();
  }, [strokes, pendingPath, pendingBuilder]);

  const picture = useMemo(
    () =>
      createPicture(
        (canvas) => {
          for (const s of strokes) canvas.drawPath(pathForStroke(s), makePaint(s.color, s.width));
        },
        { width: PAGE_WIDTH, height },
      ),
    [strokes, height],
  );

  const paperPicture = useMemo(
    () =>
      createPicture(
        (canvas) => {
          if (paper === 'plain') return;
          const paint = Skia.Paint();
          paint.setStrokeWidth(1);
          paint.setColor(Skia.Color(paper === 'grid' ? PAPER.grid : PAPER.line));
          for (let y = LINE_GAP * 2; y < height; y += LINE_GAP) canvas.drawLine(0, y, PAGE_WIDTH, y, paint);
          if (paper === 'grid') {
            for (let x = LINE_GAP / 2; x < PAGE_WIDTH; x += LINE_GAP) canvas.drawLine(x, 0, x, height, paint);
          } else {
            const margin = Skia.Paint();
            margin.setStrokeWidth(1);
            margin.setColor(Skia.Color(PAPER.margin));
            canvas.drawLine(90, 0, 90, height, margin);
          }
        },
        { width: PAGE_WIDTH, height },
      ),
    [paper, height],
  );

  const transform = useDerivedValue(() => [
    { translateY: -scrollY.value },
    { scale: scaleSV.value },
  ]);
  const eraserCenter = useDerivedValue(() => ({ x: eraserX.value, y: eraserY.value }));
  const eraserPath = useDerivedValue(() => Skia.Path.Circle(eraserCenter.value.x, eraserCenter.value.y, ERASER_RADIUS));
  const scrollThumb = useDerivedValue(() => {
    const total = height * scaleSV.value;
    if (!scrollable || total <= size.h || size.h === 0) return Skia.Path.Make();
    const thumbH = Math.max(40, (size.h / total) * size.h);
    const y = (scrollY.value / Math.max(1, maxScroll.value)) * (size.h - thumbH);
    return Skia.Path.RRect(Skia.RRectXY(Skia.XYWHRect(size.w - 6, y, 3, thumbH), 1.5, 1.5));
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize({ w, h });
  };

  return (
    <View style={[styles.wrap, style]} onLayout={onLayout}>
      <GestureDetector gesture={pan}>
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          {size.w > 0 && (
            <Canvas style={StyleSheet.absoluteFill}>
              <Group transform={transform}>
                <Picture picture={paperPicture} />
                {overlay}
                <Picture picture={picture} />
                <Path
                  path={pendingPath}
                  style="stroke"
                  strokeWidth={width}
                  color={color}
                  strokeCap="round"
                  strokeJoin="round"
                />
                <Path
                  path={livePath}
                  style="stroke"
                  strokeWidth={width}
                  color={color}
                  strokeCap="round"
                  strokeJoin="round"
                />
                {tool === 'eraser' && (
                  <Path path={eraserPath} style="stroke" strokeWidth={1.5} color={PAPER.muted} />
                )}
              </Group>
              <Path path={scrollThumb} color={PAPER.thumb} />
            </Canvas>
          )}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: PAPER.bg,
    overflow: 'hidden',
  },
});
