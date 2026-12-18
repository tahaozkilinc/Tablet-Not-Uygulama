/**
 * ChatGPT (OpenAI) saglayicisi: kullanici ayarlardan "ChatGPT" secerse
 * kullanilir. Claude saglayicisiyla ayni girdi/cikti tiplerini paylasir.
 *
 * Uygulamayi kucuk tutmak icin OpenAI'nin JavaScript paketi (yaklasik 1,5 MB)
 * kullanilmaz; Responses API dogrudan fetch ile cagrilir. Paketin yaptigi gibi:
 * - Yogunluk (429), zaman asimi ve sunucu hatalarinda en fazla 2 kez yeniden denenir
 *   (sunucunun "retry-after" suresine uyulur). Kredi bitince (insufficient_quota)
 *   yeniden denenmez.
 * - Her istek en fazla 2 dakika bekler.
 */
import { explainProviderError } from './keys';

import { AiError } from './aiError';
import { ANALYZE_SYSTEM, ANSWER_SYSTEM, analyzeUserText, answerUserText, legendText } from './prompts';
import { ANALYSIS_JSON_SCHEMA, type AnalysisResult, type AnalyzeInput, type AnswerInput, type AnswerResult, parseAnalysis } from './schema';
import { tx } from '../i18n';

const BASE = 'https://api.openai.com/v1';
const TIMEOUT_MS = 120_000;
const MAX_RETRIES = 2;

export interface OpenAiClient {
  apiKey: string;
  /** Testler icin: fetch ve bekleme yerine konabilir. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export function makeOpenAiClient(apiKey: string): OpenAiClient {
  return { apiKey };
}

/** OpenAI'nin dondurdugu hata (HTTP durumu ve hata govdesi). */
export class OpenAiHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | null = null,
    readonly type: string | null = null,
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
}

/** Internete ulasilamadi ya da istek zaman asimina ugradi. */
export class OpenAiConnectionError extends Error {}

export function toOpenAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof OpenAiConnectionError) {
    return new AiError(tx('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.'), 'network');
  }
  if (err instanceof OpenAiHttpError) {
    // OpenAI kredisi bitince 429 + "insufficient_quota" doner; bu bir yogunluk degil, kredi sorunudur.
    const ex = explainProviderError('openai', { status: err.status, message: err.message, code: err.code, type: err.type });
    const code = ex.kind === 'quota' ? 'quota' : ex.kind === 'auth' ? 'auth' : ex.kind === 'busy' ? 'rate' : 'other';
    return new AiError(ex.message, code);
  }
  return new AiError(err instanceof Error ? err.message : String(err), 'other');
}

function retryable(e: unknown): boolean {
  if (e instanceof OpenAiConnectionError) return true;
  if (!(e instanceof OpenAiHttpError)) return false;
  if (e.code === 'insufficient_quota') return false;
  return e.status === 408 || e.status === 409 || e.status === 429 || e.status >= 500;
}

