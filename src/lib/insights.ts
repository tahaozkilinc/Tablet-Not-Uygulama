/**
 * Yeni analiz sonucunu mevcut ogelerle birlestirir. Not her okundugunda model
 * tum ogeleri bastan listeler; daha once cevaplanmis sorularin cevaplari,
 * kurulmus hatirlaticilar ve "tamamlandi" isaretleri kaybolmamalidir.
 */
import type { AnalysisResult } from '@/ai/schema';

import { parseIso, relativeDue, toLocalIso } from './dates';
import { uid } from './ink';
import type { Insight, Note } from './types';
import { tx } from '../i18n';

function words(s: string): string[] {
  return s
    .toLocaleLowerCase('tr')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function similarity(a: string, b: string): number {
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  if (wa.size === 0 && wb.size === 0) return 1;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter++;
  return inter / (wa.size + wb.size - inter);
}

export interface MergeResult {
  insights: Insight[];
  /** Yeni eklenen ogeler (hatirlatici kurmak / cevaplamak icin). */
  added: Insight[];
  /** Tarihi degisen ogeler (hatirlaticiyi yeniden kurmak icin). */
  rescheduled: Insight[];
  /** Kagittan silinmis, kaldirilan ogeler (bildirimlerini iptal etmek icin). */
  removed: Insight[];
}

/** Kullanicinin sildigi bir ogeye (kagittaki ya da duzeltilmis haline) benziyor mu? */
export function isDismissed(item: { text: string; original: string }, dismissed: readonly string[] = []): boolean {
  return dismissed.some((d) => similarity(d, item.original) >= 0.8 || similarity(d, item.text) >= 0.8);
}

type Item = AnalysisResult['items'][number];

/**
 * Hatirlatma zamani: "haftaya bugun", "haftaya bu saatlerde", "2 gun sonra" gibi goreli
 * ifadeler, maddenin yazildigi ana gore uygulamada cozulur (modelin tarihi yerine;
 * sunucudaki talimat eski olsa da ayni kural gecerli olur). Rakamla yazilan saat her
 * zaman kazanir; saat yoksa sabah 09:00, "bu saatlerde" denmisse yazildigi saat.
 */
export function resolveDue(item: Item, writtenAt: number): string | null {
  if (item.kind !== 'task' && item.kind !== 'reminder') return item.due;
  const anchor = new Date(writtenAt);
  const model = parseIso(item.due);
  const d = relativeDue(item.original, anchor, model) ?? (item.text !== item.original ? relativeDue(item.text, anchor, model) : null);
  return d ? toLocalIso(d) : item.due;
}

/**
 * writtenAt: bu okumadaki en yeni yazinin zamani (yeni maddelerin goreli tarihleri buna
 * gore cozulur; onceden bulunan maddelerde ilk bulunduklari an kullanilir, boylece not
 * yeniden okununca tarih kaymaz).
 */
export function mergeInsights(existing: Insight[], items: AnalysisResult['items'], now = Date.now(), dismissed: readonly string[] = [], writtenAt = now): MergeResult {
  const used = new Set<string>();
  const out: Insight[] = [];
  const added: Insight[] = [];
  const rescheduled: Insight[] = [];

  for (const item of items) {
    // Kullanici bu soruyu / hatirlaticiyi silmisti: kagitta dursa da geri eklenmez.
    if (isDismissed(item, dismissed)) continue;
    let best: Insight | null = null;
    let bestScore = 0;
    for (const ex of existing) {
      if (used.has(ex.id)) continue;
      const sameFamily =
        ex.kind === item.kind ||
        (['question', 'research'].includes(ex.kind) && ['question', 'research'].includes(item.kind)) ||
        (['task', 'reminder'].includes(ex.kind) && ['task', 'reminder'].includes(item.kind));
      if (!sameFamily) continue;
      const score = Math.max(similarity(ex.original, item.original), similarity(ex.text, item.text));
      if (score > bestScore) {
        bestScore = score;
        best = ex;
      }
    }
    if (best && bestScore >= 0.5) {
      used.add(best.id);
      // Kullanici duzelttiyse onun metni ve tarihi kalir; yalnizca kagittaki hal guncellenir.
      const merged: Insight = best.edited
        ? { ...best, original: item.original }
        : {
            ...best,
            kind: item.kind,
            text: item.text,
            original: item.original,
            assignee: item.assignee,
            // Kullanici tarihi kendisi degistirmediyse modelin tarihini al.
            due: resolveDue(item, best.createdAt || writtenAt) ?? best.due,
          };
      if (parseIso(merged.due)?.getTime() !== parseIso(best.due)?.getTime()) rescheduled.push(merged);
      out.push(merged);
    } else {
      const fresh: Insight = {
        id: uid('i'),
        kind: item.kind,
        text: item.text,
        original: item.original,
        due: resolveDue(item, writtenAt),
        assignee: item.assignee,
        status: 'open',
        createdAt: now,
      };
      added.push(fresh);
      out.push(fresh);
    }
  }

  const removed: Insight[] = [];
  for (const ex of existing) {
    if (used.has(ex.id)) continue;
    // Cevaplanmis ya da tamamlanmis ogeler gecmis olarak kalir; kullanicinin
    // elle ekledigi ya da duzelttigi hatirlaticilar da silinmez.
    if (ex.status === 'answered' || ex.status === 'done' || ex.manual || ex.edited) out.push(ex);
    else removed.push(ex);
  }
  return { insights: out, added, rescheduled, removed };
}

/** Ogenin turunun ekrandaki adi. */
export function kindLabel(kind: Insight['kind']): string {
  switch (kind) {
    case 'question':
      return tx('Soru');
    case 'research':
      return tx('Araştırma');
    case 'task':
      return tx('Görev');
    case 'reminder':
      return tx('Hatırlatma');
    case 'decision':
      return tx('Karar');
    default:
      return tx('Önemli');
  }
}

export function isActionable(i: Insight): boolean {
  return i.kind === 'task' || i.kind === 'reminder';
}

export function isAnswerable(i: Insight): boolean {
  return i.kind === 'question' || i.kind === 'research';
}

/** Kisisel sozluge yeni terimleri ekler (buyuk/kucuk harf duyarsiz tekillestirme). */
export function mergeGlossary(glossary: string[], terms: string[], limit = 300): string[] {
  const seen = new Set(glossary.map((g) => g.toLocaleLowerCase('tr')));
  const out = [...glossary];
  for (const t of terms) {
    const clean = t.trim();
    if (clean.length < 2 || clean.length > 40) continue;
    const k = clean.toLocaleLowerCase('tr');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(clean);
  }
  return out.slice(-limit);
}

/**
 * Yapay zeka basligi degistirebilir mi? Kullanici yazdiysa hayir. Eski notlarda
 * (isaret yokken) yalnizca otomatik verilmis basliklar ("Not, 30 Kas" ya da
 * takvimdeki toplanti adi) degistirilir.
 */
export function canAutoTitle(note: Pick<Note, 'title' | 'titleEdited' | 'meeting'>): boolean {
  if (note.titleEdited !== undefined) return !note.titleEdited;
  return /^(Not|Note), /.test(note.title) || (!!note.meeting && note.title === note.meeting.eventTitle) || !note.title.trim();
}
