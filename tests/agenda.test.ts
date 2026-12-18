import { describe, expect, it } from 'vitest';

import { buildAgenda, relatedLabel, reminderContent } from '@/lib/agenda';
import { dayKey, monthGrid, quickDueOptions, toLocalIso } from '@/lib/dates';
import type { Insight, Note } from '@/lib/types';

const now = new Date(2026, 10, 29, 10, 0); // 29 Kasim 2026 Pazar

const task = (id: string, text: string, due: Date | null, extra: Partial<Insight> = {}): Insight => ({
  id,
  kind: 'task',
  text,
  original: text,
  due: due ? toLocalIso(due) : null,
  assignee: null,
  status: 'open',
  createdAt: 1,
  ...extra,
});

const note = (id: string, title: string, insights: Insight[], extra: Partial<Note> = {}): Note => ({
  id,
  title,
  createdAt: new Date(2026, 10, 29, 9, 30).getTime(),
  updatedAt: 0,
  height: 1600,
  strokes: [],
  analysis: null,
  insights,
  meeting: null,
  textEdited: false,
  ...extra,
});

describe('monthGrid', () => {
  it('starts on Monday and has 42 days', () => {
    const g = monthGrid(2026, 10); // Kasim 2026: 1 Kasim Pazar
    expect(g).toHaveLength(42);
    expect(g[0].getDay()).toBe(1);
    expect(dayKey(g[0])).toBe('2026-10-26');
    expect(dayKey(g[6])).toBe('2026-11-01');
  });
});

describe('quickDueOptions', () => {
  it('drops options that are already past', () => {
    const late = new Date(2026, 10, 29, 18, 0);
    expect(quickDueOptions(late).map((o) => o.label)).toEqual(['Yarın 09:00', 'Cuma 17:00', 'Gelecek hafta']);
  });
});

describe('buildAgenda', () => {
  const n = note('n1', 'Bütçe toplantısı', [
    task('a', 'Raporu bitir', new Date(2026, 11, 4, 17, 0), { assignee: 'Ayşe' }),
    task('b', 'Teklifi gönder', new Date(2026, 11, 4, 10, 0)),
    task('c', 'Faturayı kes', new Date(2026, 10, 27, 9, 0)),
    task('d', 'Rakip listesini hazırla', null),
    task('e', 'Biten tarihsiz', null, { status: 'done' }),
    { ...task('q', 'KDV ne demek?', null), kind: 'question' },
  ]);
  const agenda = buildAgenda([n], now);

  it('puts dated tasks on their day sorted by time', () => {
    expect(agenda.tasksByDay.get('2026-12-04')?.map((e) => e.insight.id)).toEqual(['b', 'a']);
  });
  it('lists overdue, undated (open only) and ignores questions', () => {
    expect(agenda.overdue.map((e) => e.insight.id)).toEqual(['c']);
    expect(agenda.undated.map((e) => e.insight.id)).toEqual(['d']);
  });
  it('places the note on the day it was taken', () => {
    expect(agenda.notesByDay.get('2026-11-29')?.map((x) => x.id)).toEqual(['n1']);
  });
});

describe('reminder text', () => {
  it('says what it is and which meeting it came from', () => {
    const n = note('n1', 'Bütçe toplantısı', []);
    const c = reminderContent(n, task('a', 'Raporu bitir', new Date(2026, 11, 4, 17, 0), { assignee: 'Ayşe' }));
    expect(c.title).toBe('Raporu bitir');
    expect(c.body).toBe('Toplantı: Bütçe toplantısı, 29 Kasım · Sorumlu: Ayşe · Son tarih 17:00');
  });
  it('uses the calendar meeting title when there is one', () => {
    const n = note('n2', 'Benim başlığım', [], {
      meeting: { eventTitle: 'Haftalık satış', start: new Date(2026, 10, 30, 14, 0).toISOString(), end: '', attendees: [] },
    });
    expect(relatedLabel(n)).toBe('Haftalık satış, 30 Kasım');
  });
  it('calls an untitled note a note, not a meeting', () => {
    const n = note('n3', 'Not, 29 Kas 09:30', []);
    expect(reminderContent(n, task('x', 'Ara', null)).body).toBe('Not: Not, 29 Kas 09:30');
  });
});
