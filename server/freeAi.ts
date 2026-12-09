/**
 * Ucretsiz plan icin yapay zeka: Google Gemini (sunucunun anahtariyla).
 *
 * - Kullanilabilecek modeller ya ortam degiskeninden (GEMINI_MODELS) ya da
 *   anahtarin eristigi modellerden gelir; liste bir saat onbellekte tutulur.
 * - Uygulamanin istedigi model yalnizca bu listede varsa kullanilir; yoksa en
 *   uygun ucretsiz model secilir. Istemci ucretli bir model isteyemez.
 * - Google'in kurallarina gore ucretsiz katman AEA, Isvicre ve Birlesik
 *   Krallik'taki kullanicilara sunulamaz (freeTier=true iken sunucu bu
 *   bolgeleri reddeder).
 * - Birden cok anahtar verilebilir (GEMINI_API_KEYS): istekler sirayla dagitilir,
 *   kotasi dolan ya da gecersiz anahtar bir sure dinlendirilir ve siradaki
 *   anahtar denenir. Google'in sinirlari PROJE basinadir; anahtarlar ayri ve
 *   faturali projelerden olmalidir (yedeklilik icin). Ucretsiz kotayi katlamak
 *   icin cok sayida ucretsiz proje acmak Google'in kosullarina aykiridir.
 */
import {
  analyzeWithGemini,
  answerWithGemini,
  geminiFallbackOrder,
  type GeminiModelInfo,
  listGeminiModels,
  makeGeminiClient,
  type GeminiClient,
  isModelUnavailable,
  pickGeminiModel,
  withGeminiFallback,
} from '../src/ai/gemini';
import { AiError } from '../src/ai/aiError';
import { streamGeminiAnswer } from './geminiStream';
import { modelLabel } from '../src/ai/models';
import type { AnalysisResult, AnalyzeInput, AnswerInput, AnswerResult } from '../src/ai/schema';

export interface FreeAi {
  /** Google'in ucretsiz katmani mi (veri kullanimi ve bolge kisiti) */
  freeTier: boolean;
  models(): Promise<GeminiModelInfo[]>;
  /** Istenen model izinliyse o, degilse en uygun ucretsiz model. */
  resolveModel(wanted?: string): Promise<string>;
  label(model: string): string;
  /** model: istek o model yogun oldugu icin baska bir modelle yapildiysa kullanilan model. */
  analyze(input: AnalyzeInput): Promise<AnalysisResult & { model?: string }>;
  answer(input: AnswerInput): Promise<AnswerResult & { model?: string }>;
  /**
   * Cevabi AKIS halinde uretir. onStart ilk metin parcasi gelince BIR KEZ
   * cagrilir (sunucu SSE basligini o an yazar); onDelta her metin PARCASIYLA
   * cagrilir. Ilk parcadan onceki hatalar normal sekilde firlar.
   */
  answerStream(input: AnswerInput, onStart: () => void, onDelta: (piece: string) => void): Promise<AnswerResult & { model?: string }>;
}

const HOUR = 3_600_000;
/** Butun modelleri yogun / kotasi dolu cikan anahtarin dinlenme suresi. */
const KEY_REST_MS = 60_000;