function retryAfterMs(h: Headers): number | null {
  const ms = Number(h.get('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return ms;
  const s = Number(h.get('retry-after'));
  return Number.isFinite(s) && s > 0 ? s * 1000 : null;
}

async function once(client: OpenAiClient, path: string, body: unknown): Promise<unknown> {
  const doFetch = client.fetch ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await doFetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${client.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new OpenAiConnectionError(e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text().catch(() => '');
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = (json as { error?: { message?: string; code?: string | null; type?: string | null } } | null)?.error;
    throw new OpenAiHttpError(res.status, err?.message || `HTTP ${res.status}`, err?.code ?? null, err?.type ?? null, retryAfterMs(res.headers));
  }
  return json;
}

/** Istegi gonderir; gecici hatalarda kisa bir aradan sonra yeniden dener. */
export async function openAiPost(client: OpenAiClient, path: string, body: unknown): Promise<unknown> {
  const sleep = client.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(client, path, body);
    } catch (e) {
      if (attempt >= MAX_RETRIES || !retryable(e)) throw e;
      const suggested = e instanceof OpenAiHttpError ? e.retryAfterMs : null;
      const backoff = Math.min(8000, 500 * 2 ** attempt);
      await sleep(suggested && suggested <= 60_000 ? suggested : backoff);
    }
  }
}

interface ResponsesOutput {
  output?: {
    type: string;
    content?: { type: string; text?: string; annotations?: { type: string; url?: string; title?: string }[] }[];
  }[];
}

/** Modelin yazdigi metin (Responses API'deki output_text alanlarinin birlesimi). */
export function outputText(r: ResponsesOutput | null): string {
  const parts: string[] = [];
  for (const item of r?.output ?? []) {
    if (item.type !== 'message') continue;
    for (const c of item.content ?? []) if (c.type === 'output_text' && typeof c.text === 'string') parts.push(c.text);
  }
  return parts.join('');
}

export async function analyzeWithOpenAi(client: OpenAiClient, input: AnalyzeInput): Promise<AnalysisResult> {
  const content: unknown[] = [];
  const sheet = input.personal.calibrationSheet;
  if (sheet) {
    content.push({ type: 'input_image', image_url: `data:image/png;base64,${sheet.png}`, detail: 'high' });
    content.push({ type: 'input_text', text: legendText(sheet.legend) });
  }
  for (const img of input.pageImages) {
    content.push({ type: 'input_image', image_url: `data:image/png;base64,${img}`, detail: 'high' });
  }
  content.push({ type: 'input_text', text: analyzeUserText(input) });
  try {
    const response = (await openAiPost(client, '/responses', {
      model: input.model,
      instructions: ANALYZE_SYSTEM,
      input: [{ role: 'user', content }],
      text: { format: { type: 'json_schema', name: 'note_analysis', strict: true, schema: ANALYSIS_JSON_SCHEMA } },
    })) as ResponsesOutput;
    let json: unknown = null;
    try {
      json = JSON.parse(outputText(response));
    } catch {
      json = null;
    }
    const parsed = parseAnalysis(json);
    if (!parsed) throw new AiError(tx('Yapay zekadan geçerli bir yanıt alınamadı.'), 'bad_output');
    return parsed;
  } catch (err) {
    throw toOpenAiError(err);
  }
}

export async function answerWithOpenAi(client: OpenAiClient, input: AnswerInput): Promise<AnswerResult> {
  const tools: unknown[] = [];
  if (input.webSearch) tools.push({ type: 'web_search' });
  for (const s of input.mcpServers) {
    tools.push({
      type: 'mcp',
      server_label: s.name,
      server_url: s.url,
      require_approval: 'never',
      ...(s.token ? { authorization: s.token } : {}),
    });
  }
  try {
    const response = (await openAiPost(client, '/responses', {
      model: input.model,
      instructions: ANSWER_SYSTEM,
      input: answerUserText(input),
      ...(tools.length ? { tools } : {}),
    })) as ResponsesOutput;
    const sources = new Map<string, string>();
    for (const item of response?.output ?? []) {
      if (item.type !== 'message') continue;
      for (const part of item.content ?? []) {
        if (part.type !== 'output_text') continue;
        for (const a of part.annotations ?? []) {
          if (a.type === 'url_citation' && a.url) sources.set(a.url, a.title || a.url);
        }
      }
    }
    const answer = outputText(response).trim();
    if (!answer) throw new AiError(tx('Boş yanıt döndü.'), 'bad_output');
    return { answer, sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })) };
  } catch (err) {
    throw toOpenAiError(err);
  }
}

/** Anahtar denemesi: kisa bir istek gonderir; hata varsa anlasilir mesajla firlatir. */
export async function pingOpenAi(client: OpenAiClient, model: string): Promise<void> {
  try {
    await openAiPost(client, '/responses', { model, input: tx('Yalnızca "tamam" yaz.'), max_output_tokens: 64 });
  } catch (err) {
    throw toOpenAiError(err);
  }
}
