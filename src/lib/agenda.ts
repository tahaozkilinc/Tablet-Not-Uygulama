/**
 * Hatt'ın kendi takvimi: notlardaki gorev ve hatirlatmalar ile toplanti
 * notlarini gunlere gore toplar. Her ogenin hangi toplantidan geldigi bilinir;
 * hatirlatma bildirimleri de bu bilgiyi yazar.
 */
import { dayKey, formatDayMonth, formatTime, parseIso } from './dates';
import { isActionable } from './insights';
import type { Insight, Note } from './types';
import { tx } from '../i18n';

export interface AgendaEntry {
  note: Note;
  insight: Insight;
  due: Date | null;
}

export interface Agenda {
  /** gun anahtari -> o gunun gorevleri (saate gore sirali) */
  tasksByDay: Map<string, AgendaEntry[]>;
  /** gun anahtari -> o gun alinan notlar / toplantilar */
  notesByDay: Map<string, Note[]>;
  undated: AgendaEntry[];
  /** Zamani gecmis, bitmemis gorevler */
  overdue: AgendaEntry[];
}

export function buildAgenda(notes: Note[], now = new Date()): Agenda {
  const tasksByDay = new Map<string, AgendaEntry[]>();
  const notesByDay = new Map<string, Note[]>();
  const undated: AgendaEntry[] = [];
  const overdue: AgendaEntry[] = [];
  for (const note of notes) {
    const created = new Date(note.meeting?.start ?? note.createdAt);
    const nk = dayKey(created);
    notesByDay.set(nk, [...(notesByDay.get(nk) ?? []), note]);
    for (const insight of note.insights) {
      if (!isActionable(insight)) continue;
      const due = parseIso(insight.due);
      const entry: AgendaEntry = { note, insight, due };
      if (!due) {
        if (insight.status !== 'done') undated.push(entry);
        continue;
      }
      const k = dayKey(due);
      tasksByDay.set(k, [...(tasksByDay.get(k) ?? []), entry]);
      if (insight.status !== 'done' && due.getTime() < now.getTime()) overdue.push(entry);
    }
  }
  for (const list of tasksByDay.values()) list.sort((a, b) => a.due!.getTime() - b.due!.getTime());
  for (const list of notesByDay.values()) list.sort((a, b) => a.createdAt - b.createdAt);
  overdue.sort((a, b) => a.due!.getTime() - b.due!.getTime());
  undated.sort((a, b) => b.insight.createdAt - a.insight.createdAt);
  return { tasksByDay, notesByDay, undated, overdue };
}

/** Kullanici basligi degistirmediyse not bir "toplanti notu" degil, sade nottur. */
function isPlainNote(note: Note): boolean {
  return !note.meeting && /^(Not|Note), /.test(note.title);
}

/** "Bütçe toplantısı, 29 Kasım" ya da "Not, 29 Kas 09:30" */
export function relatedLabel(note: Note): string {
  if (isPlainNote(note)) return note.title;
  const d = new Date(note.meeting?.start ?? note.createdAt);
  return `${note.meeting?.eventTitle || note.title}, ${formatDayMonth(d)}`;
}

/**
 * Hatirlatma bildiriminin metni: ne oldugu (baslik), hangi toplantiya
 * istinaden oldugu, sorumlu ve son tarih (govde).
 */
export function reminderContent(note: Note, insight: Insight): { title: string; body: string } {
  const due = parseIso(insight.due);
  const parts = [`${isPlainNote(note) ? 'Not' : tx('Toplantı')}: ${relatedLabel(note)}`];
  if (insight.assignee) parts.push(tx('Sorumlu: {0}', insight.assignee));
  if (due) parts.push(tx('Son tarih {0}', formatTime(due)));
  // Kullanicinin ekledigi not bildirimde ayri satirda gorunur.
  const body = parts.join(' · ');
  return { title: insight.text, body: insight.detail?.trim() ? `${insight.detail.trim()}\n${body}` : body };
}
