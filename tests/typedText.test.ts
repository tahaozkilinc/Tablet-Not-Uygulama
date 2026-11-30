/** Klavyeyle yazilan metin: okuma istegi ve sunucu dogrulamasi. */
import { describe, expect, it } from 'vitest';

import { analyzeUserText } from '@/ai/prompts';
import type { AnalyzeInput } from '@/ai/schema';

import { AnalyzeSchema } from '../server/validate';

const base: AnalyzeInput = {
  model: '',
  pageImages: [],
  personal: { profile: { name: '', role: '', about: '' }, glossary: [], corrections: '', calibrationSheet: null },
  now: '1 Aralik 2026',
  meeting: null,
  previousText: null,
};

describe('klavyeyle yazilan metin', () => {
  it('okuma istegine yerleriyle eklenir', () => {
    const text = analyzeUserText({ ...base, pageImages: ['x'], typedText: 'Handwriting images: image 1 covers y 120-400.\nTyped lines:\ny=256: Butce onaylandi' });
    expect(text).toContain('typed some lines with a keyboard');
    expect(text).toContain('y=256: Butce onaylandi');
    expect(text).toContain('handwritten part of the note');
  });

  it('el yazisi yoksa yalnizca yazilan metin okunur', () => {
    const text = analyzeUserText({ ...base, typedText: 'Typed lines:\ny=128: Toplanti 15:00?' });
    expect(text).toContain('no handwriting, only the typed lines');
  });

  it('sunucu gorselsiz ama metinli istegi kabul eder, ikisi de yoksa reddeder', () => {
    const body = { ...base, personal: base.personal };
    expect(AnalyzeSchema.safeParse({ ...body, typedText: 'Typed lines:\ny=128: merhaba' }).success).toBe(true);
    expect(AnalyzeSchema.safeParse({ ...body }).success).toBe(false);
    expect(AnalyzeSchema.safeParse({ ...body, typedText: '' }).success).toBe(false);
  });
});
