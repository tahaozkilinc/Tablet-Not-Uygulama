/**
 * Sunucu guvenlik testleri. Gercek HTTP sunucusu acilir; yapay zeka, veritabani
 * ve RevenueCat sahte nesnelerle degistirilir. Saldiri senaryolari:
 * sahte / suresi dolmus / imzasiz / algoritma karistirmali belirtecler,
 * odeme atlatma, girdi sisirme, SSRF, hiz siniri, webhook sahteciligi,
 * baskasinin hesabini silme, CORS ve hata ayrintisi sizintisi.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AiError } from '@/ai/claude';
import type { AnalysisResult } from '@/ai/schema';

import { createHandler, type Deps, type ServerConfig } from '../server/app';
import { createStaticTokenVerifier, createSupabaseVerifier } from '../server/auth';
import { stripPrefix } from '../server/edgePath';
import { geminiFreeAi } from '../server/freeAi';
import { computeEntitlement, proStatusFrom } from '../server/billing';
import { isPublicHttpsUrl } from '../server/validate';

const SUPA = 'https://abcd.supabase.co';
const ISS = `${SUPA}/auth/v1`;
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const HOOK = 'Bearer webhook-gizli-anahtar-uzun-0123456789';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let otherKeys: Awaited<ReturnType<typeof generateKeyPair>>;

async function token(claims: Partial<JWTPayload> & Record<string, unknown> = {}, opts: { key?: CryptoKey; exp?: string | number; iss?: string; aud?: string } = {}) {
  return new SignJWT({ role: 'authenticated', email: 'ali@example.com', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject((claims.sub as string) ?? A)
    .setIssuer(opts.iss ?? ISS)
    .setAudience(opts.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? keys.privateKey);
}

function b64url(obj: object) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

const analysis: AnalysisResult = { title: 't', text: 'x', summary: 's', items: [], uncertain: [], newTerms: [], topics: [] };

const analyzeBody = (images = [PNG]) => ({
  pageImages: images,
  personal: { profile: { name: '', role: '', about: '' }, glossary: [], corrections: '', calibrationSheet: null },
  now: '29 Kasım 2026',
  meeting: null,
  previousText: null,
  model: 'pahali-model-istegi',
});

const answerBody = (mcpUrl?: string) => ({
  question: 'KDV ne demek?',
  kind: 'question',
  noteText: '',
  noteTitle: 'Not',
  now: 'x',
  webSearch: true,
  profile: { name: '', role: '', about: '' },
  mcpServers: mcpUrl ? [{ name: 'deneme', url: mcpUrl }] : [],
});

// ---------------------------------------------------------------- test ortami

let server: Server;
let base = '';
let calls: { analyze: unknown[]; answer: unknown[]; freeAnalyze: unknown[]; freeAnswer: unknown[]; deleted: string[]; refreshed: string[]; setPro: [string, unknown][] };
let freeEnabled = true;
let profiles: Map<string, { trial_ends_at: string | null; pro_expires_at: string | null }>;
let logs: Record<string, unknown>[];
let aiFails: Error | null;
let clock: number;
let cfg: ServerConfig;

function baseConfig(): ServerConfig {
  return {
    model: 'claude-opus-5-5',
    corsOrigins: ['https://app.hatt.example'],
    maxBodyBytes: 200_000,
    perMinute: 1000,
    analyzePerDay: 1000,
    answerPerDay: 1000,
    freeAnalyzePerDay: 1000,
    freeAnswerPerDay: 1000,
    ipPerMinute: 1000,
    webhookAuth: HOOK,
    allowSandbox: false,
    entitlementId: 'pro',
    requireEntitlement: true,
    trustProxy: false,
  };
}

async function start(overrides: Partial<ServerConfig> = {}, extra: Partial<Deps> = {}, opts: { allowGuests?: boolean } = {}) {
  cfg = { ...baseConfig(), ...overrides };
  const jwk = await exportJWK(keys.publicKey);
  const deps: Deps = {
    config: cfg,
    verify: createSupabaseVerifier({
      supabaseUrl: SUPA,
      jwks: await import('jose').then((j) => j.importJWK({ ...jwk, alg: 'ES256' }, 'ES256')),
      allowGuests: opts.allowGuests,
    }),
    ai: {
      analyze: async (input) => {
        if (aiFails) throw aiFails;
        calls.analyze.push(input);
        return analysis;
      },
      answer: async (input) => {
        if (aiFails) throw aiFails;
        calls.answer.push(input);
        return { answer: 'cevap', sources: [] };
      },
    },
    // Ucretsiz plan: gercek model secim mantigi, sahte Gemini cagrisi.
    freeAi: freeEnabled
      ? {
          ...geminiFreeAi({ apiKey: 'AIza-test', models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], freeTier: true }),
          analyze: async (input) => {
            calls.freeAnalyze.push(input);
            return analysis;
          },
          answer: async (input) => {
            calls.freeAnswer.push(input);
            return { answer: 'ucretsiz cevap', sources: [] };
          },
        }
      : undefined,
    profiles: {
      get: async (uid) => profiles.get(uid) ?? null,
      setPro: async (uid, s) => {
        calls.setPro.push([uid, s]);
        const p = profiles.get(uid);
        if (p) p.pro_expires_at = s.expiresAt;
      },
    },
    revenuecat: {
      subscriber: async (uid) => {
        calls.refreshed.push(uid);
        return { subscriber: { entitlements: { pro: { expires_date: new Date(clock + 30 * 86_400_000).toISOString(), product_identifier: 'hatt_pro_aylik' } }, subscriptions: { hatt_pro_aylik: { store: 'app_store', is_sandbox: false } } } };
      },
    },
    admin: { deleteUser: async (uid) => void calls.deleted.push(uid) },
    now: () => clock,
    log: (l) => logs.push(l),
    ...extra,
  };
  const handler = createHandler(deps);
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function stop() {
  await new Promise<void>((r) => server.close(() => r()));
}

function req(path: string, init: { method?: string; token?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}) {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  let body: string | undefined = init.raw;
  if (init.body !== undefined) {
    body = JSON.stringify(init.body);
    headers['Content-Type'] ??= 'application/json';
  }
  return fetch(base + path, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body });
}

beforeAll(async () => {
  keys = await generateKeyPair('ES256', { extractable: true });
  otherKeys = await generateKeyPair('ES256', { extractable: true });
});

beforeEach(async () => {
  clock = Date.UTC(2026, 10, 29, 10);
  calls = { analyze: [], answer: [], freeAnalyze: [], freeAnswer: [], deleted: [], refreshed: [], setPro: [] };
  freeEnabled = true;
  // A: Pro abone. B: ucretsiz plan.
  profiles = new Map([
    [A, { trial_ends_at: null, pro_expires_at: new Date(clock + 10 * 86_400_000).toISOString() }],
    [B, { trial_ends_at: new Date(clock - 86_400_000).toISOString(), pro_expires_at: null }],
  ]);
  logs = [];
  aiFails = null;
  await start();
});

afterEach(stop);

// ---------------------------------------------------------------- testler

describe('guvenlik basliklari', () => {
  it('her yanitta sertlestirilmis basliklar var', async () => {
    const r = await req('/health');
    expect(r.status).toBe(200);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(r.headers.get('strict-transport-security')).toContain('max-age=');
    expect(r.headers.get('x-request-id')).toMatch(/^[0-9a-f]{12}$/);
    expect(r.headers.get('x-powered-by')).toBeNull();
  });
});

describe('kimlik dogrulama', () => {
  it('belirtec yoksa 401', async () => {
    expect((await req('/v1/me')).status).toBe(401);
  });
  it('bozuk baslik 401', async () => {
    expect((await req('/v1/me', { headers: { Authorization: 'Basic abc' } })).status).toBe(401);
    expect((await req('/v1/me', { headers: { Authorization: 'Bearer' } })).status).toBe(401);
    expect((await req('/v1/me', { token: 'a.b.c' })).status).toBe(401);
  });
  it('baska anahtarla imzalanmis belirtec 401', async () => {
    expect((await req('/v1/me', { token: await token({}, { key: otherKeys.privateKey }) })).status).toBe(401);
  });
  it('suresi dolmus belirtec 401', async () => {
    const t = await token({}, { exp: Math.floor(Date.now() / 1000) - 3600 });
    expect((await req('/v1/me', { token: t })).status).toBe(401);
  });
  it('yanlis yayinci ya da hedef kitle 401', async () => {
    expect((await req('/v1/me', { token: await token({}, { iss: 'https://kotu.example/auth/v1' }) })).status).toBe(401);
    expect((await req('/v1/me', { token: await token({}, { aud: 'service' }) })).status).toBe(401);
  });
  it('imzasiz ("alg: none") belirtec 401', async () => {
    const now = Math.floor(Date.now() / 1000);
    const t = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: A, role: 'authenticated', iss: ISS, aud: 'authenticated', exp: now + 3600 })}.`;
    expect((await req('/v1/me', { token: t })).status).toBe(401);
  });
  it('algoritma karistirma saldirisi (acik anahtarla HS256) 401', async () => {
    const jwk = await exportJWK(keys.publicKey);
    const secret = new TextEncoder().encode(JSON.stringify(jwk));
    const t = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(A)
      .setIssuer(ISS)
      .setAudience('authenticated')
      .setExpirationTime('1h')
      .sign(secret);
    expect((await req('/v1/me', { token: t })).status).toBe(401);
  });
  it('anon ve service_role belirtecleri kullanici yerine gecmez', async () => {
    expect((await req('/v1/me', { token: await token({ role: 'anon' }) })).status).toBe(401);
    expect((await req('/v1/me', { token: await token({ role: 'service_role' }) })).status).toBe(401);
  });
  it('anonim (misafir) oturum ve UUID olmayan kimlik 401', async () => {
    expect((await req('/v1/me', { token: await token({ is_anonymous: true }) })).status).toBe(401);
    expect((await req('/v1/me', { token: await token({ sub: "1' or '1'='1" }) })).status).toBe(401);
  });
  it('gecerli belirtecle hesap durumu doner', async () => {
    const r = await req('/v1/me', { token: await token() });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ plan: 'pro', daysLeft: 10, ads: false });
    expect(await (await req('/v1/me', { token: await token({ sub: B }) })).json()).toMatchObject({ plan: 'free', ads: true });
  });
});

describe('planlar: ucretsiz (Gemini) ve Pro (Claude)', () => {
  it('Pro kullanici Claude ile okur; model istemciden secilemez', async () => {
    const r = await req('/v1/analyze', { token: await token(), body: analyzeBody() });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ readBy: 'Claude Opus 5.5' });
    expect((calls.analyze[0] as { model: string }).model).toBe('claude-opus-5-5');
    expect(calls.freeAnalyze).toHaveLength(0);
  });
  it('ucretsiz kullanici engellenmez; Gemini ile okur, Claude hic cagrilmaz', async () => {
    const t = await token({ sub: B });
    const r = await req('/v1/analyze', { token: t, body: analyzeBody() });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ readBy: 'Gemini 3.8 Flash · ücretsiz' });
    const a = await req('/v1/answer', { token: t, body: answerBody() });
    expect(await a.json()).toMatchObject({ answer: 'ucretsiz cevap', answeredBy: 'Gemini 3.8 Flash · ücretsiz' });
    expect(calls.analyze).toHaveLength(0);
    expect(calls.answer).toHaveLength(0);
    expect(calls.freeAnalyze).toHaveLength(1);
  });
  it('ucretsiz kullanici izinli listeden model secebilir; ucretli model isteyemez', async () => {
    const t = await token({ sub: B });
    await req('/v1/analyze', { token: t, body: { ...analyzeBody(), model: 'gemini-3.5-flash-lite' } });
    await req('/v1/analyze', { token: t, body: { ...analyzeBody(), model: 'claude-opus-5-5' } });
    expect(calls.freeAnalyze.map((c) => (c as { model: string }).model)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    expect(calls.analyze).toHaveLength(0);
  });
  it('istemcinin "ben aboneyim" demesi ise yaramaz (durum yalnizca sunucuda)', async () => {
    const t = await token({ sub: B, plan: 'pro', pro_expires_at: '2099-01-01' });
    const r = await req('/v1/analyze', { token: t, body: { ...analyzeBody(), plan: 'pro' } });
    expect(await r.json()).toMatchObject({ readBy: expect.stringContaining('ücretsiz') });
    expect(calls.analyze).toHaveLength(0);
  });
  it('abonelik yenilenince (RevenueCat dogrulamasi) Pro modeline gecilir', async () => {
    const t = await token({ sub: B });
    const r = await req('/v1/subscription/refresh', { token: t, method: 'POST', body: {} });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ plan: 'pro', ads: false });
    expect(calls.refreshed).toEqual([B]);
    expect(await (await req('/v1/analyze', { token: t, body: analyzeBody() })).json()).toMatchObject({ readBy: 'Claude Opus 5.5' });
  });
  it('model listesi plana gore', async () => {
    const free = await (await req('/v1/models', { token: await token({ sub: B }) })).json();
    expect(free).toMatchObject({ plan: 'free', freeTier: true });
    expect(free.models.map((m: { id: string }) => m.id)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    const pro = await (await req('/v1/models', { token: await token() })).json();
    expect(pro).toMatchObject({ plan: 'pro', models: [{ id: 'claude-opus-5-5', label: 'Claude Opus 5.5' }] });
  });
  it('ucretsiz katman AEA / Isvicre / Birlesik Krallik kullanicilarina sunulmaz (Google kurali)', async () => {
    await stop();
    await start({ countryHeader: 'cf-ipcountry' });
    const t = await token({ sub: B });
    const de = await req('/v1/analyze', { token: t, body: analyzeBody(), headers: { 'cf-ipcountry': 'DE' } });
    expect(de.status).toBe(402);
    expect(await de.json()).toMatchObject({ code: 'region' });
    expect((await req('/v1/analyze', { token: t, body: analyzeBody(), headers: { 'cf-ipcountry': 'TR' } })).status).toBe(200);
    // Pro kullanici her yerden kullanabilir.
    expect((await req('/v1/analyze', { token: await token(), body: analyzeBody(), headers: { 'cf-ipcountry': 'GB' } })).status).toBe(200);
    expect(calls.freeAnalyze).toHaveLength(1);
  });
  it('ucretsiz plan gunluk siniri Pro sinirindan ayridir', async () => {
    await stop();
    await start({ freeAnalyzePerDay: 2 });
    const t = await token({ sub: B });
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await req('/v1/analyze', { token: t, body: analyzeBody() })).status);
    expect(codes).toEqual([200, 200, 429]);
    expect((await req('/v1/analyze', { token: await token(), body: analyzeBody() })).status).toBe(200);
  });
  it('ucretsiz model yapilandirilmamissa ucretsiz kullanici 503 alir, Claude cagrilmaz', async () => {
    await stop();
    freeEnabled = false;
    await start();
    expect((await req('/v1/analyze', { token: await token({ sub: B }), body: analyzeBody() })).status).toBe(503);
    expect(calls.analyze).toHaveLength(0);
  });
});

describe('Edge Function surumu', () => {
  it('Claude anahtari yoksa Pro kullanici da Gemini ile okur (hata vermez)', async () => {
    await stop();
    await start({}, { ai: undefined });
    const r = await req('/v1/analyze', { token: await token({ sub: A }), body: analyzeBody() });
    expect(r.status).toBe(200);
    expect(calls.freeAnalyze).toHaveLength(1);
    expect(calls.analyze).toHaveLength(0);
  });
  it('gunluk sinir kalici sayactan (veritabani) gelir', async () => {
    const seen: [string, string, number][] = [];
    let allow = true;
    await stop();
    await start({ freeAnalyzePerDay: 7 }, { usage: async (uid, kind, limit) => (seen.push([uid, kind, limit]), allow) });
    const t = await token({ sub: B });
    expect((await req('/v1/analyze', { token: t, body: analyzeBody() })).status).toBe(200);
    allow = false;
    const r = await req('/v1/analyze', { token: t, body: analyzeBody() });
    expect(r.status).toBe(429);
    expect(((await r.json()) as { code: string }).code).toBe('daily_limit');
    expect(seen[0]).toEqual([B, 'analyze', 7]);
    expect(calls.freeAnalyze).toHaveLength(1);
  });
  it('fonksiyon adres oneki atilir', () => {
    expect(stripPrefix('/hatt-api/v1/analyze')).toBe('/v1/analyze');
    expect(stripPrefix('/functions/v1/hatt-api/health')).toBe('/health');
    expect(stripPrefix('/hatt-api')).toBe('/');
    expect(stripPrefix('/hatt-apix/v1/me')).toBe('/hatt-apix/v1/me');
  });
});

describe('misafir denemesi', () => {
  const G = '33333333-3333-4333-8333-333333333333';
  const guestToken = () => token({ sub: G, is_anonymous: true, email: undefined });

  it('misafir oturumu varsayilan olarak reddedilir', async () => {
    expect((await req('/v1/answer', { token: await guestToken(), body: answerBody() })).status).toBe(401);
  });

  it('misafir 3 soru sorabilir; sonra uye olmasi istenir, Claude hic cagrilmaz', async () => {
    await stop();
    await start({ guestAnswers: 3 }, {}, { allowGuests: true });
    const t = await guestToken();
    for (let i = 0; i < 3; i++) expect((await req('/v1/answer', { token: t, body: answerBody() })).status).toBe(200);
    const r = await req('/v1/answer', { token: t, body: answerBody() });
    expect(r.status).toBe(402);
    expect(((await r.json()) as { code: string }).code).toBe('guest_limit');
    expect(calls.freeAnswer).toHaveLength(3);
    expect(calls.answer).toHaveLength(0);
  });

  it('basarisiz istek misafirin hakkini harcamaz', async () => {
    const seen: [string, number][] = [];
    await stop();
    await start({}, { guestUsage: async (_u, kind, _l, _g, delta = 1) => (seen.push([kind, delta]), 'ok'), freeAi: undefined }, { allowGuests: true });
    const r = await req('/v1/answer', { token: await guestToken(), body: answerBody() });
    expect(r.status).toBe(503);
    expect(seen).toEqual([]);
  });

  it('yapay zeka hatasinda hak geri verilir', async () => {
    const seen: [string, number][] = [];
    // Ucretsiz model hata verirse:
    await stop();
    await start(
      {},
      {
        guestUsage: async (_u, kind, _l, _g, delta = 1) => (seen.push([kind, delta]), 'ok'),
        freeAi: {
          ...geminiFreeAi({ apiKey: 'AIza-test', models: ['gemini-3.8-flash'], freeTier: true }),
          answer: async () => {
            throw new AiError('yogun', 'rate');
          },
        },
      },
      { allowGuests: true },
    );
    const r = await req('/v1/answer', { token: await guestToken(), body: answerBody() });
    expect(r.status).toBe(503);
    expect(seen).toEqual([
      ['answer', 1],
      ['answer', -1],
    ]);
  });

  it('gunluk misafir tavani doldugunda anlasilir hata', async () => {
    await stop();
    await start({}, { guestUsage: async () => 'global_limit' }, { allowGuests: true });
    const r = await req('/v1/answer', { token: await guestToken(), body: answerBody() });
    expect(r.status).toBe(429);
    expect(((await r.json()) as { code: string }).code).toBe('guest_busy');
  });

  it('misafir hesap ve abonelik islemleri yapamaz', async () => {
    await stop();
    await start({}, {}, { allowGuests: true });
    const t = await guestToken();
    expect((await req('/v1/subscription/refresh', { token: t, body: {} })).status).toBe(403);
    expect((await req('/v1/account', { method: 'DELETE', token: t })).status).toBe(403);
    expect(calls.deleted).toEqual([]);
  });
});

describe('hesap silme kapali (Edge Function ayari)', () => {
  it('allowSelfDelete=false iken kullanici hesabini silemez', async () => {
    await stop();
    await start({ allowSelfDelete: false });
    const r = await req('/v1/account', { method: 'DELETE', token: await token({ sub: B }) });
    expect(r.status).toBe(403);
    expect(calls.deleted).toEqual([]);
  });
});

describe('girdi dogrulama', () => {
  it('JSON olmayan icerik 415', async () => {
    const r = await req('/v1/analyze', { token: await token(), raw: 'x', headers: { 'Content-Type': 'text/plain' }, method: 'POST' });
    expect(r.status).toBe(415);
  });
  it('bozuk JSON 400', async () => {
    const r = await req('/v1/analyze', { token: await token(), raw: '{"a":', headers: { 'Content-Type': 'application/json' }, method: 'POST' });
    expect(r.status).toBe(400);
  });
  it('cok fazla gorsel, base64 olmayan gorsel ve eksik alan 400', async () => {
    const t = await token();
    expect((await req('/v1/analyze', { token: t, body: analyzeBody(Array(9).fill(PNG)) })).status).toBe(400);
    expect((await req('/v1/analyze', { token: t, body: analyzeBody(['<script>alert(1)</script>xxxxxxxx']) })).status).toBe(400);
    expect((await req('/v1/analyze', { token: t, body: { pageImages: [PNG] } })).status).toBe(400);
    expect(calls.analyze).toHaveLength(0);
  });
  it('sinir ustu govde 413', async () => {
    const big = 'A'.repeat(250_000);
    const r = await req('/v1/analyze', { token: await token(), body: analyzeBody([big]) });
    expect(r.status).toBe(413);
  });
  it('MCP adresi ic aga ya da sifresiz baglantiya yonlendirilemez (SSRF)', async () => {
    const t = await token();
    for (const u of ['http://mcp.example.com', 'https://localhost/mcp', 'https://127.0.0.1/mcp', 'https://10.0.0.5/mcp', 'https://169.254.169.254/latest', 'https://192.168.1.1', 'https://[::1]/mcp', 'https://user:pw@mcp.example.com', 'javascript:alert(1)']) {
      expect((await req('/v1/answer', { token: t, body: answerBody(u) })).status, u).toBe(400);
    }
    expect((await req('/v1/answer', { token: t, body: answerBody('https://mcp.example.com/mcp') })).status).toBe(200);
  });
});

describe('hiz siniri', () => {
  it('dakikalik sinir asilinca 429', async () => {
    await stop();
    await start({ perMinute: 3 });
    const t = await token();
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await req('/v1/me', { token: t })).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });
  it('gunluk okuma tavani', async () => {
    await stop();
    await start({ analyzePerDay: 2 });
    const t = await token();
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await req('/v1/analyze', { token: t, body: analyzeBody() })).status);
    expect(codes).toEqual([200, 200, 429]);
  });
});

describe('RevenueCat webhook', () => {
  const event = (extra: Record<string, unknown> = {}) => ({ event: { type: 'INITIAL_PURCHASE', environment: 'PRODUCTION', app_user_id: B, ...extra } });

  it('gizli anahtar yoksa ya da yanlissa 401, hicbir sey degismez', async () => {
    expect((await req('/v1/webhooks/revenuecat', { body: event() })).status).toBe(401);
    expect((await req('/v1/webhooks/revenuecat', { body: event(), headers: { Authorization: 'Bearer yanlis' } })).status).toBe(401);
    expect(calls.refreshed).toHaveLength(0);
  });
  it('dogru anahtarla gelen olayda durum RevenueCat\'ten yeniden sorulur', async () => {
    const r = await req('/v1/webhooks/revenuecat', { body: event(), headers: { Authorization: HOOK } });
    expect(r.status).toBe(200);
    expect(calls.refreshed).toEqual([B]);
    expect(profiles.get(B)!.pro_expires_at).not.toBeNull();
  });
  it('olaydaki bitis tarihine guvenilmez', async () => {
    await req('/v1/webhooks/revenuecat', { body: event({ expiration_at_ms: Date.UTC(2099, 0, 1) }), headers: { Authorization: HOOK } });
    expect(profiles.get(B)!.pro_expires_at!.startsWith('2026-12-29')).toBe(true);
  });
  it('test (sandbox) olaylari uretimde yok sayilir', async () => {
    const r = await req('/v1/webhooks/revenuecat', { body: event({ environment: 'SANDBOX' }), headers: { Authorization: HOOK } });
    expect(await r.json()).toMatchObject({ ignored: 'sandbox' });
    expect(calls.refreshed).toHaveLength(0);
  });
  it('gecersiz kimlikler islenmez, aktarimda iki taraf da yenilenir', async () => {
    let r = await req('/v1/webhooks/revenuecat', { body: event({ app_user_id: '../../admin' }), headers: { Authorization: HOOK } });
    expect(await r.json()).toMatchObject({ users: 0 });
    r = await req('/v1/webhooks/revenuecat', { body: event({ type: 'TRANSFER', app_user_id: undefined, transferred_from: [A], transferred_to: [B] }), headers: { Authorization: HOOK } });
    expect(calls.refreshed.sort()).toEqual([A, B].sort());
  });
});

describe('hesap silme', () => {
  it('yalnizca belirtecin sahibi silinir; govdedeki kimlik yok sayilir', async () => {
    const r = await req('/v1/account', { method: 'DELETE', token: await token(), body: { id: B } });
    expect(r.status).toBe(200);
    expect(calls.deleted).toEqual([A]);
  });
  it('belirtecsiz silme 401, yanlis yontem 405', async () => {
    expect((await req('/v1/account', { method: 'DELETE' })).status).toBe(401);
    expect((await req('/v1/account', { token: await token() })).status).toBe(405);
    expect(calls.deleted).toHaveLength(0);
  });
});

describe('CORS', () => {
  it('izinsiz kaynaga CORS basligi verilmez', async () => {
    const r = await req('/health', { headers: { Origin: 'https://kotu.example' } });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
  it('izinli kaynaga verilir, * kullanilmaz', async () => {
    const r = await req('/health', { headers: { Origin: 'https://app.hatt.example' } });
    expect(r.headers.get('access-control-allow-origin')).toBe('https://app.hatt.example');
    const p = await fetch(base + '/v1/analyze', { method: 'OPTIONS', headers: { Origin: 'https://app.hatt.example' } });
    expect(p.status).toBe(204);
  });
});

describe('hata sizintisi ve kayitlar', () => {
  it('ic hata ayrintisi istemciye gitmez', async () => {
    aiFails = new Error('postgres://admin:sifre@db.internal:5432 baglanti hatasi');
    const r = await req('/v1/analyze', { token: await token(), body: analyzeBody() });
    expect(r.status).toBe(500);
    const text = await r.text();
    expect(text).not.toContain('postgres');
    expect(text).not.toContain('sifre');
    expect(text).toContain('kayıt:');
  });
  it('yapay zeka reddi anlamli koda donusur', async () => {
    aiFails = new AiError('Bu sayfa güvenlik filtresine takıldı ve okunamadı.', 'refusal');
    expect((await req('/v1/analyze', { token: await token(), body: analyzeBody() })).status).toBe(422);
  });
  it('bilinmeyen yol 404, yanlis yontem 405', async () => {
    expect((await req('/v1/../../etc/passwd')).status).toBe(404);
    expect((await req('/v1/analyze', { token: await token() })).status).toBe(405);
  });
  it('kayitlarda belirtec, kullanici kimligi ya da not icerigi yok', async () => {
    const t = await token();
    await req('/v1/analyze', { token: t, body: analyzeBody() });
    const all = JSON.stringify(logs);
    expect(all).not.toContain(t);
    expect(all).not.toContain(A);
    expect(all).not.toContain(PNG);
  });
});

describe('yardimcilar', () => {
  it('kisisel mod belirteci sabit surede ve tam eslesmeyle karsilastirilir', async () => {
    const v = createStaticTokenVerifier(['dogru-belirtec-0123456789abcdef']);
    await expect(v('dogru-belirtec-0123456789abcdef')).resolves.toMatchObject({ email: null });
    await expect(v('dogru-belirtec-0123456789abcde')).rejects.toThrow();
    await expect(v('')).rejects.toThrow();
  });
  it('yetki hesaplama', () => {
    const now = Date.UTC(2026, 10, 29);
    expect(computeEntitlement(null, now)).toMatchObject({ plan: 'free', ads: true });
    expect(computeEntitlement({ trial_ends_at: new Date(now + 86_400_000).toISOString(), pro_expires_at: null }, now)).toMatchObject({ plan: 'free' });
    expect(computeEntitlement({ trial_ends_at: new Date(now - 1).toISOString(), pro_expires_at: new Date(now + 5 * 86_400_000).toISOString() }, now)).toMatchObject({ plan: 'pro', daysLeft: 5 });
  });
  it('RevenueCat yaniti: odeme sorunu ek suresi, test satin almasi ve omur boyu', () => {
    const sub = (ent: Record<string, unknown>, sandbox = false) => ({
      subscriber: { entitlements: { pro: { product_identifier: 'p', ...ent } }, subscriptions: { p: { store: 'play_store', is_sandbox: sandbox } } },
    });
    expect(proStatusFrom(sub({ expires_date: '2026-12-01T00:00:00Z', grace_period_expires_date: '2026-12-08T00:00:00Z' }), 'pro', false).expiresAt).toBe('2026-12-08T00:00:00.000Z');
    expect(proStatusFrom(sub({ expires_date: '2026-12-01T00:00:00Z' }, true), 'pro', false).expiresAt).toBeNull();
    expect(proStatusFrom(sub({ expires_date: '2026-12-01T00:00:00Z' }, true), 'pro', true).expiresAt).toBe('2026-12-01T00:00:00.000Z');
    expect(proStatusFrom(sub({ expires_date: null }), 'pro', false).expiresAt).toBe('9999-12-31T00:00:00.000Z');
    expect(proStatusFrom({ subscriber: { entitlements: {} } }, 'pro', false).expiresAt).toBeNull();
  });
  it('SSRF filtresi', () => {
    expect(isPublicHttpsUrl('https://mcp.perplexity.ai/mcp')).toBe(true);
    for (const u of ['http://a.com', 'https://localhost', 'https://foo.local', 'https://metadata.google.internal', 'https://172.20.0.1', 'https://100.64.1.1', 'https://[fd00::1]', 'https://0.0.0.0', 'ftp://a.com', 'nonsense']) {
      expect(isPublicHttpsUrl(u), u).toBe(false);
    }
  });
});

afterAll(() => {});

describe('yogunluk kapisi (10.000 es zamanli kullanici)', () => {
  const G = '44444444-4444-4444-8444-444444444444';
  const guestToken = () => token({ sub: G, is_anonymous: true, email: undefined });
  const closed = { take: async () => false };

  it('kapi doluysa okuma "yogun" (503) doner, ne zaman tekrar denenecegi soylenir, Gemini cagrilmaz', async () => {
    await stop();
    await start({}, { aiGate: closed });
    const r = await req('/v1/analyze', { token: await token({ sub: B }), body: analyzeBody() });
    expect(r.status).toBe(503);
    const body = (await r.json()) as { code: string; retryAfter: number; error: string };
    expect(body.code).toBe('busy');
    expect(body.retryAfter).toBeGreaterThanOrEqual(10);
    expect(body.retryAfter).toBeLessThanOrEqual(20);
    expect(Number(r.headers.get('retry-after'))).toBe(body.retryAfter);
    expect(body.error).toMatch(/otomatik/);
    expect(calls.freeAnalyze).toHaveLength(0);
  });

  it('Pro aboneler (Claude) kapiya takilmaz', async () => {
    await stop();
    await start({}, { aiGate: closed });
    expect((await req('/v1/analyze', { token: await token(), body: analyzeBody() })).status).toBe(200);
    expect(calls.analyze).toHaveLength(1);
  });

  it('sorular kisa bir sure bekler; jeton bosalirsa cevaplanir', async () => {
    let n = 0;
    const seen: string[] = [];
    await stop();
    await start({ gateWaitsMs: [5, 5] }, { aiGate: { take: async (p) => (seen.push(p), ++n >= 3) } });
    const r = await req('/v1/answer', { token: await token({ sub: B }), body: answerBody() });
    expect(r.status).toBe(200);
    expect(seen).toEqual(['answer', 'answer', 'answer']);
    expect(calls.freeAnswer).toHaveLength(1);
  });

  it('bekledikten sonra da yer yoksa soru "yogun" doner', async () => {
    await stop();
    await start({ gateWaitsMs: [1, 1] }, { aiGate: closed });
    const r = await req('/v1/answer', { token: await token({ sub: B }), body: answerBody() });
    expect(r.status).toBe(503);
    expect(((await r.json()) as { code: string }).code).toBe('busy');
    expect(calls.freeAnswer).toHaveLength(0);
  });

  it('yogunlukta misafirin deneme hakki harcanmaz', async () => {
    const seen: [string, number][] = [];
    await stop();
    await start({ gateWaitsMs: [1] }, { aiGate: closed, guestUsage: async (_u, kind, _l, _g, delta = 1) => (seen.push([kind, delta]), 'ok') }, { allowGuests: true });
    const r = await req('/v1/analyze', { token: await guestToken(), body: analyzeBody() });
    expect(r.status).toBe(503);
    expect(((await r.json()) as { code: string }).code).toBe('busy');
    expect(seen).toEqual([]);
  });

  it('kapi oncelikleri: Pro > soru > okuma > misafir', async () => {
    const seen: string[] = [];
    await stop();
    await start({}, { aiGate: { take: async (p) => (seen.push(p), true) } }, { allowGuests: true });
    await req('/v1/analyze', { token: await token({ sub: B }), body: analyzeBody() });
    await req('/v1/answer', { token: await token({ sub: B }), body: answerBody() });
    await req('/v1/analyze', { token: await guestToken(), body: analyzeBody() });
    expect(seen).toEqual(['read', 'answer', 'guest']);
  });
});
