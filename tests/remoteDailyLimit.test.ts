/**
 * Sunucu hata kodlarinin uygulama tarafinda dogru AiError koduna cevrilmesi.
 *
 * En onemlisi: ucretsiz surumun gunluk okuma/soru hakki dolunca sunucu
 * 429 ve code:'daily_limit' doner. Uygulama bunu genel 'rate' ile ayni
 * saymamali; 'daily_limit' olarak ayirmali ki kullaniciya nazik bir Pro
 * onerisi gosterebilsin (bkz. src/ai/index.ts -> promptPro).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { analyzeRemote } from '../src/ai/remote';
import { AiError } from '../src/ai/aiError';
import type { AnalyzeInput } from '../src/ai/schema';

function mockFetch(status: number, json: unknown) {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const input: AnalyzeInput = {
  model: '',
  pageImages: ['iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'],
  personal: { profile: { name: '', role: '', about: '' }, glossary: [], corrections: '', calibrationSheet: null },
  now: '2026-12-05',
  meeting: null,
  previousText: null,
  typedText: null,
};

async function codeOf(status: number, json: unknown): Promise<string> {
  try {
    await analyzeRemote('https://example.invalid', 'token', input);
    throw new Error('hata beklenirken basari dondu');
  } catch (e) {
    expect(e).toBeInstanceOf(AiError);
    return (e as AiError).code;
  }
}

describe('sunucu hata kodu -> AiError kodu', () => {
  it("gunluk hak dolunca 'daily_limit' olur (genel 'rate' degil)", async () => {
    mockFetch(429, { code: 'daily_limit', error: 'Ücretsiz sürümün günlük okuma hakkı doldu.' });
    expect(await codeOf(429, {})).toBe('daily_limit');
  });

  it("kodsuz 429 genel 'rate' olarak kalir", async () => {
    mockFetch(429, { error: 'Çok fazla istek.' });
    expect(await codeOf(429, {})).toBe('rate');
  });

  it("misafir siniri 'guest' olur", async () => {
    mockFetch(429, { code: 'guest_limit', error: 'Misafir denemesi bitti.' });
    expect(await codeOf(429, {})).toBe('guest');
  });

  it("402 abonelik gerektirir -> 'payment'", async () => {
    mockFetch(402, { error: 'Abonelik gerekli.' });
    expect(await codeOf(402, {})).toBe('payment');
  });
});
