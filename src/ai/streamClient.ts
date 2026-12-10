/**
 * Uygulama tarafinda yapay zeka cevabini AKIS (streaming) halinde okuma.
 *
 * React Native'in global fetch'inde ReadableStream olmadigi icin (ona dokunan
 * kod acilista coker) akis burada XMLHttpRequest ile okunur: XHR'nin artarak
 * dolan responseText'i her ilerlemede ayristirilir. Ayni kod hem web hem
 * telefonda calisir.
 *
 * Iki yol vardir:
 *  - Ucretsiz plan: Hatt sunucusunun "/v1/answer/stream" ucu (bkz. remote.ts).
 *  - Kendi Gemini anahtari: dogrudan Google ":streamGenerateContent?alt=sse".
 *
 * Her iki yol da hata halinde cagiran tarafta mevcut (akissiz) cevaba guvenle
 * geri doner; bu dosya yalnizca akisi okur.
 */
import { AiError } from './aiError';
import { GEMINI_BASE, type GeminiClient, GeminiHttpError, geminiStreamPath, toGeminiError } from './gemini';
import { ANSWER_SYSTEM, answerUserText } from './prompts';
import type { AnswerInput, AnswerResult } from './schema';
import { createSseDecoder, type GeminiChunk, geminiBlockReason, geminiChunkSources, geminiChunkText } from './sse';
import { tx } from '../i18n';

export interface SseResult {
  status: number;
  contentType: string;
  /** Akis OLMAYAN (JSON hata) yanitta govdeyi okumak icin tum metin. */
  text: string;
}

/** Akis okunamadiginda firlatilan dusuk seviye hata (cagiran AiError'e cevirir). */
export class SseTransportError extends Error {
  constructor(public kind: 'network' | 'timeout') {
    super(kind);
  }
}

/**
 * XMLHttpRequest ile bir istek acar ve yaniti SSE olarak okur.
 *
 * - Yanit 2xx ve "text/event-stream" ise: her tam olayin "data" govdesi onData'ya
 *   verilir; ilk veri parcasinda onOpen bir kez cagrilir.
 * - Degilse (JSON hata ya da baska icerik): akis yapilmaz; istek bitince tum govde
 *   `text` olarak doner, cagiran durum koduna gore karar verir.
 *
 * XHR'nin artarak responseText vermedigi ortamlarda olaylar sonda topluca gelir;
 * bu bir hata degildir (akis gorunmez, ama cevap yine tam gelir).
 */
export function openSse(opts: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | null;
  timeoutMs?: number;
  onOpen?: () => void;
  onData?: (data: string) => void;
}): Promise<SseResult> {
  return new Promise<SseResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const decoder = createSseDecoder();
    let consumed = 0;
    let streaming: boolean | null = null; // null: basliklari henuz gormedik
    let opened = false;
    let settled = false;

    const eventStream = () => (xhr.getResponseHeader('Content-Type') || '').toLowerCase().includes('text/event-stream');

    const emit = (data: string) => {
      if (!opened) {
        opened = true;
        opts.onOpen?.();
      }
      opts.onData?.(data);
    };

    const pump = () => {
      if (streaming === null && xhr.readyState >= 2) {
        streaming = xhr.status >= 200 && xhr.status < 300 && eventStream();
      }
      if (!streaming) return;
      const text = xhr.responseText ?? '';
      if (text.length <= consumed) return;
      const chunk = text.slice(consumed);
      consumed = text.length;
      for (const data of decoder.push(chunk)) emit(data);
    };

    xhr.onreadystatechange = () => {
      if (xhr.readyState >= 3) pump();
    };
    xhr.onprogress = () => pump();
    xhr.onload = () => {
      if (settled) return;
      settled = true;
      pump();
      if (streaming) for (const data of decoder.flush()) emit(data);
      resolve({ status: xhr.status, contentType: xhr.getResponseHeader('Content-Type') || '', text: xhr.responseText ?? '' });
    };
    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      reject(new SseTransportError('network'));
    };
    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      reject(new SseTransportError('timeout'));
    };

    try {
      xhr.open(opts.method ?? 'GET', opts.url);
      xhr.responseType = 'text';
      if (opts.timeoutMs) xhr.timeout = opts.timeoutMs;
      for (const [k, v] of Object.entries(opts.headers ?? {})) xhr.setRequestHeader(k, v);
      xhr.send(opts.body ?? null);
    } catch {
      if (!settled) {
        settled = true;
        reject(new SseTransportError('network'));
      }
    }
  });
}

