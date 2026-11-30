/**
 * Gemini (ucretsiz surum): Google'in sunucusu taklit edilerek istegin bicimi,
 * cevabin okunmasi, model listesi ve hata mesajlari denenir.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  analyzeWithGemini,
  answerWithGemini,
  GEMINI_PREFERRED,
  listGeminiModels,
  makeGeminiClient,
  pickGeminiModel,
} from '@/ai/gemini';
import { cleanApiKey } from '@/ai/keys';
import { modelLabel } from '@/ai/models';
import type { AnalyzeInput } from '@/ai/schema';

const KEY = 'AIza' + 'x'.repeat(35);

type Call = { url: string; body: any; headers: Headers };
let calls: Call[] = [];

function mockFetch(handler: (url: string, body: any) => { status?: number; json: unknown }) {
  calls = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body, headers: new Headers(init?.headers) });
    const r = handler(url, body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const ANALYSIS = {
  title: 'Bütçe toplantısı',
  text: 'Bütçe toplantısı\n- KDV ne demek?',
  summary: 'Bütçe konuşuldu.',
  items: [{ kind: 'question', text: 'KDV ne demek?', original: 'KDV ne demek?', due: null, assignee: null }],
  uncertain: [],
  newTerms: ['KDV'],
};

const input: AnalyzeInput = {
  model: 'gemini-3.8-flash',
  pageImages: ['iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'],
  personal: { profile: { name: '', role: '', about: '' }, glossary: [], corrections: '', calibrationSheet: { png: 'iVBORw0KGgoSHEET', legend: 'A B C' } },
  now: '29 Kasım 2026',
  meeting: null,
  previousText: null,
};

const ok = (text: string, extra: Record<string, unknown> = {}) => ({
  json: { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', ...extra }] },
});

describe('Gemini ile okuma', () => {
  it('gorselleri, talimati ve JSON semasini dogru gonderir; cevabi dogrular', async () => {
    mockFetch(() => ok(JSON.stringify(ANALYSIS)));
    const r = await analyzeWithGemini(makeGeminiClient(KEY), input);
    expect(r.title).toBe('Bütçe toplantısı');
    const c = calls[0];
    expect(c.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    // Anahtar adres satirinda degil, baslikta gider.
    expect(c.url).not.toContain(KEY);
    expect(c.headers.get('x-goog-api-key')).toBe(KEY);
    const parts = c.body.contents[0].parts;
    expect(parts.filter((p: any) => p.inlineData).map((p: any) => p.inlineData.data)).toEqual(['iVBORw0KGgoSHEET', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB']);
    expect(c.body.generationConfig.responseMimeType).toBe('application/json');
    expect(c.body.generationConfig.responseJsonSchema.properties.items).toBeTruthy();
    expect(JSON.stringify(c.body.systemInstruction)).toContain('reading engine');
  });
  it('kod blogu icindeki JSON da okunur; semaya uymayan cevap reddedilir', async () => {
    mockFetch(() => ok('```json\n' + JSON.stringify(ANALYSIS) + '\n```'));
    expect((await analyzeWithGemini(makeGeminiClient(KEY), input)).summary).toBe('Bütçe konuşuldu.');
    mockFetch(() => ok('{"title": 3}'));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ code: 'bad_output' });
  });
  it('guvenlik filtresine takilan sayfa anlasilir hata verir', async () => {
    mockFetch(() => ({ json: { candidates: [{ finishReason: 'SAFETY' }] } }));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ code: 'refusal' });
  });
});

describe('Gemini ile cevaplama', () => {
  it('Google aramasini acar ve kaynaklari dondurur', async () => {
    mockFetch(() =>
      ok('KDV, katma değer vergisidir.', {
        groundingMetadata: { groundingChunks: [{ web: { uri: 'https://www.gib.gov.tr/kdv', title: 'GİB' } }, { web: { uri: 'https://www.gib.gov.tr/kdv', title: 'GİB' } }] },
      }),
    );
    const r = await answerWithGemini(makeGeminiClient(KEY), {
      model: 'gemini-3.8-flash', question: 'KDV ne demek?', kind: 'question', noteText: '', noteTitle: '', now: '', webSearch: true,
      profile: { name: '', role: '', about: '' }, mcpServers: [],
    });
    expect(r.answer).toContain('katma değer');
    expect(r.sources).toEqual([{ url: 'https://www.gib.gov.tr/kdv', title: 'GİB' }]);
    expect(calls[0].body.tools).toEqual([{ googleSearch: {} }]);
  });
});

describe('model listesi ve secimi', () => {
  it('gecersiz model adi istege donusmez (adres enjeksiyonu)', async () => {
    mockFetch(() => ok('{}'));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), { ...input, model: '../../x?key=1' })).rejects.toThrow(/Geçersiz model/);
    expect(calls).toHaveLength(0);
  });
  it('dusunce parcalari cevaba karismaz', async () => {
    mockFetch(() => ({ json: { candidates: [{ content: { parts: [{ text: 'gizli dusunce', thought: true }, { text: JSON.stringify(ANALYSIS) }] } }] } }));
    expect((await analyzeWithGemini(makeGeminiClient(KEY), input)).title).toBe('Bütçe toplantısı');
  });
  it('yalnizca metin ureten Flash modellerini listeler, tercih sirasina dizer', async () => {
    mockFetch(() => ({
      json: {
        models: [
          { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
          { name: 'models/gemini-3.8-flash-image', displayName: 'Image', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-005', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-4-argon', displayName: 'Argon', supportedGenerationMethods: ['generateContent'] },
        ],
      },
    }));
    const list = await listGeminiModels(makeGeminiClient(KEY));
    expect(list.map((m) => m.id)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  });
  it('secim: istenen model varsa o, yoksa tercih listesinden ilk bulunan', () => {
    expect(pickGeminiModel(['gemini-3.5-flash-lite', 'gemini-3.8-flash'])).toBe('gemini-3.8-flash');
    expect(pickGeminiModel(['gemini-3.5-flash-lite', 'gemini-3.8-flash'], 'gemini-3.5-flash-lite')).toBe('gemini-3.5-flash-lite');
    expect(pickGeminiModel(['gemini-9-flash'], 'yok')).toBe('gemini-9-flash');
    expect(pickGeminiModel([])).toBe(GEMINI_PREFERRED[0]);
  });
  it('ekranda okunur model adlari', () => {
    expect(modelLabel('gemini', 'gemini-3.8-flash')).toBe('Gemini 3.8 Flash');
    expect(modelLabel('gemini', 'gemini-3.5-flash-lite')).toBe('Gemini 3.5 Flash Lite');
    expect(modelLabel('gemini', 'gemini-flash-latest')).toBe('Gemini Flash');
    expect(modelLabel('claude', 'claude-opus-5-5')).toBe('Claude Opus 5.5');
    expect(modelLabel('openai', 'gpt-5.5')).toBe('GPT-5.5');
  });
});

describe('Gemini hata mesajlari ve anahtar bicimi', () => {
  it('ucretsiz kota dolunca (429) ne olacagini soyler', async () => {
    mockFetch(() => ({ status: 429, json: { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } } }));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ code: 'quota', message: expect.stringMatching(/ücretsiz kullanım hakkı/) });
  });
  it('gecersiz anahtar ve bolge kisitlamasi', async () => {
    mockFetch(() => ({ status: 400, json: { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } } }));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ code: 'auth', message: expect.stringMatching(/aistudio/) });
    mockFetch(() => ({ status: 400, json: { error: { code: 400, message: 'User location is not supported for the API use.', status: 'FAILED_PRECONDITION' } } }));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ message: expect.stringMatching(/bölgede/) });
  });
  it('araya giren ag cihazinin engeli anahtar hatasi sayilmaz', async () => {
    mockFetch(() => ({ status: 403, json: 'blocked by proxy' }));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ code: 'network', message: expect.stringMatching(/Google'a ulaşılamadı/) });
  });
  it('anahtar bicimi: Gemini anahtari AIza ile baslar; yanlis yere girilen anahtar yakalanir', () => {
    expect(cleanApiKey('gemini', ` ${KEY}\n`)).toBe(KEY);
    expect(() => cleanApiKey('gemini', 'sk-ant-api03-' + 'a'.repeat(60))).toThrow(/Claude ya da ChatGPT/);
    expect(() => cleanApiKey('gemini', 'merhaba-dunya-1234567890')).toThrow(/AIza/);
    expect(() => cleanApiKey('claude', KEY)).toThrow(/Gemini/);
  });
});
