/**
 * El yazisi tuvali.
 *
 * - Tek parmak ya da kalem: yazar (ya da silgi secildiyse siler).
 * - Iki parmak: sayfayi kaydirir; parmaklari acip kapatinca yakinlastirir /
 *   uzaklastirir (1x - 4x, parmaklarin ortasina gore).
 * - "Yazi" araci: dokunulan yere klavyeyle yazilacak bir metin kutusu acar.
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
import { type ComponentRef, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, Text as RNText, StyleSheet, TextInput, View, type ViewStyle } from 'react-native';
import { GestureDetector, PointerType, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { tx } from '@/i18n';
import { hitTest, simplify, uid } from '@/lib/ink';
import { pathForStroke } from '@/lib/render';
import { type NoteText, PAGE_WIDTH, type Stroke } from '@/lib/types';

import { fonts, PAPER, useTheme } from './theme';

/** pen: yazar, eraser: siler, hand: sayfayi elle kaydirir, text: klavyeyle yazi kutusu. */
export type InkTool = 'pen' | 'eraser' | 'hand' | 'text';

/** Klavyeyle yazilan metnin boyutu ve satir yuksekligi (sayfa birimi; defter satirina oturur). */
export const TEXT_SIZE = 34;
export const LINE_GAP = 64;
/** Secilebilen yazi boyutlari (sayfa birimi). */
export const TEXT_SIZES = { small: 22, medium: 28, large: 36 } as const;
/** Kucuk yazi yarim satir aralikla, digerleri defter satiriyla hizalanir. */
const lineHeightFor = (size: number) => (size <= 24 ? LINE_GAP / 2 : LINE_GAP);
/** Duzenlenen kutunun genisligi: yazilanin uzunluguna gore (sayfanin sagina tasmaz). */
const editWidth = (item: NoteText) => {
  const size = item.size ?? TEXT_SIZE;
  const longest = Math.max(4, ...item.text.split('\n').map((l) => l.length + 1));
  return Math.min(textBoxWidth(item.x), Math.max(160, longest * size * 0.56 + 28));
};
const MAX_ZOOM = 4;

/** Metin kutusunun genisligi: bulundugu yerden sayfanin sagina kadar. */
export const textBoxWidth = (x: number) => Math.max(220, PAGE_WIDTH - x - 30);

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
  /** Klavyeyle yazilmis metinler ve duzenleme. */
  texts?: NoteText[];
  editingTextId?: string | null;
  /** "Yazi" aracinda dokunulan nokta (sayfa birimi) ve varsa ustune dokunulan metin. */
  onTextTap?: (x: number, y: number, hitId: string | null) => void;
  onTextChange?: (id: string, text: string) => void;
}

