/**
 * Ilk acilis: kisa tanitim, ekranlardaki "burada bunu yapin" ipuclari ve
 * ornek not. Amac: hicbir ayar yapmadan once Hatt'in ne yaptigini gostermek.
 */
import { useSyncExternalStore } from 'react';

import { getJson, setJson } from './kv';
import { putNote } from './notes';
import sampleInk from './sampleInk.json';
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

/**
 * Ornek not: el yazisi (Hershey Script fontu, kamu mali) ve Hatt'in bu sayfayi
 * okudugunda uretecegi sonuclar. Yapay zeka cagrilmaz; tarihler bugune gore.
 */
export function buildSampleNote(now = new Date()): Note {
  const t0 = now.getTime() - 20 * 60_000;
  const strokes = (sampleInk as { scale: number; strokes: number[][] }).strokes.map((pts, i) => ({
    id: `ornek${i}`,
    color: '#1F1C17',
    width: 2.6,
    points: pts.map((v) => v / sampleInk.scale),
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
  const text = [
    'Haftalık bütçe toplantısı',
    '- 2027 bütçesi onaylandı',
    '- KDV iadesi ne zaman yatar?',
    '- Rakip fiyatlarını araştır?',
    '- Rapor cumaya kadar bitsin - Ayşe',
    "- Yarın 15:00 Mehmet'i ara",
    'Karar: pazarlama %10 azalacak',
  ].join('\n');
  return {
    id: SAMPLE_ID,
    title: 'Örnek: Haftalık bütçe toplantısı',
    createdAt: t0,
    updatedAt: t0,
    height: 1600,
    strokes,
    sample: true,
    meeting: null,
    textEdited: false,
    analysis: {
      title: 'Haftalık bütçe toplantısı',
      text,
      rawText: text,
      summary: '2027 bütçesi onaylandı; pazarlama bütçesi yüzde 10 azalacak. Ayşe raporu cuma günü teslim edecek.',
      analyzedAt: last + 8000,
      strokesUntil: last,
      uncertain: [],
    },
    insights: [
      ins({
        id: 'o1',
        kind: 'question',
        text: 'KDV iadesi ne zaman yatar?',
        status: 'answered',
        answer:
          'Süre, iadenin türüne ve talebin nasıl belgelendiğine göre değişir: vergi dairesi talebi ve belgeleri inceledikten sonra iade yapılır. Teminatla ya da YMM raporuyla verilen talepler genellikle daha hızlı sonuçlanır. Güncel süreler için Gelir İdaresi Başkanlığı rehberine bakın.',
        sources: [{ title: 'Gelir İdaresi Başkanlığı', url: 'https://www.gib.gov.tr' }],
        answeredBy: 'Örnek cevap',
      }),
      ins({
        id: 'o2',
        kind: 'research',
        text: 'Rakip fiyatlarını araştır',
        status: 'answered',
        answer:
          'Bu örnek notta gerçek araştırma yapılmadı. Kendi notunuzda "araştır" ya da soru işaretiyle biten satırlar yapay zekaya gider; cevap kaynaklarıyla birlikte burada görünür.',
        answeredBy: 'Örnek cevap',
      }),
      ins({ id: 'o3', kind: 'task', text: 'Raporu bitir', assignee: 'Ayşe', due: at(now, fridayOffset(now), 18) }),
      ins({ id: 'o4', kind: 'reminder', text: "Mehmet'i ara", due: at(now, 1, 15) }),
      ins({ id: 'o5', kind: 'decision', text: '2027 bütçesi onaylandı' }),
      ins({ id: 'o6', kind: 'decision', text: 'Pazarlama bütçesi yüzde 10 azalacak' }),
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
