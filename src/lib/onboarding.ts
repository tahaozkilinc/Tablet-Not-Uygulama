/**
 * Ilk acilis: kisa tanitim, ekranlardaki "burada bunu yapin" ipuclari ve
 * ornek not. Amac: hicbir ayar yapmadan once Hatt'in ne yaptigini gostermek.
 */
import { useSyncExternalStore } from 'react';

import { getLang } from '../i18n';
import { getJson, setJson } from './kv';
import { putNote } from './notes';
import sampleInk from './sampleInk.json';
import sampleInkEn from './sampleInk.en.json';
import type { Insight, Note } from './types';

interface State {
  welcomeSeen: boolean;
  sampleCreated: boolean;
  tips: string[];
}

const KEY = 'onboarding:v1';
let state: State | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const emit = () => listeners.forEach((l) => l());

export async function loadOnboarding(): Promise<State> {
  if (!state) {
    state = { welcomeSeen: false, sampleCreated: false, tips: [], ...(await getJson<Partial<State>>(KEY, {})) };
    emit();
  }
  return state;
}

async function save(patch: Partial<State>) {
  state = { ...(state ?? (await loadOnboarding())), ...patch };
  emit();
  await setJson(KEY, state);
}

/** Yuklenene kadar null. */
export function useOnboarding(): State | null {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export const markWelcomeSeen = () => save({ welcomeSeen: true });
export const dismissTip = (id: string) => save({ tips: [...new Set([...(state?.tips ?? []), id])] });
export const resetOnboarding = () => save({ welcomeSeen: false, tips: [] });

export const SAMPLE_ID = 'n_ornek';

function at(base: Date, addDays: number, hour: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

/** Bu haftanin cumasi (bugun cuma ya da sonrasiysa gelecek cuma). */
function fridayOffset(d: Date): number {
  const day = d.getDay(); // 0 pazar ... 5 cuma
  return day < 5 && day !== 0 ? 5 - day : day === 0 ? 5 : 12 - day;
}

/** Ornek notun el yazisi (uygulamanin diline gore). */
export function sampleInkFor(): { scale: number; strokes: number[][] } {
  return getLang() === 'en' ? sampleInkEn : sampleInk;
}

/**
 * Ornek not: el yazisi (Hershey Script fontu, kamu mali) ve Hatt'in bu sayfayi
 * okudugunda uretecegi sonuclar. Yapay zeka cagrilmaz; tarihler bugune gore.
 */
export function buildSampleNote(now = new Date()): Note {
  const t0 = now.getTime() - 20 * 60_000;
  const ink = sampleInkFor();
  const strokes = ink.strokes.map((pts, i) => ({
    id: `ornek${i}`,
    color: '#1F1C17',
    width: 2.6,
    points: pts.map((v) => v / ink.scale),
    t: t0 + i * 400,
  }));
  const last = strokes[strokes.length - 1].t;
  const ins = (p: Partial<Insight> & Pick<Insight, 'id' | 'kind' | 'text'>): Insight => ({
    original: p.text,
    due: null,
    assignee: null,
    status: 'open',
    createdAt: last,
    ...p,
  });
  const en = getLang() === 'en';
  const text = (
    en
      ? [
          'Weekly budget meeting',
          '- 2027 budget approved',
          '- When is the VAT refund paid?',
          '- Research competitor prices?',
          '- Report due Friday - Ayse',
          '- Call Mehmet tomorrow 3 pm',
          'Decision: marketing cut by 10%',
        ]
      : [
          'Haftalık bütçe toplantısı',
          '- 2027 bütçesi onaylandı',
          '- KDV iadesi ne zaman yatar?',
          '- Rakip fiyatlarını araştır?',
          '- Rapor cumaya kadar bitsin - Ayşe',
          "- Yarın 15:00 Mehmet'i ara",
          'Karar: pazarlama %10 azalacak',
        ]
  ).join('\n');
  const sampleAnswer = en ? 'Sample answer' : 'Örnek cevap';
  return {
    id: SAMPLE_ID,
    title: en ? 'Sample: Weekly budget meeting' : 'Örnek: Haftalık bütçe toplantısı',
    createdAt: t0,
    updatedAt: t0,
    height: 1600,
    strokes,
    sample: true,
    meeting: null,
    textEdited: false,
    analysis: {
      title: en ? 'Weekly budget meeting' : 'Haftalık bütçe toplantısı',
      text,
      rawText: text,
      summary: en
        ? 'The 2027 budget was approved; the marketing budget will be cut by 10%. Ayse will deliver the report on Friday.'
        : '2027 bütçesi onaylandı; pazarlama bütçesi yüzde 10 azalacak. Ayşe raporu cuma günü teslim edecek.',
      analyzedAt: last + 8000,
      strokesUntil: last,
      uncertain: [],
    },
    insights: [
      ins({
        id: 'o1',
        kind: 'question',
        text: en ? 'When is the VAT refund paid?' : 'KDV iadesi ne zaman yatar?',
        status: 'answered',
        answer: en
          ? 'It depends on the type of refund and how the claim is documented: the tax office pays after reviewing the claim and the documents. Claims backed by a guarantee or an auditor report are usually settled faster. Check your tax authority for current timelines.'
          : 'Süre, iadenin türüne ve talebin nasıl belgelendiğine göre değişir: vergi dairesi talebi ve belgeleri inceledikten sonra iade yapılır. Teminatla ya da YMM raporuyla verilen talepler genellikle daha hızlı sonuçlanır. Güncel süreler için Gelir İdaresi Başkanlığı rehberine bakın.',
        sources: [en ? { title: 'Revenue Administration (GIB)', url: 'https://www.gib.gov.tr' } : { title: 'Gelir İdaresi Başkanlığı', url: 'https://www.gib.gov.tr' }],
        answeredBy: sampleAnswer,
      }),
      ins({
        id: 'o2',
        kind: 'research',
        text: en ? 'Research competitor prices' : 'Rakip fiyatlarını araştır',
        status: 'answered',
        answer: en
          ? 'No real research was done for this sample note. In your own notes, lines ending with a question mark or saying "research" go to the AI; the answer appears here with its sources.'
          : 'Bu örnek notta gerçek araştırma yapılmadı. Kendi notunuzda "araştır" ya da soru işaretiyle biten satırlar yapay zekaya gider; cevap kaynaklarıyla birlikte burada görünür.',
        answeredBy: sampleAnswer,
      }),
      ins({ id: 'o3', kind: 'task', text: en ? 'Finish the report' : 'Raporu bitir', assignee: en ? 'Ayse' : 'Ayşe', due: at(now, fridayOffset(now), 18) }),
      ins({ id: 'o4', kind: 'reminder', text: en ? 'Call Mehmet' : "Mehmet'i ara", due: at(now, 1, 15) }),
      ins({ id: 'o5', kind: 'decision', text: en ? '2027 budget approved' : '2027 bütçesi onaylandı' }),
      ins({ id: 'o6', kind: 'decision', text: en ? 'Marketing budget cut by 10%' : 'Pazarlama bütçesi yüzde 10 azalacak' }),
    ],
  };
}

/** Ilk acilista ornek notu bir kez ekler (kullanici silerse geri gelmez). */
export async function ensureSampleNote(): Promise<void> {
  const s = await loadOnboarding();
  if (s.sampleCreated) return;
  await putNote(buildSampleNote());
  await save({ sampleCreated: true });
}
