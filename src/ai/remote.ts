/**
 * Kendi sunucunuz (server/ klasoru) uzerinden calisma. Uygulamayi baskalarina
 * actiginizda API anahtari uygulamanin icinde olmaz; sunucuda durur.
 */
import { AiError } from './aiError';
import type { AnalysisResult, AnalyzeInput, AnswerInput, AnswerResult, PersonalContext } from './schema';
import { openSse, SseTransportError } from './streamClient';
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

interface RemoteErrorBody {
  error?: string;
  code?: string;
  retryAfter?: number;
}

/**
 * Sunucunun hata yanitini (durum kodu + govde) uygulama hatasina cevirir. Hem
 * normal istekler (post) hem akis istegi (answerStreamRemote) ayni esleme ile
 * calisir, boylece akis cevabindaki hatalar bugunku davranisla birebir aynidir.
 */
function remoteError(status: number, e: RemoteErrorBody | null): AiError {
  // 402: deneme bitti / abonelik yok -> uygulama abonelik ekranini gosterir.
  // Misafirin deneme hakki bitti ya da misafir denemesi yogun: uye olmaya yonlendirilir.
  const code: AiError['code'] =
    e?.code === 'guest_limit' || e?.code === 'guest_busy' || e?.code === 'guest'
      ? 'guest'
      : e?.code === 'daily_limit'
        ? 'daily_limit'
        : e?.code === 'busy'
          ? 'busy'
          : status === 402
            ? 'payment'
            : status === 401
              ? 'auth'
              : status === 429
                ? 'rate'
                : 'other';
  // Sunucunun mesaji Turkcedir; uygulama Ingilizceyse sozlukten cevrilir.
  // Yogunlukta sunucu ne zaman yeniden denenecegini soyler (uygulama kendisi dener).
  const retryAfter = code === 'busy' && typeof e?.retryAfter === 'number' && Number.isFinite(e.retryAfter) ? Math.min(120, Math.max(3, e.retryAfter)) : undefined;
  return new AiError(e?.error ? tx(e.error) : tx('Sunucu hatası ({0})', status), code, retryAfter);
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
  const json = (await res.json().catch(() => null)) as RemoteErrorBody | T | null;
  if (!res.ok) throw remoteError(res.status, json as RemoteErrorBody | null);
  return json as T;
}

/**
 * Sunucuda akis ucu yok (eski surum) ya da bu istek icin akis yapilamiyor
 * (ornegin Pro/Claude): cagiran akissiz "/v1/answer" ucuna geri doner. Bu bir
 * hata degildir, bir "geri don" isaretidir.
 */
export class StreamUnsupported extends Error {}

// --------------------------------------------------------------- guvenlik kirpmasi
//
// Sunucu gelen istegi siki dogrular (server/validate.ts): her alanin uzunluk ve
// adet siniri vardir ve biri asilirsa istegin tamami "Eksik ya da gecersiz
// alanlar" diye reddedilir. Cok uzun bir not, uzun bir sozluk ya da birikmis
// duzeltmeler bu sinirlari asabilir. Istek gonderilmeden once her alan sunucuyla
// AYNI sinira kirpilir; boylece okuma hicbir zaman bu yuzden basarisiz olmaz
// (en kotu durumda yapay zekaya biraz daha az baglam gider, hata degil).
// Sinirlar server/validate.ts ile birebir ayni tutulmalidir.

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

function clampProfile(p: PersonalContext['profile']): PersonalContext['profile'] {
  return { name: cut(p.name, 100), role: cut(p.role, 200), about: cut(p.about, 1000) };
}

/** Sunucunun kabul ettigi gecerli bir base64 gorsel mi (bicim ve boyut). */
function okImage(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 16 && s.length <= 3_000_000 && B64.test(s);
}

function clampPersonal(p: PersonalContext): PersonalContext {
  return {
    profile: clampProfile(p.profile),
    glossary: p.glossary.filter((g) => typeof g === 'string' && g).map((g) => cut(g, 60)).slice(0, 300),
    corrections: cut(p.corrections, 8000),
    calibrationSheet: p.calibrationSheet && okImage(p.calibrationSheet.png) ? { png: p.calibrationSheet.png, legend: cut(p.calibrationSheet.legend, 4000) } : null,
  };
}

export function clampAnalyze(input: AnalyzeInput): AnalyzeInput {
  return {
    ...input,
    pageImages: input.pageImages.filter(okImage).slice(0, 8),
    personal: clampPersonal(input.personal),
    now: cut(input.now, 200),
    meeting: input.meeting
      ? {
          eventTitle: cut(input.meeting.eventTitle, 300),
          start: cut(input.meeting.start, 40),
          end: cut(input.meeting.end, 40),
          attendees: input.meeting.attendees.filter((a) => typeof a === 'string' && a).map((a) => cut(a, 120)).slice(0, 40),
          location: input.meeting.location == null ? input.meeting.location : cut(input.meeting.location, 300),
        }
      : null,
    previousText: input.previousText == null ? input.previousText : cut(input.previousText, 20_000),
    typedText: input.typedText == null ? input.typedText : cut(input.typedText, 20_000),
  };
}

