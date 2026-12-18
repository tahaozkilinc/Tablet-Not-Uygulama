/**
 * Sunucuda (Node ve Deno/Edge) Gemini AKIS cevabi.
 *
 * Burada global fetch ReadableStream'e sahiptir (React Native kisiti yoktur),
 * bu yuzden Google'in ":streamGenerateContent?alt=sse" ucundan govde dogrudan
 * akarak okunur ve her parca ortak SSE cozucusuyle (src/ai/sse.ts) ayristirilir.
 *
 * Geri cagirmalar:
 *  - onStart: ILK metin parcasi gelince BIR KEZ cagrilir. Sunucu SSE basligini
 *    tam o an yazar; boylece ilk bayttan ONCEKI hatalar (yogunluk, bolge, kota)
 *    JSON olarak doner ve istemci akissiz "/v1/answer" ucuna guvenle gecer.
 *  - onDelta: her metin PARCASIYLA (artis) cagrilir; sunucu bunu "data:{delta}"
 *    olarak gonderir, istemci birlestirir.
 *
 * Ilk parcadan SONRA olusan hata 'other' (yeniden-denenemez) olarak firlatilir
 * ki ne arama-yeniden-deneme ne de model gecisi cevabi bastan yeniden yazsin.
 */
import { AiError } from '../src/ai/aiError';
import { GEMINI_BASE, type GeminiClient, GeminiHttpError, geminiStreamPath, toGeminiError } from '../src/ai/gemini';
import { ANSWER_SYSTEM, NO_SEARCH_NOTE, answerUserText } from '../src/ai/prompts';
import type { AnswerInput, AnswerResult } from '../src/ai/schema';
import { createSseDecoder, type GeminiChunk, geminiBlockReason, geminiChunkSources, geminiChunkText } from '../src/ai/sse';

const STREAM_TIMEOUT = 30_000;

export async function streamGeminiAnswer(
  client: GeminiClient,
  input: AnswerInput,
  search: boolean,
  onStart: () => void,
  onDelta: (piece: string) => void,
): Promise<AnswerResult> {
  const state = { delivered: false };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), STREAM_TIMEOUT);
  const sources = new Map<string, string>();
  let acc = '';
  let blocked: string | null = null;

  const consume = (data: string) => {
    let chunk: GeminiChunk;
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    const delta = geminiChunkText(chunk);
    if (delta) {
      acc += delta;
      if (!state.delivered) {
        state.delivered = true;
        onStart();
      }
      onDelta(delta);
    }
    for (const s of geminiChunkSources(chunk)) if (!sources.has(s.url)) sources.set(s.url, s.title);
    const reason = geminiBlockReason(chunk);
    if (reason && /SAFETY|BLOCK|PROHIBITED/i.test(reason)) blocked = reason;
  };

  try {
    const text = answerUserText(input) + (input.webSearch && !search ? `\n\n${NO_SEARCH_NOTE}` : '');
    const body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text }] }],
      systemInstruction: { parts: [{ text: ANSWER_SYSTEM }] },
      tools: search ? [{ googleSearch: {} }] : undefined,
      generationConfig: { temperature: 0.3 },
    });
    let res: Response;
    try {
      res = await fetch(GEMINI_BASE + geminiStreamPath(input.model), {
        method: 'POST',
        headers: { 'x-goog-api-key': client.apiKey, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body,
        signal: ctrl.signal,
      });
    } catch {
      throw new AiError('Yapay zeka hizmetine ulaşılamadı.', 'rate');
    }
    if (!res.ok || !res.body) {
      let message = `HTTP ${res.status}`;
      try {
        const j = (await res.json()) as { error?: { status?: string; message?: string } };
        if (j?.error) message = `${j.error.status ?? ''} ${j.error.message ?? ''}`.trim() || message;
      } catch {
        /* JSON degil */
      }
      throw new GeminiHttpError(res.status, message);
    }
    const decoder = createSseDecoder();
    const reader = res.body.getReader();
    const td = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const data of decoder.push(td.decode(value, { stream: true }))) consume(data);
    }
    for (const data of decoder.flush()) consume(data);

    if (!state.delivered) {
      if (blocked) throw new AiError('Bu soru güvenlik filtresine takıldı.', 'refusal');
      throw new AiError('Boş yanıt döndü.', 'bad_output');
    }
    return { answer: acc, sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })) };
  } catch (err) {
    // Ilk parcadan sonraki hata: yeniden denenemez (cevap zaten gonderilmeye baslandi).
    if (state.delivered) throw new AiError(err instanceof Error ? err.message : String(err), 'other');
    if (err instanceof AiError) throw err;
    throw toGeminiError(err);
  } finally {
    clearTimeout(timer);
  }
}
