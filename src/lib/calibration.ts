/**
 * El yazisi kalibrasyonu: kullanici alfabeyi, rakamlari, isaretleri ve birkac
 * ornek kelimeyi kendi eliyle yazar. Bu ornekler bir "referans sayfasi"
 * gorseline donusturulur ve her okuma isteginde modele "bu kisinin harfleri
 * boyle gorunur" diye verilir. Kullanici duzeltmeleri (textdiff.ts) ile
 * birlikte uygulamanin el yazisini zamanla daha iyi okumasini saglar.
 */
import { useSyncExternalStore } from 'react';

import { getLang } from '../i18n';

import type { GridSpec } from './ink';
import { getJson, setJson } from './kv';
import { type Correction, mergeCorrections } from './textdiff';
import type { Stroke } from './types';

export interface CalibrationStep {
  id: string;
  title: string;
  hint: string;
  items: string[];
  /** Hucre sekli: tek karakter icin kare, kelimeler icin genis. */
  shape: 'char' | 'word';
}

const STEPS_TR: CalibrationStep[] = [
  { id: 'upper1', title: 'Büyük harfler', hint: '1 / 3', shape: 'char', items: ['A', 'B', 'C', 'Ç', 'D', 'E', 'F', 'G', 'Ğ', 'H'] },
  { id: 'upper2', title: 'Büyük harfler', hint: '2 / 3', shape: 'char', items: ['I', 'İ', 'J', 'K', 'L', 'M', 'N', 'O', 'Ö', 'P'] },
  { id: 'upper3', title: 'Büyük harfler', hint: '3 / 3', shape: 'char', items: ['R', 'S', 'Ş', 'T', 'U', 'Ü', 'V', 'Y', 'Z', 'W'] },
  { id: 'lower1', title: 'Küçük harfler', hint: '1 / 3', shape: 'char', items: ['a', 'b', 'c', 'ç', 'd', 'e', 'f', 'g', 'ğ', 'h'] },
  { id: 'lower2', title: 'Küçük harfler', hint: '2 / 3', shape: 'char', items: ['ı', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'ö', 'p'] },
  { id: 'lower3', title: 'Küçük harfler', hint: '3 / 3', shape: 'char', items: ['r', 's', 'ş', 't', 'u', 'ü', 'v', 'y', 'z', 'w'] },
  { id: 'digits', title: 'Rakamlar', hint: '0 - 9', shape: 'char', items: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },
  { id: 'marks', title: 'İşaretler', hint: 'Soru işaretinizi özellikle net yazın', shape: 'char', items: ['?', '!', '.', ',', ':', '-', '/', '(', ')', '%'] },
  { id: 'extra', title: 'Ek harfler ve işaretler', hint: 'Q, X ve sık kullanılan semboller', shape: 'char', items: ['Q', 'X', 'q', 'x', '+', '=', '@', '&', '*', '>'] },
  {
    id: 'words',
    title: 'Örnek kelimeler',
    hint: 'Her kutuya yazıldığı gibi, normal hızınızda yazın',
    shape: 'word',
    items: ['Toplantı', 'Araştır?', 'KDV nedir?', 'Yarın 14:30', 'Önümüzdeki hafta', 'Pijamalı hasta yağız şoföre'],
  },
];

