/**
 * AKIS (streaming) cevabi: sunucu ucu, istemci tuketicisi ve sunucu-tarafi
 * Gemini akisi.
 *
 *  - Sunucu "/v1/answer/stream": SSE cercevelerini, ilk-bayttan-once-JSON
 *    kuralini (geri donus), akis-ortasi hatayi ve Pro icin "no_stream"u dener.
 *  - Istemci answerStreamRemote: parcalari birlestirir, kaynak/etiket okur,
 *    404/no_stream'de StreamUnsupported firlatir, diger hatalari eslestirir.
 *  - Sunucu free.answerStream (+ geminiStream): Google akisini okur, arama
 *    kotasi yoksa aramasiz yeniden dener.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiError } from '@/ai/aiError';
import { resetGeminiCooldown } from '@/ai/gemini';
import { answerStreamRemote, StreamUnsupported } from '@/ai/remote';
import type { AnswerInput } from '@/ai/schema';

import { createHandler, type Deps, type ServerConfig } from '../server/app';
import { createStaticTokenVerifier } from '../server/auth';
import { geminiFreeAi, type FreeAi } from '../server/freeAi';

const TOKEN = 'test-token-aaaaaaaaaaaaaaaaaaaa';
const KEY = 'AIza' + 'x'.repeat(35);

const answerInput = (over: Partial<AnswerInput> = {}): AnswerInput => ({
  model: 'gemini-3.8-flash',
  question: 'KDV ne demek?',
  kind: 'question',
  noteText: '',
  noteTitle: 'Not',
  now: '29 Kasım 2026',
  webSearch: false,
  profile: { name: '', role: '', about: '' },
  mcpServers: [],
  ...over,
});

function baseCfg(over: Partial<ServerConfig> = {}): ServerConfig {
  return {
    model: 'claude-opus-5-5',
    corsOrigins: [],
    maxBodyBytes: 200_000,
    perMinute: 1000,
    analyzePerDay: 1000,
    answerPerDay: 1000,
    freeAnalyzePerDay: 1000,
    freeAnswerPerDay: 1000,
    ipPerMinute: 1000,
    allowSandbox: false,
    entitlementId: 'pro',
    requireEntitlement: false, // kisisel mod: plan 'pro'; deps.ai yoksa ucretsiz modelle calisir
    trustProxy: false,
    ...over,
  };
}

/** answerStream disinda sahte bir FreeAi (digerleri bu testlerde cagrilmaz). */
function makeFreeAi(answerStream: FreeAi['answerStream']): FreeAi {
  return {
    freeTier: true,
    models: async () => [{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' }],
    resolveModel: async (w) => w || 'gemini-3.8-flash',
    label: (m) => `${m} · ücretsiz`,
    analyze: async () => ({ title: 't', text: 'x', summary: 's', items: [], uncertain: [], newTerms: [], topics: [] }),
    answer: async () => ({ answer: 'x', sources: [] }),
    answerStream,
  };
}

let server: Server;
let base = '';

async function start(deps: Partial<Deps>, cfg: Partial<ServerConfig> = {}) {
  const handler = createHandler({
    config: baseCfg(cfg),
    verify: createStaticTokenVerifier([TOKEN]),
    ...deps,
  } as Deps);
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
});

function post(path: string, body: unknown) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
  });
}

