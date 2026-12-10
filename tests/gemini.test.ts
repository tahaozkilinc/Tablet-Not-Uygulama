/**
 * Gemini (ucretsiz surum): Google'in sunucusu taklit edilerek istegin bicimi,
 * cevabin okunmasi, model listesi ve hata mesajlari denenir.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  analyzeWithGemini,
  answerWithGemini,
  geminiFallbackOrder,
  GEMINI_PREFERRED,
  listGeminiModels,
  makeGeminiClient,
  pickGeminiModel,
  resetGeminiCooldown,
  withGeminiFallback,
} from '@/ai/gemini';
import { cleanApiKey } from '@/ai/keys';
import { modelLabel } from '@/ai/models';
import { geminiFreeAi } from '../server/freeAi';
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

describe('Gemini okuma: dusunme kapatma (hiz)', () => {
  beforeEach(() => resetGeminiCooldown());

  it('analizde dusunme kapatilir (thinkingBudget: 0)', async () => {
    mockFetch(() => ok(JSON.stringify(ANALYSIS)));
    await analyzeWithGemini(makeGeminiClient(KEY), input);
    expect(calls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('dusunme ayarini tanimayan model: alansiz tekrar denenir ve o model bir daha alanli cagrilmaz', async () => {
    mockFetch((_url, body) =>
      body.generationConfig?.thinkingConfig
        ? { status: 400, json: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Unknown name "thinking_config": Cannot find field.' } } }
        : ok(JSON.stringify(ANALYSIS)),
    );
    const r = await analyzeWithGemini(makeGeminiClient(KEY), input);
    expect(r.title).toBe('Bütçe toplantısı');
    // Ilk istek dusunme ile (400), ikincisi alansiz (basari).
    expect(calls).toHaveLength(2);
    expect(calls[0].body.generationConfig.thinkingConfig).toBeTruthy();
    expect(calls[1].body.generationConfig.thinkingConfig).toBeUndefined();
    // Ayni model icin sonraki istek dogrudan alansiz gider (tek cagri).
    calls = [];
    await analyzeWithGemini(makeGeminiClient(KEY), input);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.generationConfig.thinkingConfig).toBeUndefined();
  });

  it('dusunmeyle ilgisiz bir 400 (gecersiz anahtar) tekrar denenmez', async () => {
    mockFetch(() => ({ status: 400, json: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } } }));
    await expect(analyzeWithGemini(makeGeminiClient(KEY), input)).rejects.toMatchObject({ code: 'auth' });
    expect(calls).toHaveLength(1);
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
  it('anahtar bicimi: eski (AIza) ve yeni (AQ.) Google anahtarlari kabul edilir; yanlis yere girilen anahtar yakalanir', () => {
    const NEW_KEY = 'AQ.' + 'Ab8_x-'.repeat(8);
    expect(cleanApiKey('gemini', ` ${KEY}\n`)).toBe(KEY);
    expect(cleanApiKey('gemini', ` "${NEW_KEY}" `)).toBe(NEW_KEY);
    expect(() => cleanApiKey('gemini', 'sk-ant-api03-' + 'a'.repeat(60))).toThrow(/Claude ya da ChatGPT/);
    expect(() => cleanApiKey('gemini', 'merhaba-1234')).toThrow(/eksik ya da hatalı/);
    expect(() => cleanApiKey('claude', KEY)).toThrow(/Gemini/);
    expect(() => cleanApiKey('openai', NEW_KEY)).toThrow(/Gemini/);
  });
});

describe('Gemini: yogun modelden siradakine gecis', () => {
  beforeEach(() => resetGeminiCooldown());
  const busy = { status: 503, json: { error: { code: 503, status: 'UNAVAILABLE', message: 'This model is currently experiencing high demand.' } } };
  const quota = { status: 429, json: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota.' } } };

  it('sira: once istenen model, sonra tercih sirasi; ses/gorsel/onizleme modelleri atlanir', () => {
    const available = ['gemini-3.5-flash-lite', 'gemini-3.8-flash-tts', 'gemini-3-flash-preview', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-omni-1.2-flash'];
    expect(geminiFallbackOrder(available, 'gemini-3.8-flash')).toEqual(['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']);
    const many = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
    // Bir baska Flash'tan sonra hizli Lite modeller gelir.
    expect(geminiFallbackOrder(many, 'gemini-3.8-flash')).toEqual(['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest']);
    expect(geminiFallbackOrder(available, 'gemini-3.5-flash-lite')[0]).toBe('gemini-3.5-flash-lite');
  });

  it('model yogunsa (503) ya da kotasi dolmussa (429) bir sonrakiyle okunur', async () => {
    mockFetch((url) => (url.includes('gemini-3.8-flash') ? busy : url.includes('gemini-3.6-flash') ? quota : ok(JSON.stringify(ANALYSIS))));
    const order = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
    const { result, model } = await withGeminiFallback(order, (m) => analyzeWithGemini(makeGeminiClient(KEY), { ...input, model: m }));
    expect(model).toBe('gemini-3.5-flash-lite');
    expect(result.title).toBe('Bütçe toplantısı');
    expect(calls).toHaveLength(3);
  });

  it('anahtar hatasi gibi baska hatalarda diger modeller denenmez', async () => {
    mockFetch(() => ({ status: 400, json: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } } }));
    await expect(
      withGeminiFallback(['gemini-3.8-flash', 'gemini-3.6-flash'], (m) => analyzeWithGemini(makeGeminiClient(KEY), { ...input, model: m })),
    ).rejects.toMatchObject({ code: 'auth' });
    expect(calls).toHaveLength(1);
  });

  it('yogun cikan model bir sure sona alinir, sonraki istek bosta olanla baslar', async () => {
    mockFetch((url) => (url.includes('gemini-3.8-flash') ? busy : ok(JSON.stringify(ANALYSIS))));
    const order = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
    const run = (m: string) => analyzeWithGemini(makeGeminiClient(KEY), { ...input, model: m });
    let t = 1_000;
    await withGeminiFallback(order, run, () => t);
    expect(calls).toHaveLength(2);
    calls = [];
    t += 60_000;
    expect((await withGeminiFallback(order, run, () => t)).model).toBe('gemini-3.5-flash-lite');
    expect(calls.map((c) => c.url.includes('lite'))).toEqual([true]);
    calls = [];
    t += 11 * 60_000;
    await withGeminiFallback(order, run, () => t);
    expect(calls[0].url).toContain('gemini-3.8-flash');
  });

  it('cevap vermeyen model zaman asimiyla birakilir ve siradakine gecilir', async () => {
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('gemini-3.8-flash')) {
        return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
      }
      return Promise.resolve(new Response(JSON.stringify(ok(JSON.stringify(ANALYSIS)).json), { status: 200 }));
    });
    const client = makeGeminiClient(KEY, 30);
    const { model } = await withGeminiFallback(['gemini-3.8-flash', 'gemini-3.5-flash-lite'], (m) => analyzeWithGemini(client, { ...input, model: m }));
    expect(model).toBe('gemini-3.5-flash-lite');
  });

  it('hepsi yogunsa son hata anlasilir bicimde iletilir', async () => {
    mockFetch(() => busy);
    await expect(
      withGeminiFallback(['gemini-3.8-flash', 'gemini-3.6-flash'], (m) => analyzeWithGemini(makeGeminiClient(KEY), { ...input, model: m })),
    ).rejects.toMatchObject({ code: 'rate', message: expect.stringMatching(/yoğun/) });
    expect(calls).toHaveLength(2);
  });
});

describe('Gemini: Google aramasinin kotasi olmayan anahtar', () => {
  beforeEach(() => resetGeminiCooldown());
  const q = { model: 'gemini-3.6-flash', question: 'KDV ne demek?', kind: 'question' as const, noteText: '', noteTitle: '', now: '', webSearch: true, profile: { name: '', role: '', about: '' }, mcpServers: [] };

  it('arama 429 donerse ayni modelle aramasiz cevaplanir ve bu belirtilir; bir sonraki soru dogrudan aramasiz gider', async () => {
    mockFetch((_url, body) =>
      body.tools
        ? { status: 429, json: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota' } } }
        : ok('KDV, katma değer vergisidir.'),
    );
    const r = await answerWithGemini(makeGeminiClient(KEY), q);
    expect(r).toMatchObject({ answer: 'KDV, katma değer vergisidir.', searched: false, sources: [] });
    expect(calls.map((c) => !!c.body.tools)).toEqual([true, false]);
    expect(calls[1].body.contents[0].parts[0].text).toMatch(/search is not available/);
    calls = [];
    await answerWithGemini(makeGeminiClient(KEY), q);
    expect(calls.map((c) => !!c.body.tools)).toEqual([false]);
  });

  it('arama calisiyorsa kaynaklarla doner', async () => {
    mockFetch(() => ok('KDV, katma değer vergisidir.', { groundingMetadata: { groundingChunks: [{ web: { uri: 'https://www.gib.gov.tr', title: 'GİB' } }] } }));
    const r = await answerWithGemini(makeGeminiClient(KEY), q);
    expect(r.searched).toBe(true);
    expect(r.sources).toEqual([{ url: 'https://www.gib.gov.tr', title: 'GİB' }]);
  });
});

describe('Sunucu (ucretsiz plan): yogun modelden siradakine gecis', () => {
  it('kullanilan model cevapla birlikte doner, etiket ona gore yazilir', async () => {
    resetGeminiCooldown();
    mockFetch((url) =>
      url.includes('gemini-3.8-flash')
        ? { status: 503, json: { error: { code: 503, status: 'UNAVAILABLE', message: 'high demand' } } }
        : ok(JSON.stringify(ANALYSIS)),
    );
    const free = geminiFreeAi({ apiKey: KEY, models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], freeTier: true });
    const out = await free.analyze({ ...input, model: 'gemini-3.8-flash' });
    expect(out.model).toBe('gemini-3.5-flash-lite');
    expect(free.label(out.model!)).toBe('Gemini 3.5 Flash Lite · ücretsiz');
  });
});

describe('Sunucu (ucretsiz plan): birden cok anahtar', () => {
  const KEY2 = 'AIza' + 'y'.repeat(35);
  const quota = { status: 429, json: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota.' } } };

  it('ilk anahtarin butun modelleri dolunca ikinci anahtarla okunur; dolan anahtar bir sure sona alinir', async () => {
    resetGeminiCooldown();
    calls = [];
    // Ilk anahtarin kotasi dolu, ikincisi bos.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null, headers });
      const r: { status?: number; json: unknown } = headers.get('x-goog-api-key') === KEY ? quota : ok(JSON.stringify(ANALYSIS));
      return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
    });
    let t = 1_000;
    const free = geminiFreeAi({ apiKeys: [KEY, KEY2], models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], freeTier: true, now: () => t });
    const out = await free.analyze({ ...input, model: 'gemini-3.8-flash' });
    expect(out.title).toBe('Bütçe toplantısı');
    // Ikinci anahtarda istenen model (Flash) kullanilir; ilk anahtarin dolmasi onu etkilemez.
    expect(out.model).toBe('gemini-3.8-flash');
    expect(calls.map((c) => c.headers.get('x-goog-api-key'))).toEqual([KEY, KEY, KEY2]);
    // Sonraki istek sira ilk anahtara gelse de dinlenen anahtar atlanir.
    calls = [];
    t += 5_000;
    await free.analyze({ ...input, model: 'gemini-3.8-flash' });
    expect(calls.map((c) => c.headers.get('x-goog-api-key'))).toEqual([KEY2]);
    // Dinlenme bitince ilk anahtar yeniden denenir.
    calls = [];
    t += 2 * 60_000;
    await free.analyze({ ...input, model: 'gemini-3.8-flash' });
    await free.analyze({ ...input, model: 'gemini-3.8-flash' });
    expect(calls.some((c) => c.headers.get('x-goog-api-key') === KEY)).toBe(true);
  });

  it('istekler anahtarlar arasinda sirayla dagitilir; ayni anahtar iki kez verilirse tek sayilir', async () => {
    resetGeminiCooldown();
    mockFetch(() => ok(JSON.stringify(ANALYSIS)));
    const free = geminiFreeAi({ apiKeys: [KEY, KEY2, ` ${KEY} `], apiKey: KEY2, models: ['gemini-3.8-flash'], freeTier: true });
    for (let i = 0; i < 4; i++) await free.analyze({ ...input, model: 'gemini-3.8-flash' });
    expect(calls.map((c) => c.headers.get('x-goog-api-key'))).toEqual([KEY, KEY2, KEY, KEY2]);
  });

  it('anahtar yoksa sunucu baslamaz', () => {
    expect(() => geminiFreeAi({ apiKeys: [' ', ''], freeTier: true })).toThrow();
  });
});
