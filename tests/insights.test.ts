import { describe, expect, it } from 'vitest';

import { canAutoTitle, mergeGlossary, mergeInsights, similarity } from '@/lib/insights';
import type { Insight } from '@/lib/types';

const item = (kind: Insight['kind'], text: string, due: string | null = null) => ({ kind, text, original: text, due, assignee: null });

describe('similarity', () => {
  it('is 1 for same words regardless of case and punctuation', () => expect(similarity('KDV ne demek?', 'kdv ne demek')).toBe(1));
  it('is low for different text', () => expect(similarity('rapor hazırla', 'KDV ne demek')).toBe(0));
});

describe('mergeInsights', () => {
  it('keeps answers of matched questions and adds new items', () => {
    const existing: Insight[] = [
      { id: 'q1', kind: 'question', text: 'KDV ne demek?', original: 'KDV ne demek?', due: null, assignee: null, status: 'answered', answer: 'Katma değer vergisi', createdAt: 1 },
    ];
    const r = mergeInsights(existing, [item('question', 'KDV ne demek?'), item('task', 'Raporu hazırla', '2026-12-04T17:00:00+03:00')]);
    expect(r.insights).toHaveLength(2);
    expect(r.insights[0]).toMatchObject({ id: 'q1', status: 'answered', answer: 'Katma değer vergisi' });
    expect(r.added.map((a) => a.text)).toEqual(['Raporu hazırla']);
    expect(r.removed).toEqual([]);
  });
  it('detects a changed due date', () => {
    const existing: Insight[] = [
      { id: 't1', kind: 'task', text: 'Teklif gönder', original: 'teklif gönder', due: '2026-12-01T09:00:00+03:00', assignee: null, status: 'open', createdAt: 1 },
    ];
    const r = mergeInsights(existing, [item('task', 'Teklif gönder', '2026-12-04T17:00:00+03:00')]);
    expect(r.rescheduled.map((x) => x.id)).toEqual(['t1']);
  });
  it('drops open items that were erased but keeps done ones', () => {
    const existing: Insight[] = [
      { id: 'a', kind: 'task', text: 'Silinen iş', original: 'Silinen iş', due: null, assignee: null, status: 'open', createdAt: 1 },
      { id: 'b', kind: 'task', text: 'Biten iş', original: 'Biten iş', due: null, assignee: null, status: 'done', createdAt: 1 },
    ];
    const r = mergeInsights(existing, []);
    expect(r.removed.map((x) => x.id)).toEqual(['a']);
    expect(r.insights.map((x) => x.id)).toEqual(['b']);
  });
  it('matches a question that became a research item', () => {
    const existing: Insight[] = [
      { id: 'r', kind: 'question', text: 'İstatistiki verileri araştır', original: 'İstatistiki verileri araştır?', due: null, assignee: null, status: 'answered', answer: 'x', createdAt: 1 },
    ];
    const r = mergeInsights(existing, [item('research', 'İstatistiki verileri araştır')]);
    expect(r.insights[0]).toMatchObject({ id: 'r', kind: 'research', status: 'answered' });
  });
});

describe('mergeGlossary', () => {
  it('dedupes case-insensitively and skips junk', () => {
    expect(mergeGlossary(['KDV'], ['kdv', 'Ayşe Yılmaz', 'x', ''])).toEqual(['KDV', 'Ayşe Yılmaz']);
  });
});

describe('canAutoTitle', () => {
  const meeting = { eventTitle: 'Haftalık satış', start: '', end: '', attendees: [] };
  it('kullanici basligi yazdiysa yapay zeka degistirmez', () => {
    expect(canAutoTitle({ title: 'Benim başlığım', titleEdited: true, meeting: null })).toBe(false);
    expect(canAutoTitle({ title: 'Bütçe', titleEdited: false, meeting: null })).toBe(true);
  });
  it('eski notlarda yalnizca otomatik basliklar yenilenir', () => {
    expect(canAutoTitle({ title: 'Not, 30 Kas 09:00', meeting: null })).toBe(true);
    expect(canAutoTitle({ title: 'Haftalık satış', meeting })).toBe(true);
    expect(canAutoTitle({ title: 'Elle yazılmış', meeting })).toBe(false);
  });
});
