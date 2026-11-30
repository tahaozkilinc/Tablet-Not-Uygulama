/**
 * El yazisi kalibrasyonu: harfler, rakamlar, isaretler ve birkac ornek kelime
 * kutulara tek tek yazdirilir. Sonunda kisisel "referans sayfasi" olusur.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InkCanvas } from '@/components/InkCanvas';
import { PAPER, PEN_COLORS, useTheme } from '@/components/theme';
import { Button, IconButton, Text } from '@/components/ui';
import {
  CALIBRATION_STEPS,
  canvasHeightFor,
  gridFor,
  saveStepSamples,
  setSheet,
  useCalibration,
} from '@/lib/calibration';
import { confirm, notify } from '@/lib/confirm';
import { groupStrokesByCell } from '@/lib/ink';
import { renderCalibrationSheet } from '@/lib/render';
import { useSettings } from '@/lib/settings';
import { PAGE_WIDTH, type Stroke } from '@/lib/types';
import { friendlyMessage } from '@/lib/errors';

export default function CalibrationScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const calibration = useCalibration();
  const firstOpen = CALIBRATION_STEPS.findIndex((s) => !calibration.completedSteps.includes(s.id));
  const [index, setIndex] = useState(firstOpen === -1 ? CALIBRATION_STEPS.length : firstOpen);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [canvasW, setCanvasW] = useState(0);
  const [saving, setSaving] = useState(false);
  const done = index >= CALIBRATION_STEPS.length;
  const step = CALIBRATION_STEPS[Math.min(index, CALIBRATION_STEPS.length - 1)];
  const grid = gridFor(step);
  const pageH = canvasHeightFor(step);
  const scale = canvasW / PAGE_WIDTH;

  const filled = useMemo(() => groupStrokesByCell(strokes, grid), [strokes, grid]);

  const next = async () => {
    const empty = step.items.filter((_, i) => !filled.has(i));
    if (empty.length > step.items.length / 2) {
      await confirm('Kutuların çoğu boş', 'Her kutuya üstünde yazan karakteri bir kez yazın.', 'Tamam', false);
      return;
    }
    if (empty.length > 0) {
      const ok = await confirm('Bazı kutular boş', `${empty.join(' ')} yazılmadı. Bunları atlayıp devam edilsin mi?`, 'Devam', false);
      if (!ok) return;
    }
    setSaving(true);
    const perItem: Record<string, Stroke[]> = {};
    step.items.forEach((item, i) => {
      const list = filled.get(i);
      if (list?.length) perItem[item] = list;
    });
    try {
      await saveStepSamples(step, perItem);
      const nextIndex = index + 1;
      if (nextIndex >= CALIBRATION_STEPS.length) {
        // Referans sayfasini simdi olustur ki ilk okumada hazir olsun.
        const sheet = renderCalibrationSheet({ ...calibration, samples: { ...calibration.samples, ...perItem } });
        if (sheet) await setSheet(sheet.png, sheet.legend);
      }
      setStrokes([]);
      setIndex(nextIndex);
    } catch (e) {
      // Yazilanlar ekranda kalir; kullanici yer acip tekrar deneyebilir.
      notify('Kaydedilemedi', friendlyMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return <Finished onClose={() => router.back()} onRestart={() => setIndex(0)} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background, paddingTop: insets.top + 6 }}>
      <View style={styles.head}>
        <IconButton name="x" label="Kapat" onPress={() => router.back()} color={t.accent} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text variant="headline">El yazınızı tanıtın</Text>
          <Text variant="footnote" color={t.secondary}>
            Adım {index + 1} / {CALIBRATION_STEPS.length}
          </Text>
        </View>
        <View style={{ width: 40 }} />
      </View>
      <View style={[styles.progress, { backgroundColor: t.fill }]}>
        <View style={{ width: `${(index / CALIBRATION_STEPS.length) * 100}%`, height: 4, borderRadius: 2, backgroundColor: t.accent }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]} scrollEnabled={false}>
        <Text variant="title">
          {step.title} <Text variant="title" color={t.secondary}>{step.hint.includes('/') ? step.hint : ''}</Text>
        </Text>
        <Text variant="callout" color={t.secondary} style={{ marginTop: 4, marginBottom: 14 }}>
          {step.shape === 'word'
            ? 'Her kutuya üstündeki ifadeyi normal yazınızla yazın.'
            : 'Her kutuya üstünde yazan karakteri bir kez, toplantıda yazdığınız gibi yazın.'}
          {!step.hint.includes('/') ? ` ${step.hint}.` : ''}
        </Text>

        <View
          style={[styles.canvasWrap, { height: canvasW ? pageH * scale : 300, borderColor: t.separator }]}
          onLayout={(e) => setCanvasW(e.nativeEvent.layout.width)}>
          {canvasW > 0 && (
            <>
              <InkCanvas
                strokes={strokes}
                height={pageH}
                tool="pen"
                color={PEN_COLORS[0]}
                width={settings.penWidth}
                pencilOnly={false}
                scrollable={false}
                paper="plain"
                onAddStroke={(s) => setStrokes((prev) => [...prev, s])}
              />
              {/* Kutular ve etiketler (dokunmayi engellemez) */}
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                {step.items.map((item, i) => {
                  const col = i % grid.cols;
                  const row = Math.floor(i / grid.cols);
                  const has = filled.has(i);
                  return (
                    <View
                      key={item}
                      style={[
                        styles.cell,
                        {
                          left: (grid.originX + col * grid.cellW + 6) * scale,
                          top: (grid.originY + row * grid.cellH + 6) * scale,
                          width: (grid.cellW - 12) * scale,
                          height: (grid.cellH - 12) * scale,
                          borderColor: has ? t.success : PAPER.hairline,
                        },
                      ]}>
                      <Text variant={step.shape === 'word' ? 'subhead' : 'headline'} color={has ? t.success : t.accent} style={styles.cellLabel}>
                        {item}
                      </Text>
                      <View style={[styles.baseline, { top: (grid.cellH * 0.72) * scale }]} />
                    </View>
                  );
                })}
              </View>
            </>
          )}
        </View>

        <View style={styles.buttons}>
          <Button title="Temizle" kind="plain" icon="eraser" onPress={() => setStrokes([])} disabled={!strokes.length} />
          <Button
            title="Geri al"
            kind="plain"
            icon="undo"
            onPress={() => setStrokes((s) => s.slice(0, -1))}
            disabled={!strokes.length}
          />
          <View style={{ flex: 1 }} />
          {index > 0 && <Button title="Önceki" kind="tinted" onPress={() => { setStrokes([]); setIndex(index - 1); }} />}
          <Button title={index === CALIBRATION_STEPS.length - 1 ? 'Bitir' : 'Kaydet ve devam'} onPress={next} loading={saving} />
        </View>
        <Text variant="footnote" color={t.secondary} style={{ marginTop: 14 }}>
          {'Kutuyu tam doldurmanız gerekmez; harfi normal boyutunuzda yazın. Bir kutuyu yanlış yazarsanız "Geri al" son çizgiyi siler.'}
        </Text>
      </ScrollView>
    </View>
  );
}