const ERASER_RADIUS = 14;
const clampW = (v: number, max: number) => {
  'worklet';
  return Math.min(Math.max(0, max), Math.max(0, v));
};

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
  texts,
  editingTextId,
  onTextTap,
  onTextChange,
}: InkCanvasProps) {
  const t = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const scale = size.w > 0 ? size.w / PAGE_WIDTH : 1;

  const scaleSV = useSharedValue(scale);
  const scrollY = useSharedValue(0);
  const scrollX = useSharedValue(0);
  // Yakinlastirma (1 = sayfa ekran genisliginde).
  const zoom = useSharedValue(1);
  const [zoomLabel, setZoomLabel] = useState(1);
  const sizeW = useSharedValue(0);
  const sizeH = useSharedValue(0);
  const heightSV = useSharedValue(height);
  const pinching = useSharedValue(false);
  const pinchZoom0 = useSharedValue(1);
  const focusPx = useSharedValue(0);
  const focusPy = useSharedValue(0);
  // "Yazi" aracinda dokunulan yer (ekran ve sayfa koordinati).
  const tapX = useSharedValue(0);
  const tapY = useSharedValue(0);
  const tapPx = useSharedValue(0);
  const tapPy = useSharedValue(0);
  const toolSV = useSharedValue<InkTool>(tool);
  const pencilOnlySV = useSharedValue(pencilOnly);
  const scrollableSV = useSharedValue(scrollable);

  const livePath = useSharedValue(Skia.Path.Make());
  // Cizim motorunu onceden isitmak icin kenar boslugunda kagit renginde kucuk bir egri.
  const warmPath = useMemo(() => {
    const w = Skia.PathBuilder.Make();
    w.moveTo(4, 4);
    w.quadTo(9, 8, 14, 4);
    return w.build();
  }, []);
  const liveBuilder = useSharedValue<SkPathBuilder | null>(null);
  /** Kalem kalktiktan sonra, JS tarafinda kalici darbe olusana kadar gosterilen cizgi. */
  const pendingPath = useSharedValue(Skia.Path.Make());
  const pendingBuilder = useSharedValue<SkPathBuilder | null>(null);
  const livePoints = useSharedValue<number[]>([]);
  const mode = useSharedValue<0 | 1 | 2 | 3>(0); // 0 bos, 1 yaziyor, 2 kaydiriyor, 3 yazi kutusu dokunusu
  const eraserX = useSharedValue(-1000);
  const eraserY = useSharedValue(-1000);

  useEffect(() => {
    scaleSV.set(scale);
    sizeW.set(size.w);
    sizeH.set(size.h);
    heightSV.set(height);
    const S = scale * zoom.value;
    const maxY = Math.max(0, height * S - size.h);
    const maxX = Math.max(0, PAGE_WIDTH * S - size.w);
    if (scrollY.value > maxY) scrollY.set(maxY);
    if (scrollX.value > maxX) scrollX.set(maxX);
  }, [scale, height, size.h, size.w, scaleSV, sizeW, sizeH, heightSV, zoom, scrollY, scrollX]);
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

  // Olculen metin kutulari (sayfa birimi): dokunulan yerde metin var mi?
  const boxes = useRef(new Map<string, { x: number; y: number; w: number; h: number }>());
  // Acik kutu odagi kaybetse de (ornegin ust cubuktan boyut secilince) duzenleme surer;
  // kutu sayfada baska yere dokununca ya da arac degisince kapanir. Boyut degisince
  // imlec kutuya geri doner.
  const editInput = useRef<ComponentRef<typeof TextInput>>(null);
  const editingSize = texts?.find((x) => x.id === editingTextId)?.size;
  useEffect(() => {
    if (editingTextId) editInput.current?.focus();
  }, [editingTextId, editingSize]);
  const textTap = (px: number, py: number, screenY: number) => {
    let hit: string | null = null;
    for (const item of texts ?? []) {
      const b = boxes.current.get(item.id) ?? { x: item.x, y: item.y, w: textBoxWidth(item.x), h: LINE_GAP };
      if (px >= b.x - 12 && px <= b.x + b.w + 12 && py >= b.y - 12 && py <= b.y + Math.max(b.h, LINE_GAP) + 12) {
        hit = item.id;
        break;
      }
    }
    // Telefonda klavye ekranin altini kapatir: yeni kutu asagidaysa sayfa yukari kayar.
    if (!hit && Platform.OS !== 'web' && size.h > 0 && screenY > size.h * 0.45) {
      const S = scale * zoom.value;
      const maxY = Math.max(0, height * S - size.h);
      scrollY.set(withTiming(Math.min(maxY, scrollY.value + (screenY - size.h * 0.3)), { duration: 200 }));
    }
    onTextTap?.(px, py, hit);
  };

  const resetZoom = () => {
    zoom.set(withTiming(1, { duration: 200 }));
    scrollX.set(withTiming(0, { duration: 200 }));
    const maxY = Math.max(0, height * scale - size.h);
    if (scrollY.value > maxY) scrollY.set(withTiming(maxY, { duration: 200 }));
    setZoomLabel(1);
  };

  /**
   * Kalemin yeni konumunu yazilan cizgiye ekler (ekran koordinati). Hareketin
   * basladigi an (onActivate), her guncelleme ve parmagin kalktigi an icin
   * cagrilir: cihaz bir an takilip hareket olaylari tek olaya toplansa da
   * cizgi en azindan basindan sonuna kadar cikar, nokta olarak kalmaz.
   */
  const extendStroke = (ex: number, ey: number) => {
    'worklet';
    const s = scaleSV.value * zoom.value;
    const px = (ex + scrollX.value) / s;
    const py = (ey + scrollY.value) / s;
    const pts = livePoints.value;
    const n = pts.length;
    if (n < 2) return;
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
  };

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 2,
    onBegin: (e) => {
      'worklet';
      const s = scaleSV.value * zoom.value;
      const px = (e.x + scrollX.value) / s;
      const py = (e.y + scrollY.value) / s;
      if (toolSV.value === 'text' && e.numberOfPointers < 2) {
        // Yazi araci: kisa dokunus metin kutusu acar, surukleme sayfayi kaydirir.
        mode.set(3);
        tapX.set(e.x);
        tapY.set(e.y);
        tapPx.set(px);
        tapPy.set(py);
        return;
      }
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
    onActivate: (e) => {
      'worklet';
      if (pinching.value) return;
      if (mode.value === 1 && toolSV.value === 'pen' && e.numberOfPointers < 2) extendStroke(e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      // Iki parmakla yakinlastirirken kaydirmayi yakinlastirma hareketi yapar.
      if (pinching.value) return;
      const s = scaleSV.value * zoom.value;
      if (mode.value === 3) {
        const dx = e.x - tapX.value;
        const dy = e.y - tapY.value;
        if (dx * dx + dy * dy <= 100) return;
        mode.set(scrollableSV.value ? 2 : 0);
      }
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
        scrollY.set(clampW(scrollY.value - e.changeY, heightSV.value * s - sizeH.value));
        scrollX.set(clampW(scrollX.value - e.changeX, PAGE_WIDTH * s - sizeW.value));
        return;
      }
      if (mode.value !== 1) return;
      const px = (e.x + scrollX.value) / s;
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
      extendStroke(e.x, e.y);
    },
    onFinalize: (e) => {
      'worklet';
      // Kalemin kalktigi yer de cizgiye eklenir (son hareket olayi kacmis olabilir).
      if (mode.value === 1 && toolSV.value === 'pen' && !e.canceled && !pinching.value) extendStroke(e.x, e.y);
      if (mode.value === 3) {
        mode.set(0);
        scheduleOnRN(textTap, tapPx.value, tapPy.value, tapY.value);
        return;
      }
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

  // Iki parmakla yakinlastirma: parmaklarin ortasindaki nokta yerinde kalir.
  const pinch = usePinchGesture({
    enabled: scrollable,
    onActivate: (e) => {
      'worklet';
      pinching.set(true);
      // Yazmaya baslanmis kisa bir cizgi varsa iptal edilir.
      if (mode.value === 1) {
        liveBuilder.set(null);
        livePath.set(Skia.Path.Make());
        livePoints.set([]);
      }
      mode.set(2);
      pinchZoom0.set(zoom.value);
      const s0 = scaleSV.value * zoom.value;
      focusPx.set((e.focalX + scrollX.value) / s0);
      focusPy.set((e.focalY + scrollY.value) / s0);
    },
    onUpdate: (e) => {
      'worklet';
      const z = Math.min(MAX_ZOOM, Math.max(1, pinchZoom0.value * e.scale));
      zoom.set(z);
      const s = scaleSV.value * z;
      scrollX.set(clampW(focusPx.value * s - e.focalX, PAGE_WIDTH * s - sizeW.value));
      scrollY.set(clampW(focusPy.value * s - e.focalY, heightSV.value * s - sizeH.value));
    },
    onFinalize: () => {
      'worklet';
      if (!pinching.value) return;
      pinching.set(false);
      if (zoom.value < 1.04) {
        zoom.set(1);
        scrollX.set(0);
      }
      scheduleOnRN(setZoomLabel, Math.round(zoom.value * 10) / 10);
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch);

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
    { translateX: -scrollX.value },
    { translateY: -scrollY.value },
    { scale: scaleSV.value * zoom.value },
  ]);
  // Metin katmani tuvalle ayni kaydirma ve olcekle hareket eder.
  const textLayerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -scrollX.value }, { translateY: -scrollY.value }, { scale: scaleSV.value * zoom.value }],
  }));
  const eraserCenter = useDerivedValue(() => ({ x: eraserX.value, y: eraserY.value }));
  const eraserPath = useDerivedValue(() => Skia.Path.Circle(eraserCenter.value.x, eraserCenter.value.y, ERASER_RADIUS));
  const scrollThumb = useDerivedValue(() => {
    const total = height * scaleSV.value * zoom.value;
    if (!scrollable || total <= size.h || size.h === 0) return Skia.Path.Make();
    const thumbH = Math.max(40, (size.h / total) * size.h);
    const y = (scrollY.value / Math.max(1, total - size.h)) * (size.h - thumbH);
    return Skia.Path.RRect(Skia.RRectXY(Skia.XYWHRect(size.w - 6, y, 3, thumbH), 1.5, 1.5));
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize({ w, h });
  };

  return (
    <View style={[styles.wrap, style]} onLayout={onLayout}>
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          {size.w > 0 && (
            <Canvas style={StyleSheet.absoluteFill}>
              <Group transform={transform}>
                <Picture picture={paperPicture} />
                {overlay}
                <Picture picture={picture} />
                {/* Cizim motorunu (cizgi golgelendiricisi) sayfa acilirken hazirlar; ilk
                    cizgide takilma olmaz. Kagit renginde, kenar boslugunda: gorunmez. */}
                <Path path={warmPath} style="stroke" strokeWidth={width} color={PAPER.bg} strokeCap="round" strokeJoin="round" />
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
      {/* Metin katmani tuvalin hareket alaninin DISINDA: klavye tuslari (bosluk, Enter)
          cizim hareketini tetiklemez ve kutunun icine dokununca imlec yerlesir. */}
      {size.w > 0 && texts && texts.length > 0 ? (
        <Animated.View pointerEvents="box-none" style={[styles.textLayer, { width: PAGE_WIDTH, height }, textLayerStyle]}>
          {texts.map((item) => {
            const size = item.size ?? TEXT_SIZE;
            const font = { fontSize: size, lineHeight: lineHeightFor(size) };
            const box = { left: item.x, top: item.y };
            const record = (e: LayoutChangeEvent) => {
              const l = e.nativeEvent.layout;
              boxes.current.set(item.id, { x: l.x, y: l.y, w: l.width, h: l.height });
            };
            return item.id === editingTextId ? (
              <TextInput
                key={item.id}
                value={item.text}
                onChangeText={(v) => onTextChange?.(item.id, v)}
                ref={editInput}
                onLayout={record}
                autoFocus
                multiline
                scrollEnabled={false}
                placeholder={tx('Yazın…')}
                placeholderTextColor={PAPER.muted}
                accessibilityLabel={tx('Klavyeyle yazı')}
                style={[styles.text, styles.editing, box, font, { width: editWidth(item), color: item.color, fontFamily: fonts.body, borderColor: t.accent }]}
              />
            ) : (
              <RNText key={item.id} onLayout={record} pointerEvents="none" style={[styles.text, box, font, { maxWidth: textBoxWidth(item.x), color: item.color, fontFamily: fonts.body }]}>
                {item.text}
              </RNText>
            );
          })}
        </Animated.View>
      ) : null}
      {zoomLabel > 1 ? (
        <Pressable onPress={resetZoom} accessibilityRole="button" accessibilityLabel={tx('Yakınlaştırmayı sıfırla')} style={[styles.zoomPill, { backgroundColor: t.surface, borderColor: t.border }]}>
          <RNText style={{ fontFamily: fonts.medium, fontSize: 13, color: t.label }}>{`${Math.round(zoomLabel * 100)}%  ·  ${tx('Sıfırla')}`}</RNText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  textLayer: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  text: { position: 'absolute', paddingHorizontal: 4, paddingVertical: 0 },
  editing: { borderWidth: 1.5, borderRadius: 6, borderStyle: 'dashed', backgroundColor: 'rgba(255,255,255,0.85)', outlineStyle: 'none' } as object,
  zoomPill: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    paddingHorizontal: 12,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  wrap: {
    flex: 1,
    backgroundColor: PAPER.bg,
    overflow: 'hidden',
  },
});
