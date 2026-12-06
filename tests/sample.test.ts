/** Ornek not: yapay zeka olmadan da Hatt'in ne yaptigini gostermeli. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, f: unknown) => f, setJson: async () => {} }));
vi.mock('@/lib/notes', () => ({ putNote: async () => {} }));

const { buildSampleNote, SAMPLE_ID } = await import('@/lib/onboarding');
const { searchNotes } = await import('@/lib/searchCore');
const { toMeta, PAGE_WIDTH } = await import('@/lib/types');

describe('ornek not', () => {
  const now = new Date(2026, 10, 29, 10, 0); // pazar
  const n = buildSampleNote(now);

  it('el yazisi sayfanin icinde ve okunmus durumda (yapay zekaya gonderilmez)', () => {
    expect(n.id).toBe(SAMPLE_ID);
    expect(n.sample).toBe(true);
    expect(n.strokes.length).toBeGreaterThan(200);
    const xs = n.strokes.flatMap((s) => s.points.filter((_, i) => i % 2 === 0));
    const ys = n.strokes.flatMap((s) => s.points.filter((_, i) => i % 2 === 1));
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(PAGE_WIDTH);
    expect(Math.max(...ys)).toBeLessThan(n.height);
    // Son darbe okunmus sayilir: otomatik okuma tetiklenmez.
    expect(n.analysis!.strokesUntil).toBe(Math.max(...n.strokes.map((s) => s.t)));
  });
  it('soru cevabi, tarihli gorevler ve kararlar var; tarihler gelecekte', () => {
    const kinds = n.insights.map((i) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(['question', 'research', 'task', 'reminder', 'decision']));
    for (const i of n.insights.filter((x) => x.due)) expect(Date.parse(i.due!)).toBeGreaterThan(now.getTime());
    const friday = new Date(n.insights.find((i) => i.kind === 'task')!.due!);
    expect(friday.getDay()).toBe(5);
    expect(n.insights.some((i) => i.notificationId)).toBe(false);
  });
  it('cuma gunu acilirsa gorev gelecek cumaya duser', () => {
    const fri = buildSampleNote(new Date(2026, 11, 4, 19, 0));
    const due = new Date(fri.insights.find((i) => i.kind === 'task')!.due!);
    expect(due.getDay()).toBe(5);
    expect(due.getTime()).toBeGreaterThan(new Date(2026, 11, 4, 19, 0).getTime());
  });
  it('listede ornek olarak gorunur ve aramada bulunur', () => {
    expect(toMeta(n).sample).toBe(true);
    expect(searchNotes([n], 'butce')[0].noteId).toBe(SAMPLE_ID);
    expect(searchNotes([n], 'Ayse rapor')[0].noteId).toBe(SAMPLE_ID);
  });
});