// Ingilizce: Turkce harfler yerine Ingilizce alfabe; adim kimlikleri ayni.
const STEPS_EN: CalibrationStep[] = [
  { id: 'upper1', title: 'Capital letters', hint: '1 / 3', shape: 'char', items: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] },
  { id: 'upper2', title: 'Capital letters', hint: '2 / 3', shape: 'char', items: ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'] },
  { id: 'upper3', title: 'Capital letters', hint: '3 / 3', shape: 'char', items: ['U', 'V', 'W', 'X', 'Y', 'Z', '&', '@', '#', '+'] },
  { id: 'lower1', title: 'Lowercase letters', hint: '1 / 3', shape: 'char', items: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] },
  { id: 'lower2', title: 'Lowercase letters', hint: '2 / 3', shape: 'char', items: ['k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't'] },
  { id: 'lower3', title: 'Lowercase letters', hint: '3 / 3', shape: 'char', items: ['u', 'v', 'w', 'x', 'y', 'z', '=', '*', '>', '$'] },
  { id: 'digits', title: 'Numbers', hint: '0 - 9', shape: 'char', items: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },
  { id: 'marks', title: 'Punctuation', hint: 'Write your question mark especially clearly', shape: 'char', items: ['?', '!', '.', ',', ':', '-', '/', '(', ')', '%'] },
  { id: 'extra', title: 'More symbols', hint: 'Symbols you often use', shape: 'char', items: ['"', "'", ';', '<', '[', ']', '€', '£', '~', '_'] },
  {
    id: 'words',
    title: 'Sample words',
    hint: 'Write each box as shown, at your normal speed',
    shape: 'word',
    items: ['Meeting', 'Research?', 'What is VAT?', 'Tomorrow 2:30', 'Next week', 'The quick brown fox'],
  },
];

/** Kalibrasyon adimlari (uygulamanin diline gore). */
export function calibrationSteps(): CalibrationStep[] {
  return getLang() === 'en' ? STEPS_EN : STEPS_TR;
}

/** Kalibrasyon tuvalinin izgarasi (sayfa birimiyle, tuval genisligi 1000). */
export function gridFor(step: CalibrationStep): GridSpec {
  if (step.shape === 'word') {
    return { cols: 2, rows: 3, cellW: 480, cellH: 190, originX: 20, originY: 10 };
  }
  return { cols: 5, rows: 2, cellW: 192, cellH: 230, originX: 20, originY: 10 };
}

export function canvasHeightFor(step: CalibrationStep): number {
  const g = gridFor(step);
  return g.originY + g.rows * g.cellH + 10;
}

export interface CalibrationData {
  /** karakter / kelime -> o hucredeki darbeler (hucre koordinatlarina tasinmis) */
  samples: Record<string, Stroke[]>;
  completedSteps: string[];
  updatedAt: number;
  /** Kullanici duzeltmelerinden ogrenilen "okunan -> dogru" ciftleri. */
  corrections: Correction[];
  /** Referans sayfasinin onbellekteki PNG'si (base64). */
  sheetPng?: string;
  sheetLegend?: string;
}

const KEY = 'calibration:v1';
let data: CalibrationData = { samples: {}, completedSteps: [], updatedAt: 0, corrections: [] };
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export async function loadCalibration(): Promise<CalibrationData> {
  if (loaded) return data;
  data = await getJson<CalibrationData>(KEY, data);
  data.corrections ??= [];
  loaded = true;
  emit();
  return data;
}

export function getCalibration(): CalibrationData {
  return data;
}

async function save() {
  data = { ...data, updatedAt: Date.now() };
  emit();
  await setJson(KEY, data);
}

export async function saveStepSamples(step: CalibrationStep, perItem: Record<string, Stroke[]>) {
  const samples = { ...data.samples, ...perItem };
  const completed = new Set(data.completedSteps);
  completed.add(step.id);
  // Ornekler degisti: referans sayfasi yeniden uretilecek.
  data = { ...data, samples, completedSteps: [...completed], sheetPng: undefined, sheetLegend: undefined };
  await save();
}

export async function setSheet(png: string, legend: string) {
  data = { ...data, sheetPng: png, sheetLegend: legend };
  await setJson(KEY, data);
}

export async function addCorrections(fresh: { read: string; correct: string }[]) {
  if (fresh.length === 0) return;
  data = { ...data, corrections: mergeCorrections(data.corrections, fresh) };
  await save();
}

export async function removeCorrection(read: string, correct: string) {
  data = {
    ...data,
    corrections: data.corrections.filter((c) => !(c.read === read && c.correct === correct)),
  };
  await save();
}

export async function resetCalibration() {
  data = { samples: {}, completedSteps: [], updatedAt: Date.now(), corrections: data.corrections };
  await save();
}

export function calibrationProgress(d: CalibrationData = data): number {
  const steps = calibrationSteps();
  return d.completedSteps.filter((s) => steps.some((c) => c.id === s)).length / steps.length;
}

export function useCalibration(): CalibrationData {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => data,
  );
}

/**
 * Referans sayfasindaki dizilimi anlatan metin. Gorseldeki etiketler bir
 * sebeple cizilemezse model bu listeden hangi kutunun hangi harf oldugunu bilir.
 */
export function buildLegend(rows: string[][]): string {
  return rows.map((r, i) => `Satır ${i + 1}: ${r.map((c) => `[${c}]`).join(' ')}`).join('\n');
}

/** Modele verilecek duzeltme ipuclari (en sik olanlar). */
export function correctionHints(d: CalibrationData = data, limit = 40): string {
  return d.corrections
    .slice(0, limit)
    .map((c) => `"${c.read}" -> "${c.correct}"${c.count > 1 ? ` (${c.count} kez)` : ''}`)
    .join('\n');
}
