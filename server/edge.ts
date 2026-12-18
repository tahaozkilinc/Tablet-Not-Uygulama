/**
 * Hatt sunucusunun Supabase Edge Function surumu ("hatt-api").
 *
 * Ayni istek isleyicisi (app.ts) kullanilir; burada yalnizca Deno'nun
 * Request/Response nesneleri Node'un istek/yanit bicimine uyarlanir. Boylece
 * ayri bir sunucu kiralamadan ucretsiz plan, Hatt'in kendi Gemini anahtariyla
 * calisir. Anahtar uygulamada DEGIL, Supabase'in gizli degiskenlerinde durur.
 *
 * Derleme ve yayin:
 *   npm run edge:build
 *   npx supabase functions deploy hatt-api --no-verify-jwt
 *   (Oturum belirteci burada dogrulanir; CORS on istegi belirtec tasimaz.)
 *
 * Gizli degiskenler (Supabase > Edge Functions > Secrets):
 *   GEMINI_API_KEY      Ucretsiz plan icin Google AI Studio anahtari (zorunlu)
 *   ANTHROPIC_API_KEY   Pro plan icin Claude (yoksa Pro da Gemini ile okur)
 *   CORS_ORIGINS        Web surumunun adresi, ornegin https://kullanici.github.io
 *   GEMINI_FREE_TIER, GEMINI_MODELS, COUNTRY_HEADER, FREE_ANALYZE_PER_DAY,
 *   FREE_ANSWER_PER_DAY, REVENUECAT_SECRET_KEY, REVENUECAT_WEBHOOK_AUTH
 *
 * Yogunluk (binlerce es zamanli kullanici), bkz. aiGate.ts:
 *   AI_RPM              Google'a dakikada en fazla kac istek gidecegi (projenin
 *                       kotasinin ~%80'i). Verilmezse kapi kapali (sinir yok).
 *   AI_BURST            Anlik patlama payi (varsayilan AI_RPM / 6)
 *   GEMINI_API_KEYS     Yedek anahtarlar (virgulle), AYRI ve faturali projelerden
 * SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY Supabase tarafindan verilir.
 */
import { Buffer } from 'node:buffer';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { analyzeWithClaude, answerWithClaude, makeClaudeClient } from '../src/ai/claude';
import { createAiGate, dbBucket } from './aiGate';
import { createHandler } from './app';
import { createSupabaseVerifier } from './auth';
import { stripPrefix } from './edgePath';
import { geminiFreeAi } from './freeAi';
import { liveDataSource } from './liveData';
import { guestCounter, revenueCat, supabaseAdmin, usageCounter } from './supabase';

// Deno'da Buffer genel degisken degildir; app.ts govdeyi Buffer ile okur.
(globalThis as { Buffer?: typeof Buffer }).Buffer ??= Buffer;

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request, info: { remoteAddr?: { hostname?: string } }) => Promise<Response>): void;
};

const env = (name: string) => Deno.env.get(name)?.trim() || undefined;
const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const supabaseUrl = env('SUPABASE_URL')!;
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = supabaseAdmin(supabaseUrl, serviceKey);
const claudeKey = env('ANTHROPIC_API_KEY');
const claude = claudeKey ? makeClaudeClient(claudeKey) : null;
const geminiKey = env('GEMINI_API_KEY');
const geminiKeys = list(env('GEMINI_API_KEYS'));
const aiRpm = Number(env('AI_RPM') || 0);
const aiBurst = Number(env('AI_BURST') || 0);
const webhookAuth = env('REVENUECAT_WEBHOOK_AUTH');