export function clampAnswer(input: AnswerInput): AnswerInput {
  return {
    ...input,
    question: cut(input.question, 2000),
    noteText: cut(input.noteText, 20_000),
    noteTitle: cut(input.noteTitle, 300),
    now: cut(input.now, 200),
    profile: clampProfile(input.profile),
    mcpServers: input.mcpServers.slice(0, 5).map((m) => ({ name: m.name, url: cut(m.url, 500), ...(m.token ? { token: cut(m.token, 4000) } : {}) })),
  };
}

export function analyzeRemote(baseUrl: string, token: string, input: AnalyzeInput): Promise<AnalysisResult> {
  return post<AnalysisResult>(baseUrl, token, '/v1/analyze', clampAnalyze(input));
}

export function answerRemote(baseUrl: string, token: string, input: AnswerInput): Promise<AnswerResult> {
  return post<AnswerResult>(baseUrl, token, '/v1/answer', clampAnswer(input));
}

/** Sunucunun akis govdesinde gonderdigi olaylar (bkz. server/app.ts, src/ai/sse.ts). */
type StreamEvent =
  | { delta: string }
  | { done: true; sources?: { title: string; url: string }[]; answeredBy?: string }
  | { error: string; code?: string; retryAfter?: number };

/**
 * Ucretsiz plan icin AKIS cevabi: "/v1/answer/stream" ucunu dinler. Gelen her
 * metin parcasinda onDelta o ana kadarki TUM cevapla cagrilir (arayuz dogrudan
 * gosterir), sonunda kaynaklar ve etiket doner.
 *
 * Guvenli geri donus:
 *  - Sunucuda bu uc yoksa (eski surum, 404/405) ya da bu istek icin akis
 *    yapilamiyorsa (Pro/Claude, 409 no_stream) StreamUnsupported firlatilir;
 *    cagiran akissiz "/v1/answer" ucunu kullanir.
 *  - Diger hatalar (yogun, gunluk sinir, bolge...) bugunku davranisla birebir
 *    ayni AiError'e cevrilir; uygulama kendi yeniden deneme/bekleyen is akisini
 *    isletir (cift sayim olmaz: akis ilk bayttan once hata verir).
 */
export async function answerStreamRemote(
  baseUrl: string,
  token: string,
  input: AnswerInput,
  onDelta: (full: string) => void,
): Promise<AnswerResult & { answeredBy?: string }> {
  let answer = '';
  let sources: { title: string; url: string }[] = [];
  let answeredBy: string | undefined;
  let streamError: AiError | null = null;
  let done = false;

  let res;
  try {
    res = await openSse({
      url: baseUrl.replace(/\/$/, '') + '/v1/answer/stream',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...regionHeader(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(clampAnswer(input)),
      timeoutMs: 60_000,
      onData: (data) => {
        let ev: StreamEvent;
        try {
          ev = JSON.parse(data) as StreamEvent;
        } catch {
          return;
        }
        if ('delta' in ev && typeof ev.delta === 'string') {
          answer += ev.delta;
          onDelta(answer);
        } else if ('done' in ev && ev.done) {
          done = true;
          if (Array.isArray(ev.sources)) sources = ev.sources;
          if (typeof ev.answeredBy === 'string') answeredBy = ev.answeredBy;
        } else if ('error' in ev && typeof ev.error === 'string') {
          streamError = remoteError(503, { error: ev.error, code: ev.code, retryAfter: ev.retryAfter });
        }
      },
    });
  } catch (e) {
    if (e instanceof SseTransportError) {
      throw e.kind === 'timeout'
        ? new AiError(tx('Yapay zeka zamanında cevap vermedi. Biraz sonra tekrar denenecek.'), 'busy', 10)
        : new AiError(tx('Sunucuya bağlanılamadı. Adresi ve internet bağlantısını kontrol edin.'), 'network');
    }
    throw e;
  }

  const eventStream = res.contentType.toLowerCase().includes('text/event-stream');
  if (!eventStream || res.status < 200 || res.status >= 300) {
    // Akis degil: ya "akis yok/yapilamaz" (geri don) ya da normal hata.
    const body = parseJson<RemoteErrorBody>(res.text);
    if (res.status === 404 || res.status === 405 || (res.status === 409 && body?.code === 'no_stream')) throw new StreamUnsupported();
    throw remoteError(res.status, body);
  }
  // Akis basladi ama ortada koptu (done/error gelmedi): yarim cevap gosterilmez.
  if (streamError) throw streamError;
  if (!done) throw new AiError(tx('Cevap tamamlanamadı. Biraz sonra tekrar denenecek.'), 'busy', 8);
  if (!answer.trim()) throw new AiError(tx('Boş yanıt döndü.'), 'bad_output');
  return { answer, sources, answeredBy };
}

function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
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
