/**
 * ChatGPT saglayicisi (paketsiz, dogrudan Responses API): istek bicimi, cevabin
 * okunmasi, yeniden deneme ve hata mesajlari.
 */
import { describe, expect, it } from 'vitest';

import { analyzeWithOpenAi, answerWithOpenAi, type OpenAiClient, pingOpenAi } from '@/ai/openai';
import { ANALYSIS_JSON_SCHEMA, type AnalyzeInput } from '@/ai/schema';

const ANALYSIS = {
  title: 'Toplanti',
  text: '- Fiyat listesi',
  summary: 'Kisa ozet.',
  items: [{ kind: 'task', text: 'Fiyat listesini gonder', original: 'fiyat listesi', due: null, assignee: 'Ali' }],
  uncertain: [],
  newTerms: ['ACME'],
  topics: ['satis'],
};

const analyzeInput: AnalyzeInput = {
  model: 'gpt-5.5',
  pageImages: ['AAAA'],
  personal: { profile: { name: '', role: '', about: '' }, glossary: [], corrections: '', calibrationSheet: null },
  now: '2026-12-04 10:00',
  meeting: null,
  previousText: null,
};

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function fakeClient(responses: Response[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const waits: number[] = [];
  const client: OpenAiClient = {
    apiKey: 'sk-test',
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const r = responses.shift();
      if (!r) throw new Error('beklenmeyen istek');
      return r;
    }) as unknown as typeof fetch,
    sleep: async (ms) => {
      waits.push(ms);
    },
  };
  return { client, calls, waits };
}

const message = (text: string, annotations: unknown[] = []) => ({
  output: [
    { type: 'reasoning', content: [] },
    { type: 'message', content: [{ type: 'output_text', text, annotations }] },
  ],
});

describe('ChatGPT ile okuma', () => {
  it('Responses API\'ye kati JSON semasiyla gider ve cevabi dogrular', async () => {
    const { client, calls } = fakeClient([reply(200, message(JSON.stringify(ANALYSIS)))]);
    const out = await analyzeWithOpenAi(client, analyzeInput);
    expect(out).toEqual(ANALYSIS);
    expect(calls[0].url).toBe('https://api.openai.com/v1/responses');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.text.format).toEqual({ type: 'json_schema', name: 'note_analysis', strict: true, schema: ANALYSIS_JSON_SCHEMA });
    expect(body.input[0].content[0]).toEqual({ type: 'input_image', image_url: 'data:image/png;base64,AAAA', detail: 'high' });
  });

  it('semaya uymayan cevap anlasilir hatayla reddedilir', async () => {
    const { client } = fakeClient([reply(200, message('{"title": 3}'))]);
    await expect(analyzeWithOpenAi(client, analyzeInput)).rejects.toMatchObject({ code: 'bad_output' });
  });

  it('yogunlukta bekleyip yeniden dener (retry-after)', async () => {
    const { client, calls, waits } = fakeClient([
      reply(429, { error: { message: 'Rate limit', type: 'requests', code: 'rate_limit_exceeded' } }, { 'retry-after': '2' }),
      reply(503, { error: { message: 'busy' } }),
      reply(200, message(JSON.stringify(ANALYSIS))),
    ]);
    await analyzeWithOpenAi(client, analyzeInput);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([2000, 1000]);
  });

  it('kredi bitince yeniden denemez, ne yapilacagini soyler', async () => {
    const { client, calls } = fakeClient([reply(429, { error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: 'insufficient_quota' } })]);
    await expect(analyzeWithOpenAi(client, analyzeInput)).rejects.toMatchObject({ code: 'quota' });
    expect(calls).toHaveLength(1);
  });

  it('gecersiz anahtar', async () => {
    const { client } = fakeClient([reply(401, { error: { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' } })]);
    await expect(pingOpenAi(client, 'gpt-5.5')).rejects.toMatchObject({ code: 'auth' });
  });

  it('internet yoksa en fazla 2 kez yeniden dener, sonra baglanti hatasi verir', async () => {
    let n = 0;
    const client: OpenAiClient = {
      apiKey: 'k',
      fetch: (async () => {
        n++;
        throw new TypeError('Network request failed');
      }) as unknown as typeof fetch,
      sleep: async () => {},
    };
    await expect(pingOpenAi(client, 'gpt-5.5')).rejects.toMatchObject({ code: 'network' });
    expect(n).toBe(3);
  });
});

describe('ChatGPT ile cevaplama', () => {
  it('web aramasi ve kaynaklar', async () => {
    const { client, calls } = fakeClient([
      reply(200, message('Cevap burada.', [{ type: 'url_citation', url: 'https://ornek.com', title: 'Ornek' }])),
    ]);
    const out = await answerWithOpenAi(client, {
      model: 'gpt-5.5',
      question: 'Dolar kac?',
      kind: 'question',
      noteText: '',
      noteTitle: '',
      now: '',
      webSearch: true,
      profile: { name: '', role: '', about: '' },
      mcpServers: [],
    });
    expect(out).toEqual({ answer: 'Cevap burada.', sources: [{ url: 'https://ornek.com', title: 'Ornek' }] });
    expect(JSON.parse(String(calls[0].init.body)).tools).toEqual([{ type: 'web_search' }]);
  });
});
