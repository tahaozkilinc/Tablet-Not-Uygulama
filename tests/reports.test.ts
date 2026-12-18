/** Yapay zeka icerigini bildirme: tabloya giden satir sinirlara uyar. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth', () => ({ supabase: null, getSession: () => null }));
const { reportRow, sendReport } = await import('@/lib/reports');

describe('bildirim', () => {
  it('uzun metinler tablonun sinirina kirpilir; bos model null olur', () => {
    const r = reportRow({ kind: 'answer', reason: 'offensive', question: 'q'.repeat(900), content: 'c'.repeat(9000) });
    expect(r.question).toHaveLength(500);
    expect(r.content).toHaveLength(4000);
    expect(r.model).toBeNull();
  });
  it('hesapsiz kullanimda yalnizca cihazda gizlenir', async () => {
    await expect(sendReport({ kind: 'answer', reason: 'wrong', question: 'KDV?', content: 'x' })).resolves.toBe('local');
  });
});