describe('Sunucu /v1/answer/stream', () => {
  it('SSE parcalarini ve sonda kaynak + etiketi gonderir', async () => {
    await start({
      freeAi: makeFreeAi(async (_input, onStart, onDelta) => {
        onStart();
        onDelta('KDV ');
        onDelta('katma değer vergisidir.');
        return { answer: 'KDV katma değer vergisidir.', sources: [{ title: 'GİB', url: 'https://gib.gov.tr' }], model: 'gemini-3.8-flash' };
      }),
    });
    const r = await post('/v1/answer/stream', answerInput());
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const text = await r.text();
    expect(text).toContain('data: {"delta":"KDV "}');
    expect(text).toContain('data: {"delta":"katma değer vergisidir."}');
    expect(text).toContain('"done":true');
    expect(text).toContain('https://gib.gov.tr');
    expect(text).toContain('gemini-3.8-flash · ücretsiz');
  });

  it('ilk parcadan ONCE hata: SSE degil JSON doner (istemci akissiz uca doner)', async () => {
    await start({
      freeAi: makeFreeAi(async () => {
        throw new AiError('yogun', 'rate');
      }),
    });
    const r = await post('/v1/answer/stream', answerInput());
    expect(r.status).toBe(503);
    expect(r.headers.get('content-type')).toContain('application/json');
    const j = (await r.json()) as { code?: string };
    expect(j.code).toBe('upstream_rate');
  });

  it('ilk parcadan SONRA hata: baslik yazili kalir, SSE hata olayi gonderilir', async () => {
    await start({
      freeAi: makeFreeAi(async (_input, onStart, onDelta) => {
        onStart();
        onDelta('yarim');
        throw new AiError('kesildi', 'other');
      }),
    });
    const r = await post('/v1/answer/stream', answerInput());
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const text = await r.text();
    expect(text).toContain('data: {"delta":"yarim"}');
    expect(text).toContain('"error"');
    expect(text).toContain('"code":"upstream"');
    expect(text).not.toContain('"done":true');
  });

  it('Pro + Claude: akis yok, 409 no_stream doner ve akis uretici hic cagrilmaz', async () => {
    let called = false;
    await start({
      ai: { analyze: async () => ({ title: 't', text: 'x', summary: 's', items: [], uncertain: [], newTerms: [], topics: [] }), answer: async () => ({ answer: 'c', sources: [] }) },
      freeAi: makeFreeAi(async () => {
        called = true;
        return { answer: '', sources: [] };
      }),
    });
    const r = await post('/v1/answer/stream', answerInput());
    expect(r.status).toBe(409);
    const j = (await r.json()) as { code?: string };
    expect(j.code).toBe('no_stream');
    expect(called).toBe(false);
  });
});

// --------------------------------------------------------------- istemci (sahte XHR)

interface Scripted {
  status: number;
  contentType: string;
  chunks: string[];
}
let xhrScript: (url: string, body: string) => Scripted;

class FakeXHR {
  method = '';
  url = '';
  body: string | null = null;
  responseType = '';
  timeout = 0;
  status = 0;
  readyState = 0;
  responseText = '';
  private resp: Record<string, string> = {};
  onreadystatechange: null | (() => void) = null;
  onprogress: null | (() => void) = null;
  onload: null | (() => void) = null;
  onerror: null | (() => void) = null;
  ontimeout: null | (() => void) = null;
  open(m: string, u: string) {
    this.method = m;
    this.url = u;
  }
  setRequestHeader() {}
  getResponseHeader(k: string): string | null {
    return this.resp[k.toLowerCase()] ?? null;
  }
  send(b?: string | null) {
    this.body = b ?? null;
    queueMicrotask(() => {
      const s = xhrScript(this.url, this.body ?? '');
      this.status = s.status;
      this.resp['content-type'] = s.contentType;
      this.readyState = 2;
      this.onreadystatechange?.();
      for (const ch of s.chunks) {
        this.responseText += ch;
        this.readyState = 3;
        this.onreadystatechange?.();
        this.onprogress?.();
      }
      this.readyState = 4;
      this.onload?.();
    });
  }
}

