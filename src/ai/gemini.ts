/**
 * Google Gemini saglayicisi (ucretsiz surum). Hem uygulama (kullanicinin kendi
 * ucretsiz anahtariyla) hem sunucu (bizim anahtarimizla) kullanir.
 *
 * Google'in JavaScript paketi yuklenirken React Native'de bulunmayan
 * ReadableStream'e eristigi icin (uygulama acilista coker) Gemini'nin web
 * servisi dogrudan fetch ile cagrilir. Anahtar adres satirinda degil,
 * x-goog-api-key basliginda gider.
 *
 * - Okuma: sayfa gorseli + kisisel ornekler, JSON semasina zorlanmis cikti
 *   (gelen yanit ayrica dogrulanir: schema.ts parseAnalysis).
 * - Cevaplama: Google aramasiyla temellendirilmis cevap ve kaynaklar.
 * - Model adlari sik degistigi icin sabit yazilmaz: anahtarin eristigi
 *   modeller listelenir, tercih sirasina gore secilir.
 *
 * Not: Google'in ucretsiz katmaninda gonderilen icerik Google urunlerini
 * gelistirmek icin kullanilabilir; uygulama bunu kullaniciya acikca soyler.
 */
import { AiError } from './aiError';
import { explainProviderError } from './keys';
import { ANALYZE_SYSTEM, ANSWER_SYSTEM, NO_SEARCH_NOTE, analyzeUserText, answerUserText, legendText } from './prompts';
import { ANALYSIS_JSON_SCHEMA, type AnalysisResult, type AnalyzeInput, type AnswerInput, type AnswerResult, parseAnalysis } from './schema';
import { tx } from '../i18n';

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const BASE = GEMINI_BASE;

export interface GeminiClient {
  apiKey: string;
  timeoutMs: number;
}

export function makeGeminiClient(apiKey: string, timeoutMs = 120_000): GeminiClient {
  return { apiKey, timeoutMs };
}

/** Ucretsiz katmanda en iyi sonuc veren modeller, tercih sirasiyla (ilk bulunan secilir). */
export const GEMINI_PREFERRED = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-flash-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
];

export interface GeminiModelInfo {
  id: string;
  label: string;
}

type Part = { text?: string; thought?: boolean; inlineData?: { mimeType: string; data: string } };
interface GenerateResponse {
  candidates?: {
    content?: { parts?: Part[] };
    finishReason?: string;
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] };
  }[];
  promptFeedback?: { blockReason?: string };
}

export class GeminiHttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Tek bir model denemesinin en uzun suresi; asilirsa siradaki modele gecilir.
 * Yogun bir model cevap vermeyince kullanici uzun uzun beklemesin diye kisa
 * tutulur; saglikli cevaplar zaten bunun cok altinda doner.
 */
const TIMEOUT = { ping: 12_000, analyze: 18_000, answer: 20_000 };

async function call<T>(c: GeminiClient, path: string, body?: unknown, timeoutMs = c.timeoutMs): Promise<T> {
  // AbortSignal.timeout her platformda yok; zamanlayiciyla iptal edilir.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(timeoutMs, c.timeoutMs));
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-goog-api-key': c.apiKey, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    // Google yogunken bazi modeller hic cevap vermiyor: bu bir yogunluk durumudur.
    if (ctrl.signal.aborted) throw new AiError(tx('Yapay zeka zamanında cevap vermedi (Google şu an çok yoğun). Biraz sonra tekrar denenecek.'), 'rate');
    throw new AiError(tx('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.'), 'network');
  } finally {
    clearTimeout(timer);
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string; status?: string } }) | null;
  if (!res.ok) {
    const e = json?.error;
    // Google'in kendi hata bicimi yoksa cevap araya giren bir ag cihazindan (vekil
    // sunucu, guvenlik duvari) gelmistir: anahtar degil baglanti sorunudur.
    if (!e) {
      throw new AiError(tx('Google\'a ulaşılamadı. İnternet bağlantınızı ya da ağınızın Google\'ı engelleyip engellemediğini kontrol edin.'), 'network');
    }
    throw new GeminiHttpError(res.status, `${e?.status ?? ''} ${e?.message ?? ''}`.trim() || `HTTP ${res.status}`);
  }
  if (!json) throw new AiError(tx('Yapay zekadan geçerli bir yanıt alınamadı.'), 'bad_output');
  return json;
}

