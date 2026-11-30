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
 *   (gelen yanit ayrica zod ile dogrulanir).
 * - Cevaplama: Google aramasiyla temellendirilmis cevap ve kaynaklar.
 * - Model adlari sik degistigi icin sabit yazilmaz: anahtarin eristigi
 *   modeller listelenir, tercih sirasina gore secilir.
 *
 * Not: Google'in ucretsiz katmaninda gonderilen icerik Google urunlerini
 * gelistirmek icin kullanilabilir; uygulama bunu kullaniciya acikca soyler.
 */
import { z } from 'zod';

import { AiError } from './claude';
import { explainProviderError } from './keys';
import { ANALYZE_SYSTEM, ANSWER_SYSTEM, analyzeUserText, answerUserText, legendText } from './prompts';
import { type AnalysisResult, AnalysisSchema, type AnalyzeInput, type AnswerInput, type AnswerResult } from './schema';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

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
  'gemini-3.6-flash',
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

class GeminiHttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(c: GeminiClient, path: string, body?: unknown): Promise<T> {
  // AbortSignal.timeout her platformda yok; zamanlayiciyla iptal edilir.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), c.timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-goog-api-key': c.apiKey, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    throw new AiError('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.', 'network');
  } finally {
    clearTimeout(timer);
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string; status?: string } }) | null;
  if (!res.ok) {
    const e = json?.error;
    // Google'in kendi hata bicimi yoksa cevap araya giren bir ag cihazindan (vekil
    // sunucu, guvenlik duvari) gelmistir: anahtar degil baglanti sorunudur.
    if (!e) {
      throw new AiError("Google'a ulaşılamadı. İnternet bağlantınızı ya da ağınızın Google'ı engelleyip engellemediğini kontrol edin.", 'network');
    }
    throw new GeminiHttpError(res.status, `${e?.status ?? ''} ${e?.message ?? ''}`.trim() || `HTTP ${res.status}`);
  }
  if (!json) throw new AiError('Yapay zekadan geçerli bir yanıt alınamadı.', 'bad_output');
  return json;
}

const MODEL_ID = /^[a-z0-9][a-z0-9.-]{1,80}$/;
function modelPath(model: string): string {
  if (!MODEL_ID.test(model)) throw new AiError('Geçersiz model adı.', 'other');
  return `/models/${model}:generateContent`;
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

/** Kisa bir deneme istegi (anahtar ve kota dogrulamasi). */
export async function pingGemini(client: GeminiClient, model: string): Promise<void> {
  try {
    await call<GenerateResponse>(client, modelPath(model), { contents: [{ role: 'user', parts: [{ text: 'Yalnızca "tamam" yaz.' }] }] });
  } catch (err) {
    throw toGeminiError(err);
  }
}

/** Gemini'nin JSON semasi icin zod semasini sadelestirir. */
function geminiSchema(): unknown {
  const s = z.toJSONSchema(AnalysisSchema) as Record<string, unknown>;
  delete s.$schema;
  return s;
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
    const response = await call<GenerateResponse>(client, modelPath(input.model), {
      contents: [{ role: 'user', parts }],
      systemInstruction: { parts: [{ text: ANALYZE_SYSTEM }] },
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: geminiSchema(), temperature: 0.2 },
    });
    const text = textOf(response);
    if (!text) {
      const reason = response.candidates?.[0]?.finishReason ?? response.promptFeedback?.blockReason;
      if (reason && /SAFETY|BLOCK|PROHIBITED/i.test(reason)) {
        throw new AiError('Bu sayfa güvenlik filtresine takıldı ve okunamadı.', 'refusal');
      }
      throw new AiError('Yapay zekadan geçerli bir yanıt alınamadı.', 'bad_output');
    }
    let json: unknown;
    try {
      json = JSON.parse(stripFences(text));
    } catch {
      throw new AiError('Yapay zekadan geçerli bir yanıt alınamadı.', 'bad_output');
    }
    const parsed = AnalysisSchema.safeParse(json);
    if (!parsed.success) throw new AiError('Yapay zeka yanıtı beklenen biçimde değil. Tekrar deneyin.', 'bad_output');
    return parsed.data;
  } catch (err) {
    throw toGeminiError(err);
  }
}

export async function answerWithGemini(client: GeminiClient, input: AnswerInput): Promise<AnswerResult> {
  try {
    const response = await call<GenerateResponse>(client, modelPath(input.model), {
      contents: [{ role: 'user', parts: [{ text: answerUserText(input) }] }],
      systemInstruction: { parts: [{ text: ANSWER_SYSTEM }] },
      tools: input.webSearch ? [{ googleSearch: {} }] : undefined,
      generationConfig: { temperature: 0.3 },
    });
    const answer = textOf(response);
    if (!answer) throw new AiError('Boş yanıt döndü.', 'bad_output');
    const sources = new Map<string, string>();
    for (const c of response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
      if (c.web?.uri) sources.set(c.web.uri, c.web.title || c.web.uri);
    }
    return { answer, sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })) };
  } catch (err) {
    throw toGeminiError(err);
  }
}