function Finished({ onClose, onRestart }: { onClose: () => void; onRestart: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const calibration = useCalibration();
  const sheet = useMemo(() => {
    if (calibration.sheetPng) return calibration.sheetPng;
    return renderCalibrationSheet(calibration)?.png ?? null;
  }, [calibration]);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={{ paddingTop: insets.top + 30, padding: 24, alignItems: 'center' }}>
      <Text variant="largeTitle">Hazır</Text>
      <Text variant="callout" color={t.secondary} style={{ textAlign: 'center', marginTop: 8, maxWidth: 520 }}>
        Kişisel yazı örnekleriniz kaydedildi. Hatt her notu okurken bu sayfayı kullanır. Yanlış okunan kelimeleri not ekranındaki Metin sekmesinden düzelttikçe daha da iyi okur.
      </Text>
      {sheet && (
        <View style={[styles.sheet, { borderColor: t.separator }]}>
          <Image source={{ uri: `data:image/png;base64,${sheet}` }} style={{ width: '100%', aspectRatio: 1.6 }} resizeMode="contain" />
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 24 }}>
        <Button title="Baştan yaz" kind="tinted" onPress={onRestart} />
        <Button title="Notlara dön" onPress={onClose} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  progress: { height: 4, marginHorizontal: 20, marginTop: 10, borderRadius: 2, overflow: 'hidden' },
  content: { padding: 20, maxWidth: 980, width: '100%', alignSelf: 'center' },
  canvasWrap: { borderRadius: 10, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, backgroundColor: PAPER.bg },
  cell: { position: 'absolute', borderWidth: 1.5, borderRadius: 12, borderStyle: 'dashed' },
  cellLabel: { position: 'absolute', top: 4, left: 8 },
  baseline: { position: 'absolute', left: 10, right: 10, height: 1, backgroundColor: PAPER.line },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, flexWrap: 'wrap' },
  sheet: { marginTop: 24, width: '100%', maxWidth: 720, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, overflow: 'hidden', backgroundColor: PAPER.bg },
});