const MODEL_ID = /^[a-z0-9][a-z0-9.-]{1,80}$/;
function modelPath(model: string): string {
  if (!MODEL_ID.test(model)) throw new AiError(tx('Geçersiz model adı.'), 'other');
  return `/models/${model}:generateContent`;
}

/**
 * Akis (streaming) icin model yolu: ":streamGenerateContent?alt=sse". Model adi
 * ayni kati bicimle dogrulanir (adres enjeksiyonu engellenir).
 */
export function geminiStreamPath(model: string): string {
  if (!MODEL_ID.test(model)) throw new AiError(tx('Geçersiz model adı.'), 'other');
  return `/models/${model}:streamGenerateContent?alt=sse`;
}

export function toGeminiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof GeminiHttpError) {
    const ex = explainProviderError('gemini', { status: err.status, message: err.message });
    const code = ex.kind === 'quota' ? 'quota' : ex.kind === 'auth' ? 'auth' : ex.kind === 'busy' ? 'rate' : 'other';
    return new AiError(ex.message, code);
  }
  return new AiError(err instanceof Error ? err.message : String(err), 'other');
}

/** Anahtarin metin uretebildigi Flash modelleri (gorsel okuyabilenler). */
export async function listGeminiModels(client: GeminiClient): Promise<GeminiModelInfo[]> {
  const out: GeminiModelInfo[] = [];
  try {
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const j = await call<{
        models?: { name?: string; displayName?: string; supportedGenerationMethods?: string[] }[];
        nextPageToken?: string;
      }>(client, `/models?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`);
      for (const m of j.models ?? []) {
        const id = (m.name ?? '').replace(/^models\//, '');
        if (!/^gemini-.*flash/.test(id) || /image|tts|audio|live|embedding/.test(id)) continue;
        if (m.supportedGenerationMethods && !m.supportedGenerationMethods.includes('generateContent')) continue;
        out.push({ id, label: m.displayName || id });
      }
      if (!j.nextPageToken) break;
      pageToken = j.nextPageToken;
    }
  } catch (err) {
    throw toGeminiError(err);
  }
  const rank = (id: string) => {
    const i = GEMINI_PREFERRED.indexOf(id);
    return i < 0 ? GEMINI_PREFERRED.length : i;
  };
  return out.sort((a, b) => rank(a.id) - rank(b.id) || b.id.localeCompare(a.id)).slice(0, 30);
}

/** Tercih listesinden anahtarin erisebildigi ilk model (liste bossa ilk tercih). */
export function pickGeminiModel(available: string[], wanted?: string): string {
  if (wanted && available.includes(wanted)) return wanted;
  return GEMINI_PREFERRED.find((id) => available.includes(id)) ?? available[0] ?? GEMINI_PREFERRED[0];
}

/**
 * Bir model o an yogunsa (Google 503 doner) ya da o modelin ucretsiz kotasi
 * dolmussa (429) siradaki ucretsiz modele gecilir; kullanici hata gormez.
 */
export function isModelUnavailable(err: unknown): boolean {
  return err instanceof AiError && (err.code === 'rate' || err.code === 'quota');
}

/**
 * Once istenen model, sonra bir baska Flash modeli, sonra iki hizli Flash-Lite
 * modeli: yogunluk genellikle ayni anda butun Flash ailesini vurur, Lite
 * modeller ise cogu zaman hemen cevap verir.
 */