export function geminiFreeAi(opts: {
  apiKey?: string;
  /** Birden cok anahtar (ayri faturali projeler): sirayla ve yedekli kullanilir. */
  apiKeys?: string[];
  models?: string[];
  freeTier: boolean;
  now?: () => number;
}): FreeAi {
  const keys = [...new Set([...(opts.apiKeys ?? []), ...(opts.apiKey ? [opts.apiKey] : [])].map((k) => k.trim()).filter(Boolean))];
  if (!keys.length) throw new Error('Gemini anahtari yok');
  const clients = keys.map((k) => makeGeminiClient(k));
  const client = clients[0];
  const now = opts.now ?? (() => Date.now());
  let cache: { at: number; list: GeminiModelInfo[] } | null = null;
  const restUntil = new Map<number, number>();
  let next = 0;

  /**
   * Istegi bir anahtarla yapar: sirayla dagitir, dinlenen anahtarlari sona
   * birakir. Anahtarin butun modelleri yogunsa ya da anahtar gecersizse
   * siradaki anahtar denenir.
   */
  async function withKey<T>(run: (c: GeminiClient, scope: string) => Promise<T>): Promise<T> {
    const n = clients.length;
    const order = Array.from({ length: n }, (_, i) => (next + i) % n);
    next = (next + 1) % n;
    const resting = (i: number) => (restUntil.get(i) ?? 0) > now();
    const tryOrder = [...order.filter((i) => !resting(i)), ...order.filter(resting)];
    let last: unknown;
    for (const i of tryOrder) {
      try {
        const r = await run(clients[i], n > 1 ? `k${i}:` : '');
        restUntil.delete(i);
        return r;
      } catch (e) {
        last = e;
        const badKey = e instanceof AiError && e.code === 'auth';
        if (!isModelUnavailable(e) && !badKey) throw e;
        restUntil.set(i, now() + (badKey ? HOUR : KEY_REST_MS));
      }
    }
    throw last;
  }

  async function models(): Promise<GeminiModelInfo[]> {
    if (cache && now() - cache.at < HOUR) return cache.list;
    const list = opts.models?.length
      ? opts.models.map((id) => ({ id, label: modelLabel('gemini', id) }))
      : await listGeminiModels(client);
    cache = { at: now(), list };
    return list;
  }

  return {
    freeTier: opts.freeTier,
    models,
    async resolveModel(wanted) {
      const list = await models();
      return pickGeminiModel(
        list.map((m) => m.id),
        wanted,
      );
    },
    label: (model) => `${modelLabel('gemini', model)}${opts.freeTier ? ' · ücretsiz' : ''}`,
    async analyze(input) {
      const order = geminiFallbackOrder((await models()).map((m) => m.id), input.model);
      const { result, model } = await withKey((c, scope) => withGeminiFallback(order, (m) => analyzeWithGemini(c, { ...input, model: m }), now, scope));
      return { ...result, model };
    },
    // Gemini, Google aramasiyla cevaplar; MCP baglantilari uygulamadan dogrudan kullanilir.
    async answer(input) {
      const order = geminiFallbackOrder((await models()).map((m) => m.id), input.model);
      const { result, model } = await withKey((c, scope) => withGeminiFallback(order, (m) => answerWithGemini(c, { ...input, model: m, mcpServers: [] }), now, scope));
      const { searched: _searched, ...answer } = result;
      return { ...answer, model };
    },
    // Akis cevabi: once Google aramasiyla denenir; arama kotasi yoksa (ve henuz
    // hicbir parca gonderilmediyse) ayni istek aramasiz tekrarlanir. Anahtar
    // dagitimi ve yogun modelden siradakine gecis buffered yolla aynidir.
    async answerStream(input, onStart, onDelta) {
      const order = geminiFallbackOrder((await models()).map((m) => m.id), input.model);
      let started = false;
      const start = () => {
        if (!started) {
          started = true;
          onStart();
        }
      };
      const attempt = (search: boolean) =>
        withKey((c, scope) => withGeminiFallback(order, (m) => streamGeminiAnswer(c, { ...input, model: m }, search, start, onDelta), now, scope));
      try {
        const { result, model } = await attempt(input.webSearch);
        return { ...result, model };
      } catch (e) {
        // Arama kotasi yoksa ve daha hicbir parca gitmediyse aramasiz dene.
        if (input.webSearch && !started && e instanceof AiError && e.code === 'quota') {
          const { result, model } = await attempt(false);
          return { ...result, model };
        }
        throw e;
      }
    },
  };
}

/** Google'in ucretsiz katmanina izin vermedigi bolgeler (AEA + Isvicre + Birlesik Krallik). */
export const FREE_TIER_BLOCKED = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'CH', 'GB',
];