// --------------------------------------------------------------- kendi Gemini anahtari

/** Tek bir model denemesinin en uzun suresi (akis). Saglikli cevaplar bunun altinda biter. */
const STREAM_TIMEOUT = 30_000;

/**
 * Kendi Gemini anahtariyla akis cevabi. Her metin parcasi onDelta'ya o ana
 * kadarki TUM cevapla verilir (arayuz dogrudan gosterir). İlk parca gelmeden
 * olusan hatalar gercek koduyla (quota/rate/auth...) firlatilir; cagiran bu
 * durumda akissiz cevaba geri doner. İlk parcadan SONRA olusan hata 'other'
 * olarak firlatilir ki ne arama-yeniden-deneme ne de model gecisi cevabi
 * bastan yeniden yazsin.
 */
async function geminiStreamOnce(
  client: GeminiClient,
  input: AnswerInput,
  search: boolean,
  onDelta: (full: string) => void,
): Promise<AnswerResult> {
  const state = { delivered: false };
  try {
    const text = answerUserText(input);
    const body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text }] }],
      systemInstruction: { parts: [{ text: ANSWER_SYSTEM }] },
      tools: search ? [{ googleSearch: {} }] : undefined,
      generationConfig: { temperature: 0.3 },
    });
    let acc = '';
    let blocked: string | null = null;
    const sources = new Map<string, string>();
    const res = await openSse({
      url: GEMINI_BASE + geminiStreamPath(input.model),
      method: 'POST',
      headers: { 'x-goog-api-key': client.apiKey, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body,
      timeoutMs: STREAM_TIMEOUT,
      onData: (data) => {
        let chunk: GeminiChunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          return;
        }
        const delta = geminiChunkText(chunk);
        if (delta) {
          acc += delta;
          state.delivered = true;
          onDelta(acc);
        }
        for (const s of geminiChunkSources(chunk)) if (!sources.has(s.url)) sources.set(s.url, s.title);
        const reason = geminiBlockReason(chunk);
        if (reason && /SAFETY|BLOCK|PROHIBITED/i.test(reason)) blocked = reason;
      },
    });
    // Akis degilse (JSON hata) ya da 2xx disi: Gemini hata bicimini coz.
    if (res.status < 200 || res.status >= 300 || !res.contentType.toLowerCase().includes('text/event-stream')) {
      let message = `HTTP ${res.status}`;
      try {
        const j = JSON.parse(res.text) as { error?: { status?: string; message?: string } };
        if (j?.error) message = `${j.error.status ?? ''} ${j.error.message ?? ''}`.trim() || message;
        else if (!res.text) message = tx('Google\'a ulaşılamadı. İnternet bağlantınızı kontrol edin.');
      } catch {
        /* JSON degil */
      }
      throw new GeminiHttpError(res.status, message);
    }
    if (blocked) throw new AiError(tx('Bu soru güvenlik filtresine takıldı.'), 'refusal');
    if (!acc) throw new AiError(tx('Boş yanıt döndü.'), 'bad_output');
    return { answer: acc, sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })) };
  } catch (err) {
    // İlk parcadan sonraki hata: yeniden denenemez (cevap zaten yazilmaya baslandi).
    if (state.delivered) throw new AiError(err instanceof Error ? err.message : String(err), 'other');
    if (err instanceof SseTransportError) {
      throw err.kind === 'timeout'
        ? new AiError(tx('Yapay zeka zamanında cevap vermedi (Google şu an çok yoğun). Biraz sonra tekrar denenecek.'), 'rate')
        : new AiError(tx('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.'), 'network');
    }
    throw toGeminiError(err);
  }
}

/**
 * Kendi Gemini anahtariyla akis cevabi (arama istenmisse Google aramasiyla).
 * searched: arama istenip istenmedigini yansitir (etiketteki "internette
 * aranmadı" notu icin). Arama kotasi gibi ilk-parca-oncesi hatalar yukari
 * firlar; cagiran akissiz cevaba doner (o yol aramasiz denemeyi kendi yapar).
 */
export async function answerStreamWithGemini(
  client: GeminiClient,
  input: AnswerInput,
  onDelta: (full: string) => void,
): Promise<AnswerResult & { searched: boolean }> {
  const r = await geminiStreamOnce(client, input, input.webSearch, onDelta);
  return { ...r, searched: input.webSearch };
}