describe('Istemci answerStreamRemote', () => {
  beforeEach(() => {
    vi.stubGlobal('XMLHttpRequest', FakeXHR as unknown as typeof XMLHttpRequest);
  });
  afterEach(() => vi.unstubAllGlobals());

  const sse = (chunks: string[]): Scripted => ({ status: 200, contentType: 'text/event-stream; charset=utf-8', chunks });

  it('parcalari birlestirir, kaynak ve etiketi dondurur', async () => {
    xhrScript = () =>
      sse([
        'data: {"delta":"KDV "}\n\n',
        'data: {"delta":"vergidir."}\n\n',
        'data: {"done":true,"sources":[{"title":"GİB","url":"https://gib.gov.tr"}],"answeredBy":"Gemini 3.8 Flash · ücretsiz"}\n\n',
      ]);
    const seen: string[] = [];
    const r = await answerStreamRemote(base || 'https://x', 'tok', answerInput(), (full) => seen.push(full));
    expect(seen).toEqual(['KDV ', 'KDV vergidir.']);
    expect(r.answer).toBe('KDV vergidir.');
    expect(r.sources).toEqual([{ title: 'GİB', url: 'https://gib.gov.tr' }]);
    expect(r.answeredBy).toBe('Gemini 3.8 Flash · ücretsiz');
  });

  it('sunucuda uc yok (404) ya da no_stream (409): StreamUnsupported firlatir', async () => {
    xhrScript = () => ({ status: 404, contentType: 'application/json', chunks: ['{"error":"Bulunamadı.","code":"not_found"}'] });
    await expect(answerStreamRemote('https://x', 'tok', answerInput(), () => {})).rejects.toBeInstanceOf(StreamUnsupported);
    xhrScript = () => ({ status: 409, contentType: 'application/json', chunks: ['{"code":"no_stream"}'] });
    await expect(answerStreamRemote('https://x', 'tok', answerInput(), () => {})).rejects.toBeInstanceOf(StreamUnsupported);
  });

  it('normal hatalar eslestirilir (geri donus degil)', async () => {
    xhrScript = () => ({ status: 402, contentType: 'application/json', chunks: ['{"error":"Hak doldu","code":"guest_limit"}'] });
    await expect(answerStreamRemote('https://x', 'tok', answerInput(), () => {})).rejects.toMatchObject({ code: 'guest' });
  });

  it('akis ortasinda hata olayi: kod eslenerek firlatilir, yarim cevap verilmez', async () => {
    xhrScript = () => sse(['data: {"delta":"yarim"}\n\n', 'data: {"error":"Gunluk sinir","code":"daily_limit"}\n\n']);
    await expect(answerStreamRemote('https://x', 'tok', answerInput(), () => {})).rejects.toMatchObject({ code: 'daily_limit' });
  });

  it('done gelmeden akis biterse yarim cevap gosterilmez (yeniden denenir)', async () => {
    xhrScript = () => sse(['data: {"delta":"yarim"}\n\n']);
    await expect(answerStreamRemote('https://x', 'tok', answerInput(), () => {})).rejects.toMatchObject({ code: 'busy' });
  });
});

// --------------------------------------------------------------- sunucu Gemini akisi

describe('Sunucu free.answerStream (geminiStream)', () => {
  beforeEach(() => resetGeminiCooldown());
  afterEach(() => vi.unstubAllGlobals());

  const geminiSse = (texts: string[], extra: Record<string, unknown> = {}) => {
    const frames = texts.map((t, i) => {
      const cand: Record<string, unknown> = { content: { parts: [{ text: t }] } };
      if (i === texts.length - 1) Object.assign(cand, extra);
      return `data: ${JSON.stringify({ candidates: [cand] })}\n\n`;
    });
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        const enc = new TextEncoder();
        for (const f of frames) c.enqueue(enc.encode(f));
        c.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };

  it('Google akisini okur, parcalari ve kaynaklari dondurur; onStart bir kez', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      expect(String(input)).toContain(':streamGenerateContent?alt=sse');
      return geminiSse(['KDV ', 'vergidir.'], { groundingMetadata: { groundingChunks: [{ web: { uri: 'https://gib.gov.tr', title: 'GİB' } }] } });
    });
    const free = geminiFreeAi({ apiKey: KEY, models: ['gemini-3.8-flash'], freeTier: true });
    let starts = 0;
    const pieces: string[] = [];
    const out = await free.answerStream(answerInput({ model: 'gemini-3.8-flash' }), () => starts++, (p) => pieces.push(p));
    expect(starts).toBe(1);
    expect(pieces).toEqual(['KDV ', 'vergidir.']);
    expect(out.answer).toBe('KDV vergidir.');
    expect(out.sources).toEqual([{ url: 'https://gib.gov.tr', title: 'GİB' }]);
    expect(out.model).toBe('gemini-3.8-flash');
  });

  it('arama kotasi yoksa (ve parca gitmediyse) aramasiz yeniden dener', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      bodies.push(body);
      if (body.includes('"tools"')) {
        return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota.' } }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        });
      }
      return geminiSse(['KDV vergidir.']);
    });
    const free = geminiFreeAi({ apiKey: KEY, models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], freeTier: true });
    let starts = 0;
    const out = await free.answerStream(answerInput({ model: 'gemini-3.8-flash', webSearch: true }), () => starts++, () => {});
    expect(out.answer).toBe('KDV vergidir.');
    expect(starts).toBe(1);
    // Aramali denemeler 429 oldu, sonra aramasiz bir istek basarili oldu.
    expect(bodies.some((b) => b.includes('"tools"'))).toBe(true);
    expect(bodies.some((b) => !b.includes('"tools"'))).toBe(true);
  });
});
