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
 */
import {
  analyzeWithGemini,
  answerWithGemini,
  geminiFallbackOrder,
  type GeminiModelInfo,
  listGeminiModels,
  makeGeminiClient,
  pickGeminiModel,
  withGeminiFallback,
} from '../src/ai/gemini';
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
}

const HOUR = 3_600_000;

export function geminiFreeAi(opts: { apiKey: string; models?: string[]; freeTier: boolean; now?: () => number }): FreeAi {
  const client = makeGeminiClient(opts.apiKey);
  const now = opts.now ?? (() => Date.now());
  let cache: { at: number; list: GeminiModelInfo[] } | null = null;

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
      const { result, model } = await withGeminiFallback(order, (m) => analyzeWithGemini(client, { ...input, model: m }));
      return { ...result, model };
    },
    // Gemini, Google aramasiyla cevaplar; MCP baglantilari uygulamadan dogrudan kullanilir.
    async answer(input) {
      const order = geminiFallbackOrder((await models()).map((m) => m.id), input.model);
      const { result, model } = await withGeminiFallback(order, (m) => answerWithGemini(client, { ...input, model: m, mcpServers: [] }));
      const { searched: _searched, ...answer } = result;
      return { ...answer, model };
    },
  };
}

/** Google'in ucretsiz katmanina izin vermedigi bolgeler (AEA + Isvicre + Birlesik Krallik). */
export const FREE_TIER_BLOCKED = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'CH', 'GB',
];