export function geminiFallbackOrder(available: string[], first: string, max = 4): string[] {
  const usable = available.filter((id) => !/tts|image|audio|live|omni|preview/.test(id));
  const ranked = [...new Set([...GEMINI_PREFERRED.filter((id) => usable.includes(id)), ...usable])].filter((id) => id !== first);
  const lite = ranked.filter((id) => id.includes('lite'));
  const full = ranked.filter((id) => !id.includes('lite'));
  return [...new Set([first, ...full.slice(0, 1), ...lite.slice(0, 2), ...full.slice(1), ...lite.slice(2)])].slice(0, max);
}

// Yogun ya da cevapsiz kalan modeller bir sure sona alinir (her istekte bastan beklenmesin).
const COOL_DOWN_MS = 10 * 60_000;
const busyUntil = new Map<string, number>();

/**
 * Istegi sirayla modellerde dener; yogunluk ve kota disindaki hatalar hemen iletilir.
 * scope: kota proje basina oldugu icin birden cok anahtarla calisan sunucu her
 * anahtar icin ayri bir dinlenme listesi tutar.
 */
export async function withGeminiFallback<T>(
  models: string[],
  run: (model: string) => Promise<T>,
  now: () => number = Date.now,
  scope = '',
): Promise<{ result: T; model: string }> {
  const keyOf = (m: string) => scope + m;
  const resting = (m: string) => (busyUntil.get(keyOf(m)) ?? 0) > now();
  const order = [...models.filter((m) => !resting(m)), ...models.filter(resting)];
  let last: unknown = new AiError(tx('Kullanılabilen bir Gemini modeli bulunamadı.'), 'other');
  for (const model of order) {
    try {
      const result = await run(model);
      busyUntil.delete(keyOf(model));
      return { result, model };
    } catch (e) {
      last = e;
      if (!isModelUnavailable(e)) throw e;
      busyUntil.set(keyOf(model), now() + COOL_DOWN_MS);
    }
  }
  throw last;
}

/** Testler icin: dinlenen modelleri, kapali aramayi ve dusunme-kapali listesini sifirlar. */
export function resetGeminiCooldown(): void {
  busyUntil.clear();
  searchOffUntil.clear();
  analyzeNoThink.clear();
}

/** Kisa bir deneme istegi (anahtar ve kota dogrulamasi). */
export async function pingGemini(client: GeminiClient, model: string): Promise<void> {
  try {
    await call<GenerateResponse>(client, modelPath(model), { contents: [{ role: 'user', parts: [{ text: tx('Yalnızca "tamam" yaz.') }] }] }, TIMEOUT.ping);
  } catch (err) {
    throw toGeminiError(err);
  }
}

