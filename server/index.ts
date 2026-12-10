/**
 * Hatt sunucusu.
 *
 * Uygulamayi herkese actiginizda yapay zeka anahtari, Supabase yonetici
 * anahtari ve RevenueCat gizli anahtari yalnizca BURADA durur.
 *
 * Calistirma:  npm run server
 *
 * Ortam degiskenleri (zorunlu olanlar *):
 *   ANTHROPIC_API_KEY*        Claude API anahtari
 *   SUPABASE_URL              https://<proje>.supabase.co  (hesap modu)
 *   SUPABASE_SERVICE_ROLE_KEY Supabase yonetici anahtari (hesap modu)
 *   SUPABASE_JWT_SECRET       Yalnizca eski (HS256) Supabase projeleri icin
 *   REVENUECAT_SECRET_KEY     RevenueCat gizli API anahtari (abonelik)
 *   REVENUECAT_WEBHOOK_AUTH   RevenueCat webhook "Authorization" degeri (ornegin "Bearer uzun-rastgele")
 *   REVENUECAT_ENTITLEMENT    Varsayilan: pro
 *   ALLOW_SANDBOX             1 ise test (sandbox) satin almalari da gecerli sayilir
 *   APP_TOKENS                Kisisel mod: virgulle ayrilmis erisim belirtecleri (Supabase yoksa)
 *   CORS_ORIGINS              Web surumu icin izinli kaynaklar (virgulle)
 *   TRUST_PROXY               1 ise X-Forwarded-For'daki ilk IP kullanilir (yalnizca guvenilir vekil arkasinda)
 *   PORT, MODEL, RATE_PER_MINUTE, ANALYZE_PER_DAY, ANSWER_PER_DAY
 *
 * Ucretsiz plan (Google Gemini):
 *   GEMINI_API_KEY            Google AI Studio anahtari (yoksa ucretsiz plan okuma yapamaz)
 *   GEMINI_MODELS             Izinli modeller (virgulle); bos ise anahtarin eristigi Flash modelleri
 *   GEMINI_FREE_TIER          1 (varsayilan): Google'in ucretsiz katmani; AEA/CH/UK kullanicilari reddedilir
 *   COUNTRY_HEADER            Ulke kodunu tasiyan baslik (ornegin cf-ipcountry); bolge kisiti icin
 *   FREE_ANALYZE_PER_DAY, FREE_ANSWER_PER_DAY   Ucretsiz plan gunluk sinirlari (varsayilan 120 / 40)
 *   GEMINI_API_KEYS           Yedek anahtarlar (virgulle), ayri ve faturali projelerden
 *   AI_RPM, AI_BURST          Google'a dakikadaki istek siniri ve patlama payi (bkz. aiGate.ts).
 *                             Bu tek kopyali sunucuda kova bellekte tutulur.
 */
import { createServer } from 'node:http';

import { analyzeWithClaude, answerWithClaude, makeClaudeClient } from '../src/ai/claude';
import { createAiGate, memoryBucket } from './aiGate';
import { createHandler } from './app';
import { createStaticTokenVerifier, createSupabaseVerifier } from './auth';
import { liveDataSource } from './liveData';
import { geminiFreeAi } from './freeAi';
import { revenueCat, supabaseAdmin } from './supabase';

const env = process.env;
const fail = (msg: string): never => {
  console.error(`Baslatilamadi: ${msg}`);
  process.exit(1);
};

if (!env.ANTHROPIC_API_KEY) fail('ANTHROPIC_API_KEY tanimli degil.');
const accountMode = !!env.SUPABASE_URL;
if (accountMode && !env.SUPABASE_SERVICE_ROLE_KEY) fail('SUPABASE_SERVICE_ROLE_KEY tanimli degil.');
if (accountMode && !/^https:\/\//.test(env.SUPABASE_URL!)) fail('SUPABASE_URL https ile baslamali.');
const tokens = (env.APP_TOKENS ?? '').split(',').map((t) => t.trim()).filter(Boolean);
if (!accountMode && tokens.length === 0) fail('Ne SUPABASE_URL ne APP_TOKENS tanimli; sunucu kimliksiz calismaz.');
if (tokens.some((t) => t.length < 24)) fail('APP_TOKENS icindeki her belirtec en az 24 karakter olmali.');
if (env.REVENUECAT_WEBHOOK_AUTH && env.REVENUECAT_WEBHOOK_AUTH.length < 24) fail('REVENUECAT_WEBHOOK_AUTH en az 24 karakter olmali.');

const client = makeClaudeClient(env.ANTHROPIC_API_KEY!);
const admin = accountMode ? supabaseAdmin(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!) : undefined;

const handler = createHandler({
  config: {
    model: env.MODEL || 'claude-opus-5-5',
    corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    maxBodyBytes: 26 * 1024 * 1024,
    perMinute: Number(env.RATE_PER_MINUTE || 30),
    analyzePerDay: Number(env.ANALYZE_PER_DAY || 600),
    answerPerDay: Number(env.ANSWER_PER_DAY || 300),
    freeAnalyzePerDay: Number(env.FREE_ANALYZE_PER_DAY || 120),
    freeAnswerPerDay: Number(env.FREE_ANSWER_PER_DAY || 40),
    countryHeader: env.COUNTRY_HEADER || undefined,
    ipPerMinute: 120,
    webhookAuth: env.REVENUECAT_WEBHOOK_AUTH,
    allowSandbox: env.ALLOW_SANDBOX === '1',
    entitlementId: env.REVENUECAT_ENTITLEMENT || 'pro',
    requireEntitlement: accountMode,
    trustProxy: env.TRUST_PROXY === '1',
  },
  verify: accountMode
    ? createSupabaseVerifier({ supabaseUrl: env.SUPABASE_URL!, jwtSecret: env.SUPABASE_JWT_SECRET || undefined })
    : createStaticTokenVerifier(tokens),
  ai: {
    analyze: (input) => analyzeWithClaude(client, input),
    answer: (input) => answerWithClaude(client, input),
  },
  freeAi:
    env.GEMINI_API_KEY || env.GEMINI_API_KEYS
      ? geminiFreeAi({
          apiKey: env.GEMINI_API_KEY,
          apiKeys: (env.GEMINI_API_KEYS ?? '').split(','),
          models: (env.GEMINI_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean),
          freeTier: env.GEMINI_FREE_TIER !== '0',
        })
      : undefined,
  aiGate: Number(env.AI_RPM) > 0 ? createAiGate({ rpm: Number(env.AI_RPM), burst: Number(env.AI_BURST) || undefined, store: memoryBucket() }) : undefined,
  profiles: admin,
  liveData: liveDataSource(undefined, undefined, { tavilyKey: env.TAVILY_API_KEY || undefined }),
  admin,
  revenuecat: env.REVENUECAT_SECRET_KEY ? revenueCat(env.REVENUECAT_SECRET_KEY) : undefined,
  log: (line) => console.log(JSON.stringify(line)),
});

const server = createServer((req, res) => void handler(req, res));
// Yavas istemci saldirilarina karsi zaman asimlari
server.headersTimeout = 15_000;
server.requestTimeout = 60_000;
server.keepAliveTimeout = 5_000;
const PORT = Number(env.PORT || 8787);
server.listen(PORT, () => {
  console.log(`Hatt sunucusu ${PORT} portunda (${accountMode ? 'hesap modu' : 'kisisel mod'}).`);
  if (accountMode && !env.REVENUECAT_SECRET_KEY) console.log('UYARI: REVENUECAT_SECRET_KEY yok; sadece deneme suresi gecerli.');
});