const handler = createHandler({
  config: {
    model: env('MODEL') || 'claude-opus-5-5',
    corsOrigins: list(env('CORS_ORIGINS')),
    // Supabase Edge Functions istek govdesini 20 MB ile sinirlar.
    maxBodyBytes: 19 * 1024 * 1024,
    perMinute: Number(env('RATE_PER_MINUTE') || 30),
    analyzePerDay: Number(env('ANALYZE_PER_DAY') || 600),
    answerPerDay: Number(env('ANSWER_PER_DAY') || 300),
    freeAnalyzePerDay: Number(env('FREE_ANALYZE_PER_DAY') || 120),
    freeAnswerPerDay: Number(env('FREE_ANSWER_PER_DAY') || 40),
    countryHeader: env('COUNTRY_HEADER'),
    ipPerMinute: 120,
    webhookAuth: webhookAuth && webhookAuth.length >= 24 ? webhookAuth : undefined,
    allowSandbox: env('ALLOW_SANDBOX') === '1',
    entitlementId: env('REVENUECAT_ENTITLEMENT') || 'pro',
    requireEntitlement: true,
    // Hesap uygulamadan ya da API'den silinmez; silme talep formuyla istenir.
    allowSelfDelete: false,
    // Misafir denemesi: 3 soru, 25 okuma; butun misafirler icin gunde en fazla 2000 istek.
    guestAnswers: Number(env('GUEST_ANSWERS') || 3),
    guestReads: Number(env('GUEST_READS') || 25),
    guestDailyTotal: Number(env('GUEST_DAILY_TOTAL') || 2000),
    trustProxy: true,
  },
  verify: createSupabaseVerifier({ supabaseUrl, allowGuests: true }),
  ai: claude
    ? {
        analyze: (input) => analyzeWithClaude(claude, input),
        answer: (input) => answerWithClaude(claude, input),
      }
    : undefined,
  freeAi:
    geminiKey || geminiKeys.length
      ? geminiFreeAi({ apiKey: geminiKey, apiKeys: geminiKeys, models: list(env('GEMINI_MODELS')), freeTier: env('GEMINI_FREE_TIER') !== '0' })
      : undefined,
  // Butun Edge Function kopyalari ayni kovayi (veritabani) kullanir.
  aiGate:
    aiRpm > 0
      ? createAiGate({
          rpm: aiRpm,
          burst: aiBurst > 0 ? aiBurst : undefined,
          store: dbBucket(supabaseUrl, serviceKey),
          onError: (e) => console.log(JSON.stringify({ level: 'warn', where: 'ai_gate', error: e instanceof Error ? e.message : 'unknown' })),
        })
      : undefined,
  profiles: admin,
  admin,
  // Doviz kurlari TCMB'den (yedek: Avrupa Merkez Bankasi) o an cekilir.
  liveData: liveDataSource(undefined, undefined, { tavilyKey: env('TAVILY_API_KEY') }),
  usage: usageCounter(supabaseUrl, serviceKey),
  guestUsage: guestCounter(supabaseUrl, serviceKey),
  revenuecat: env('REVENUECAT_SECRET_KEY') ? revenueCat(env('REVENUECAT_SECRET_KEY')!) : undefined,
  log: (line) => console.log(JSON.stringify(line)),
});

/** Deno istegini, isleyicinin bekledigi Node istegine benzetir. */
function toNodeRequest(req: Request, ip: string): IncomingMessage {
  const url = new URL(req.url);
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => (headers[k] = v));
  const body = req.body;
  return {
    method: req.method,
    url: stripPrefix(url.pathname) + url.search,
    headers,
    socket: { remoteAddress: ip },
    async *[Symbol.asyncIterator]() {
      if (!body) return;
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        yield Buffer.from(value);
      }
    },
    resume() {
      if (body && !body.locked) void body.cancel().catch(() => {});
    },
  } as unknown as IncomingMessage;
}

/**
 * Isleyicinin yazdigi yaniti Deno yanitina cevirir. Yanit, baslik yazildigi anda
 * (writeHead) bir AKIS govdesiyle hazir olur; sonraki write() cagrilari govdeye
 * eklenir, end() akisi kapatir. Tamponlanan (buffered) yanitlarda writeHead ve
 * end ayni anda calistigi icin davranis eskisiyle aynidir (tek parca govde);
 * SSE yanitlarinda ise parcalar geldikce istemciye akar.
 */
function collectResponse(): { res: ServerResponse; done: Promise<Response> } {
  let status = 200;
  const headers = new Headers();
  let resolveHead!: (r: Response) => void;
  const done = new Promise<Response>((r) => (resolveHead = r));
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let headsent = false;
  let closed = false;

  const openHead = () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
      cancel() {
        closed = true;
      },
    });
    resolveHead(new Response(status === 204 ? null : body, { status, headers }));
  };
  const enqueue = (s: string) => {
    if (controller && !closed) {
      try {
        controller.enqueue(encoder.encode(s));
      } catch {
        /* akis kapandi */
      }
    }
  };

  const res = {
    headersSent: false,
    setHeader(k: string, v: string | number) {
      if (!headsent) headers.set(k, String(v));
    },
    writeHead(s: number, h?: Record<string, string>) {
      if (headsent) return this;
      status = s;
      for (const [k, v] of Object.entries(h ?? {})) headers.set(k, String(v));
      headsent = true;
      this.headersSent = true;
      openHead();
      return this;
    },
    write(chunk: string) {
      if (!headsent) this.writeHead(status);
      enqueue(String(chunk));
      return true;
    },
    end(body?: string) {
      if (!headsent) this.writeHead(status);
      if (body !== undefined && body !== null && status !== 204) enqueue(String(body));
      if (controller && !closed) {
        try {
          controller.close();
        } catch {
          /* zaten kapali */
        }
        closed = true;
      }
    },
  };
  return { res: res as unknown as ServerResponse, done };
}

const serverError = () =>
  new Response(JSON.stringify({ error: 'Sunucu hatası.' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });

Deno.serve((req, info) => {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || info?.remoteAddr?.hostname || 'unknown';
  const { res, done } = collectResponse();
  // Isleyici bir baslik yazar yazmaz (writeHead) 'done' cozulur ve govde akmaya
  // baslar; isleyici akisa yazmayi arka planda surdurur. Hic baslik yazmadan
  // biterse (beklenmez) 500 donulur.
  const finished = handler(toNodeRequest(req, ip), res).then(serverError, serverError);
  return Promise.race([done, finished]);
});