function textOf(r: GenerateResponse): string {
  return (r.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

function stripFences(t: string): string {
  return t.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
}

/**
 * Flash modelleri cevaptan once varsayilan olarak "dusunur"; yapisal okuma (OCR)
 * icin bunun faydasi yok, sadece gecikme ekler. Bu yuzden analizde dusunme
 * kapatilir (thinkingBudget: 0). Bazi modeller bu alani tanimayabilir: dusunmeyle
 * ilgili bir 400 donerse o model bir daha denenmeden alansiz cagrilir.
 */
const analyzeNoThink = new Set<string>();

async function requestGeminiAnalysis(client: GeminiClient, model: string, parts: Part[]): Promise<GenerateResponse> {
  const path = modelPath(model);
  const body = (disableThinking: boolean) => ({
    contents: [{ role: 'user', parts }],
    systemInstruction: { parts: [{ text: ANALYZE_SYSTEM }] },
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: ANALYSIS_JSON_SCHEMA,
      temperature: 0.2,
      ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  });
  if (analyzeNoThink.has(model)) return call<GenerateResponse>(client, path, body(false), TIMEOUT.analyze);
  try {
    return await call<GenerateResponse>(client, path, body(true), TIMEOUT.analyze);
  } catch (err) {
    if (err instanceof GeminiHttpError && err.status === 400 && /thinking/i.test(err.message)) {
      analyzeNoThink.add(model);
      return call<GenerateResponse>(client, path, body(false), TIMEOUT.analyze);
    }
    throw err;
  }
}

export async function analyzeWithGemini(client: GeminiClient, input: AnalyzeInput): Promise<AnalysisResult> {
  const parts: Part[] = [];
  const sheet = input.personal.calibrationSheet;
  if (sheet) {
    parts.push({ inlineData: { mimeType: 'image/png', data: sheet.png } });
    parts.push({ text: legendText(sheet.legend) });
  }
  for (const img of input.pageImages) parts.push({ inlineData: { mimeType: 'image/png', data: img } });
  parts.push({ text: analyzeUserText(input) });
  try {
    const response = await requestGeminiAnalysis(client, input.model, parts);
    const text = textOf(response);
    if (!text) {
      const reason = response.candidates?.[0]?.finishReason ?? response.promptFeedback?.blockReason;
      if (reason && /SAFETY|BLOCK|PROHIBITED/i.test(reason)) {
        throw new AiError(tx('Bu sayfa güvenlik filtresine takıldı ve okunamadı.'), 'refusal');
      }
      throw new AiError(tx('Yapay zekadan geçerli bir yanıt alınamadı.'), 'bad_output');
    }
    let json: unknown;
    try {
      json = JSON.parse(stripFences(text));
    } catch {
      throw new AiError(tx('Yapay zekadan geçerli bir yanıt alınamadı.'), 'bad_output');
    }
    const parsed = parseAnalysis(json);
    if (!parsed) throw new AiError(tx('Yapay zeka yanıtı beklenen biçimde değil. Tekrar deneyin.'), 'bad_output');
    return parsed;
  } catch (err) {
    throw toGeminiError(err);
  }
}

// Google aramasi bazi ucretsiz anahtarlarda hic kotasi olmadan gelir (her istek
// 429 doner). Boyle bir anahtarda bir saat boyunca aramasiz cevaplanir.
const SEARCH_OFF_MS = 60 * 60_000;
const searchOffUntil = new Map<string, number>();

/**
 * searched: false ise cevap internette aranmadan (modelin kendi bilgisiyle)
 * verilmistir; uygulama bunu cevabin altinda belirtir.
 */
export async function answerWithGemini(client: GeminiClient, input: AnswerInput): Promise<AnswerResult & { searched: boolean }> {
  const wantSearch = input.webSearch && (searchOffUntil.get(client.apiKey) ?? 0) <= Date.now();
  if (wantSearch) {
    try {
      return { ...(await answerOnce(client, input, true)), searched: true };
    } catch (err) {
      const e = toGeminiError(err);
      if (e.code !== 'quota') throw e;
      // Arama kotasi yok ya da doldu: ayni modelle aramasiz denenir.
      searchOffUntil.set(client.apiKey, Date.now() + SEARCH_OFF_MS);
    }
  }
  return { ...(await answerOnce(client, input, false)), searched: false };
}

async function answerOnce(client: GeminiClient, input: AnswerInput, search: boolean): Promise<AnswerResult> {
  try {
    const text = answerUserText(input) + (input.webSearch && !search ? `\n\n${NO_SEARCH_NOTE}` : '');
    const response = await call<GenerateResponse>(client, modelPath(input.model), {
      contents: [{ role: 'user', parts: [{ text }] }],
      systemInstruction: { parts: [{ text: ANSWER_SYSTEM }] },
      tools: search ? [{ googleSearch: {} }] : undefined,
      generationConfig: { temperature: 0.3 },
    }, TIMEOUT.answer);
    const answer = textOf(response);
    if (!answer) throw new AiError(tx('Boş yanıt döndü.'), 'bad_output');
    const sources = new Map<string, string>();
    for (const c of response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
      if (c.web?.uri) sources.set(c.web.uri, c.web.title || c.web.uri);
    }
    return { answer, sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })) };
  } catch (err) {
    throw toGeminiError(err);
  }
}
