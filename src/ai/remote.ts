/**
 * Kendi sunucunuz (server/ klasoru) uzerinden calisma. Uygulamayi baskalarina
 * actiginizda API anahtari uygulamanin icinde olmaz; sunucuda durur.
 */
import { AiError } from './claude';
import type { AnalysisResult, AnalyzeInput, AnswerInput, AnswerResult } from './schema';
import { tx } from '../i18n';
import { deviceRegion } from '../i18n/device';

/**
 * Cihazin bolgesi sunucuya bildirilir: Google'in ucretsiz Gemini katmani bazi
 * bolgelerde (AEA, Isvicre, Birlesik Krallik) sunulamaz.
 */
function regionHeader(): Record<string, string> {
  const r = deviceRegion();
  return /^[A-Z]{2}$/.test(r) ? { 'X-Hatt-Region': r } : {};
}

async function post<T>(baseUrl: string, token: string, path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(baseUrl.replace(/\/$/, '') + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...regionHeader(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiError(tx('Sunucuya bağlanılamadı. Adresi ve internet bağlantısını kontrol edin.'), 'network');
  }
  const json = (await res.json().catch(() => null)) as { error?: string; code?: string; retryAfter?: number } | T | null;
  if (!res.ok) {
    const e = json as { error?: string; code?: string; retryAfter?: number } | null;
    // 402: deneme bitti / abonelik yok -> uygulama abonelik ekranini gosterir.
    // Misafirin deneme hakki bitti ya da misafir denemesi yogun: uye olmaya yonlendirilir.
    const code: AiError['code'] =
      e?.code === 'guest_limit' || e?.code === 'guest_busy' || e?.code === 'guest'
        ? 'guest'
        : e?.code === 'busy'
          ? 'busy'
          : res.status === 402
          ? 'payment'
          : res.status === 401
            ? 'auth'
            : res.status === 429
              ? 'rate'
              : 'other';
    // Sunucunun mesaji Turkcedir; uygulama Ingilizceyse sozlukten cevrilir.
    // Yogunlukta sunucu ne zaman yeniden denenecegini soyler (uygulama kendisi dener).
    const retryAfter = code === 'busy' && typeof e?.retryAfter === 'number' && Number.isFinite(e.retryAfter) ? Math.min(120, Math.max(3, e.retryAfter)) : undefined;
    throw new AiError(e?.error ? tx(e.error) : tx('Sunucu hatası ({0})', res.status), code, retryAfter);
  }
  return json as T;
}

export function analyzeRemote(baseUrl: string, token: string, input: AnalyzeInput): Promise<AnalysisResult> {
  return post<AnalysisResult>(baseUrl, token, '/v1/analyze', input);
}

export function answerRemote(baseUrl: string, token: string, input: AnswerInput): Promise<AnswerResult> {
  return post<AnswerResult>(baseUrl, token, '/v1/answer', input);
}

export interface RemoteModels {
  plan: 'free' | 'pro';
  freeTier?: boolean;
  models: { id: string; label: string; free: boolean }[];
}

/** Hesabin planina gore kullanilabilen modeller (sunucu belirler). */
export async function listModelsRemote(baseUrl: string, token: string): Promise<RemoteModels> {
  let res: Response;
  try {
    res = await fetch(baseUrl.replace(/\/$/, '') + '/v1/models', { headers: { Authorization: `Bearer ${token}`, ...regionHeader() } });
  } catch {
    throw new AiError(tx('Sunucuya bağlanılamadı.'), 'network');
  }
  const json = (await res.json().catch(() => null)) as RemoteModels & { error?: string };
  if (!res.ok || !json) throw new AiError(json?.error ? tx(json.error) : tx('Sunucu hatası ({0})', res.status), res.status === 401 ? 'auth' : 'other');
  return json;
}
