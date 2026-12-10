/**
 * Hatt sunucusunun istek isleyicisi. Bagimliliklar (yapay zeka, veritabani,
 * RevenueCat, kimlik dogrulama) disaridan verilir; bu sayede tum guvenlik
 * davranislari ag baglantisi olmadan test edilebilir (tests/server.test.ts).
 *
 * Guvenlik ozeti:
 * - Her istekte kimlik dogrulama (Supabase JWT ya da kisisel modda sabit belirtec)
 * - Plan sunucuda belirlenir: ucretsiz plan Gemini (ucretsiz model), Pro plan
 *   Claude Opus 5.5. Istemci plan ya da ucretli model secemez.
 * - Siki girdi dogrulama (zod), govde boyutu ve icerik turu kontrolu
 * - Kullanici ve IP basina hiz siniri, gunluk kullanim tavanlari
 * - Guvenlik basliklari, CORS izin listesi, ic hata ayrintilarini sizdirmama
 * - Webhook icin sabit sureli gizli anahtar kontrolu; abonelik bilgisi
 *   istemciden degil RevenueCat'ten dogrulanarak alinir
 */
import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { AiError } from '../src/ai/aiError';
import { modelLabel } from '../src/ai/models';
import type { AnalysisResult, AnalyzeInput, AnswerInput, AnswerResult } from '../src/ai/schema';
import { AuthError, type AuthUser, isUuid, safeEqual, type TokenVerifier } from './auth';
import { computeEntitlement, type Entitlement, type ProfileBilling, type ProStatus, proStatusFrom, type RcSubscriber, userIdsFromEvent } from './billing';
import type { AiGate, AiPriority } from './aiGate';
import { FREE_TIER_BLOCKED, type FreeAi } from './freeAi';
import { AnalyzeSchema, AnswerSchema, WebhookSchema } from './validate';

export interface ServerConfig {
  model: string;
  corsOrigins: string[];
  maxBodyBytes: number;
  perMinute: number;
  analyzePerDay: number;
  answerPerDay: number;
  /** Ucretsiz plan gunluk sinirlari (maliyet ve kota korumasi). */
  freeAnalyzePerDay: number;
  freeAnswerPerDay: number;
  /** Ulke kodunu tasiyan baslik (ornegin cf-ipcountry); ucretsiz katman bolge kisiti icin. */
  countryHeader?: string;
  ipPerMinute: number;
  /** RevenueCat panelinde webhook icin tanimlanan Authorization degeri. */
  webhookAuth?: string;
  allowSandbox: boolean;
  entitlementId: string;
  /** Kisisel modda (sabit belirtec) false: deneme/abonelik kontrolu yapilmaz. */
  requireEntitlement: boolean;
  /** false: kullanici hesabini API ile kendisi silemez (silme talep formuyla istenir). */
  allowSelfDelete?: boolean;
  /** Misafir denemesi: misafir basina toplam soru ve okuma hakki, butun misafirler icin gunluk tavan. */
  guestAnswers?: number;
  guestReads?: number;
  guestDailyTotal?: number;
  trustProxy: boolean;
  /**
   * Hiz kapisi doluyken soru ve Pro isteklerinin bekledigi sureler (ms); her
   * bekleyisten sonra kapi yeniden denenir. Okumalar beklemez (uygulama yeniden dener).
   */
  gateWaitsMs?: number[];
}

export interface Deps {
  /** Guncel veri (doviz kurlari gibi); sorunun cevabina resmi kaynaktan eklenir. */
  liveData?: (question: string, kind?: 'question' | 'research') => Promise<{ text: string; sources: { title: string; url: string }[] } | null>;
  config: ServerConfig;
  verify: TokenVerifier;
  /** Pro plan yapay zekasi (Claude). Yoksa Pro kullanicilar da ucretsiz modelle okur. */
  ai?: {
    analyze(input: AnalyzeInput): Promise<AnalysisResult>;
    answer(input: AnswerInput): Promise<AnswerResult>;
  };
  /** Ucretsiz plan yapay zekasi (Gemini). Yoksa ucretsiz kullanicilar okuma yapamaz. */
  freeAi?: FreeAi;
  /** Ucretsiz modele giden isteklerin ortak hiz kapisi (bkz. aiGate.ts). Yoksa kapi yok. */
  aiGate?: AiGate;
  profiles?: {
    get(uid: string): Promise<ProfileBilling | null>;
    setPro(uid: string, s: ProStatus): Promise<void>;
  };
  revenuecat?: { subscriber(uid: string): Promise<RcSubscriber> };
  /**
   * Kalici gunluk sayac (veritabani). Sunucu birden cok kopyada ya da kisa
   * omurlu (edge) calisiyorsa bellek ici sayac yetmez. limit asildiysa false.
   */
  usage?: (uid: string, kind: 'analyze' | 'answer', limit: number) => Promise<boolean>;
  /** Misafir sayaci (omur boyu). delta -1: basarisiz istegin hakki geri verilir. */
  guestUsage?: (uid: string, kind: 'analyze' | 'answer', limit: number, globalLimit: number, delta?: 1 | -1) => Promise<'ok' | 'user_limit' | 'global_limit'>;
  admin?: { deleteUser(uid: string): Promise<void> };
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'error',
    /** Uygulamanin kac saniye sonra yeniden denemesi gerektigi (yogunlukta). */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

/** Basit kayan pencere hiz sinirlayici (bellek ici). */
class Limiter {
  private hits = new Map<string, number[]>();
  hit(key: string, limit: number, windowMs: number, now: number): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= limit) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) {
      for (const [k, v] of this.hits) if (!v.length || now - v[v.length - 1] > windowMs) this.hits.delete(k);
    }
    return true;
  }
}

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function createHandler(deps: Deps) {
  const cfg = deps.config;
  // Guncel veri alinamazsa cevap yine verilir (model eski rakam soylememesi icin uyarilidir).
  const liveFor = async (question: string, kind?: 'question' | 'research') => (deps.liveData ? await deps.liveData(question, kind).catch(() => null) : null);
  const withLiveSources = <T extends { sources?: { title: string; url: string }[] }>(out: T, live: { sources: { title: string; url: string }[] } | null): T =>
    live ? { ...out, sources: [...live.sources, ...(out.sources ?? []).filter((s) => !live.sources.some((l) => l.url === s.url))].slice(0, 6) } : out;
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => {});
  const limiter = new Limiter();
  const entCache = new Map<string, { ent: Entitlement; at: number }>();

  function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
    if (res.headersSent) return;
    res.writeHead(status, { ...SECURITY_HEADERS, ...extra });
    res.end(status === 204 ? undefined : JSON.stringify(body));
  }

  function corsHeaders(req: IncomingMessage): Record<string, string> {
    const origin = req.headers.origin;
    if (!origin || !cfg.corsOrigins.includes(origin)) return {};
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Hatt-Region',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    };
  }

  function clientIp(req: IncomingMessage): string {
    if (cfg.trustProxy) {
      const xff = req.headers['x-forwarded-for'];
      const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  async function readJson(req: IncomingMessage, max: number): Promise<unknown> {
    const ctype = (req.headers['content-type'] ?? '').toLowerCase();
    if (!ctype.startsWith('application/json')) throw new HttpError(415, 'İçerik türü application/json olmalı.', 'content_type');
    const declared = Number(req.headers['content-length'] ?? '0');
    if (declared > max) throw new HttpError(413, 'İstek çok büyük.', 'too_large');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > max) throw new HttpError(413, 'İstek çok büyük.', 'too_large');
      chunks.push(c as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new HttpError(400, 'Geçersiz JSON.', 'bad_json');
    }
  }

  async function authenticate(req: IncomingMessage): Promise<AuthUser> {
    const h = req.headers.authorization ?? '';
    const m = /^Bearer ([^\s]+)$/.exec(h);
    if (!m) throw new HttpError(401, 'Oturum gerekli.', 'auth');
    try {
      return await deps.verify(m[1]);
    } catch (e) {
      if (e instanceof AuthError) throw new HttpError(401, 'Oturum geçersiz ya da süresi dolmuş.', 'auth');
      throw e;
    }
  }

  async function entitlementOf(uid: string, fresh = false): Promise<Entitlement> {
    if (!cfg.requireEntitlement || !deps.profiles) {
      // Kisisel sunucu (sabit belirtec): kendi anahtarinizla calisir, plan yok.
      return { plan: 'pro', proExpiresAt: null, daysLeft: 0 };
    }
    const c = entCache.get(uid);
    if (!fresh && c && now() - c.at < 60_000) return c.ent;
    const ent = computeEntitlement(await deps.profiles.get(uid), now());
    entCache.set(uid, { ent, at: now() });
    return ent;
  }

  async function refreshPro(uid: string) {
    if (!deps.revenuecat || !deps.profiles) throw new HttpError(503, 'Abonelik sistemi yapılandırılmamış.', 'billing_off');
    const sub = await deps.revenuecat.subscriber(uid);
    await deps.profiles.setPro(uid, proStatusFrom(sub, cfg.entitlementId, cfg.allowSandbox));
    entCache.delete(uid);
  }

  async function rate(user: AuthUser, kind: 'analyze' | 'answer' | 'other', plan: 'free' | 'pro' = 'pro') {
    const t = now();
    if (!limiter.hit(`m:${user.id}`, cfg.perMinute, 60_000, t)) throw new HttpError(429, 'Çok fazla istek. Biraz sonra tekrar deneyin.', 'rate');
    if (kind === 'other') return;
    const free = plan === 'free';
    const limit = kind === 'analyze' ? (free ? cfg.freeAnalyzePerDay : cfg.analyzePerDay) : free ? cfg.freeAnswerPerDay : cfg.answerPerDay;
    const ok = deps.usage ? await deps.usage(user.id, kind, limit) : limiter.hit(`d:${kind === 'analyze' ? 'a' : 'q'}:${user.id}`, limit, 86_400_000, t);
    if (ok) return;
    if (kind === 'analyze') {
      throw new HttpError(429, free ? 'Ücretsiz sürümün günlük okuma hakkı doldu. Yarın yenilenir; Hatt Pro ile sınırsız devam edebilirsiniz.' : 'Günlük okuma sınırına ulaşıldı.', 'daily_limit');
    }
    throw new HttpError(429, free ? 'Ücretsiz sürümün günlük soru hakkı doldu. Yarın yenilenir.' : 'Günlük soru sınırına ulaşıldı.', 'daily_limit');
  }

  /** Ucretsiz katman Google kurali geregi AEA, Isvicre ve Birlesik Krallik'ta sunulamaz. */
  function checkFreeRegion(req: IncomingMessage) {
    if (!deps.freeAi?.freeTier || !cfg.countryHeader) return;
    const raw = req.headers[cfg.countryHeader.toLowerCase()];
    const country = (Array.isArray(raw) ? raw[0] : raw ?? '').trim().toUpperCase();
    if (FREE_TIER_BLOCKED.includes(country)) {
      throw new HttpError(402, 'Ücretsiz sürüm bulunduğunuz bölgede kullanılamıyor. Hatt Pro ile devam edebilirsiniz.', 'region');
    }
  }

  /**
   * Ucretsiz modele gitmeden once ortak hiz kapisindan gecer. Kapi doluysa
   * sorular kisa bir sure bekler; okumalar beklemez. Gecemezse "yogun" (503)
   * doner ve uygulama kullaniciya hata gostermeden birazdan yeniden dener.
   */
  async function admit(priority: AiPriority) {
    const gate = deps.aiGate;
    if (!gate) return;
    if (await gate.take(priority)) return;
    const waits = priority === 'pro' || priority === 'answer' ? (cfg.gateWaitsMs ?? [1500, 3000]) : [];
    for (const w of waits) {
      await new Promise((r) => setTimeout(r, Math.round(w * (0.75 + Math.random() * 0.5))));
      if (await gate.take(priority)) return;
    }
    const reading = priority === 'read' || priority === 'guest';
    // Yeniden deneme zamanlari dagitilir ki bekleyenler ayni anda gelmesin.
    const retryAfter = Math.round((reading ? 15 : 10) * (0.8 + Math.random() * 0.4));
    throw new HttpError(
      503,
      reading ? 'Şu an çok yoğun; notunuz birazdan otomatik okunacak.' : 'Şu an çok yoğun; sorunuz birazdan otomatik cevaplanacak.',
      'busy',
      retryAfter,
    );
  }

  function requireFreeAi(): FreeAi {
    if (!deps.freeAi) throw new HttpError(503, 'Ücretsiz model şu an kullanılamıyor. Biraz sonra tekrar deneyin.', 'free_off');
    return deps.freeAi;
  }

  /**
   * Ucretsiz plan AKIS cevabi (SSE). onStart (ilk metin parcasi) gelince SSE
   * basligi yazilir; her parca "data:{delta}", sonunda "data:{done}" gider.
   *  - Ilk parcadan ONCE olusan hata firlatilir; baslik yazilmaz, disaridaki
   *    isleyici JSON hata doner (istemci akissiz "/v1/answer" ucuna gecebilir,
   *    cift sayim olmaz: sayaclar bu asamada bir kez islemistir).
   *  - Ilk parcadan SONRA olusan hata "data:{error}" olarak yazilir, akis
   *    kapatilir ve yine firlatilir; ana isleyici basligi yazili gorur, govdeyi
   *    tekrar yazmaz.
   */
  async function streamFree(
    res: ServerResponse,
    cors: Record<string, string>,
    free: FreeAi,
    input: AnswerInput,
    live: { sources: { title: string; url: string }[] } | null,
  ): Promise<void> {
    let headWritten = false;
    const writeHead = () => {
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        // Vekil/ara sunucular akisi tamponlamasin.
        'X-Accel-Buffering': 'no',
        ...cors,
      });
      headWritten = true;
    };
    const emit = (ev: unknown) => {
      try {
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      } catch {
        /* baglanti kapandi */
      }
    };
    const onStart = () => {
      if (!headWritten) writeHead();
    };
    try {
      const { model: used, ...out } = await free.answerStream(input, onStart, (piece) => {
        if (headWritten) emit({ delta: piece });
      });
      if (!headWritten) writeHead(); // delta hic gelmedi ama hata da yok (cok nadir): akisi yine de ac
      const merged = withLiveSources({ answer: out.answer, sources: out.sources }, live);
      emit({ done: true, sources: merged.sources ?? [], answeredBy: free.label(used ?? input.model) });
      res.end();
    } catch (e) {
      if (headWritten) {
        // Ilk parcadan sonra hata: istemciye SSE hata olayi yaz, akisi kapat, yine firlat.
        const he = e instanceof AiError ? mapAiError(e) : e instanceof HttpError ? e : new HttpError(502, 'Yapay zeka hizmetine şu an ulaşılamıyor.', 'upstream');
        emit({ error: he.message, code: he.code });
        res.end();
      }
      throw e;
    }
  }

  // Bellek ici misafir sayaci (veritabani sayaci verilmediginde; testler ve kisisel sunucu).
  const guestCounts = new Map<string, number>();

  /** Misafirin hakkini kullanir; bittiyse anlasilir bir hatayla durdurur. */
  async function takeGuestTurn(user: AuthUser, kind: 'analyze' | 'answer') {
    const limit = kind === 'answer' ? (cfg.guestAnswers ?? 3) : (cfg.guestReads ?? 25);
    const global = cfg.guestDailyTotal ?? 2000;
    let r: 'ok' | 'user_limit' | 'global_limit';
    if (deps.guestUsage) {
      r = await deps.guestUsage(user.id, kind, limit, global);
    } else {
      const key = `${kind}:${user.id}`;
      const n = guestCounts.get(key) ?? 0;
      r = n >= limit ? 'user_limit' : 'ok';
      if (r === 'ok') guestCounts.set(key, n + 1);
    }
    if (r === 'user_limit') {
      throw new HttpError(
        402,
        kind === 'answer'
          ? 'Misafir deneme hakkınız doldu. Sorularınıza devam etmek için ücretsiz üye olun.'
          : 'Misafir denemesinde okuma hakkınız doldu. Devam etmek için ücretsiz üye olun.',
        'guest_limit',
      );
    }
    if (r === 'global_limit') {
      throw new HttpError(429, 'Misafir denemesi şu an çok yoğun. Ücretsiz üye olarak hemen devam edebilirsiniz.', 'guest_busy');
    }
  }

  /** Istek basarisiz olduysa misafirin hakki geri verilir. */
  async function refundGuestTurn(user: AuthUser, kind: 'analyze' | 'answer') {
    if (deps.guestUsage) {
      await deps.guestUsage(user.id, kind, 0, 0, -1).catch(() => {});
      return;
    }
    const key = `${kind}:${user.id}`;
    guestCounts.set(key, Math.max(0, (guestCounts.get(key) ?? 0) - 1));
  }

  function mapAiError(e: AiError): HttpError {
    switch (e.code) {
      case 'refusal':
        return new HttpError(422, e.message, 'refusal');
      case 'bad_output':
        return new HttpError(502, e.message, 'bad_output');
      case 'rate':
        return new HttpError(503, 'Yapay zeka hizmeti şu an yoğun. Biraz sonra tekrar deneyin.', 'upstream_rate');
      default:
        return new HttpError(502, 'Yapay zeka hizmetine şu an ulaşılamıyor.', 'upstream');
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse, cors: Record<string, string>): Promise<{ status: number; uid?: string }> {
    const url = new URL(req.url ?? '/', 'http://hatt.local');
    const path = url.pathname;
    const method = req.method ?? 'GET';

    if (method === 'OPTIONS') {
      send(res, 204, null, cors);
      return { status: 204 };
    }
    if (path === '/health') {
      if (method !== 'GET') throw new HttpError(405, 'İzin verilmeyen yöntem.', 'method');
      send(res, 200, { ok: true }, cors);
      return { status: 200 };
    }

    if (path === '/v1/webhooks/revenuecat') {
      if (method !== 'POST') throw new HttpError(405, 'İzin verilmeyen yöntem.', 'method');
      if (!limiter.hit(`ip:${clientIp(req)}`, cfg.ipPerMinute, 60_000, now())) throw new HttpError(429, 'Çok fazla istek.', 'rate');
      const auth = req.headers.authorization ?? '';
      if (!cfg.webhookAuth || !safeEqual(auth, cfg.webhookAuth)) throw new HttpError(401, 'Yetkisiz.', 'auth');
      const parsed = WebhookSchema.safeParse(await readJson(req, 256 * 1024));
      if (!parsed.success) throw new HttpError(400, 'Geçersiz olay.', 'bad_request');
      const ev = parsed.data.event as Record<string, unknown> & { environment?: string };
      if (ev.environment === 'SANDBOX' && !cfg.allowSandbox) {
        send(res, 200, { ok: true, ignored: 'sandbox' });
        return { status: 200 };
      }
      const ids = userIdsFromEvent(ev, isUuid);
      // Olay icerigine guvenilmez: her kullanici icin durum RevenueCat'ten yeniden sorulur.
      for (const id of ids) await refreshPro(id);
      send(res, 200, { ok: true, users: ids.length });
      return { status: 200 };
    }

    const knownGet = path === '/v1/me' || path === '/v1/models';
    const knownPost = ['/v1/analyze', '/v1/answer', '/v1/answer/stream', '/v1/subscription/refresh'].includes(path);
    const knownDelete = path === '/v1/account';
    if (!knownGet && !knownPost && !knownDelete) throw new HttpError(404, 'Bulunamadı.', 'not_found');
    if ((knownGet && method !== 'GET') || (knownPost && method !== 'POST') || (knownDelete && method !== 'DELETE')) {
      throw new HttpError(405, 'İzin verilmeyen yöntem.', 'method');
    }

    const user = await authenticate(req);

    // Misafir: yalnizca okuma, soru ve model listesi; hepsi ucretsiz modelle ve sinirli.
    if (user.guest) {
      if (path === '/v1/models') {
        await rate(user, 'other');
        const free = requireFreeAi();
        const list = await free.models();
        send(res, 200, { plan: 'free', guest: true, freeTier: free.freeTier, models: list.map((m) => ({ id: m.id, label: free.label(m.id), free: true })) }, cors);
        return { status: 200, uid: user.id };
      }
      if (path !== '/v1/analyze' && path !== '/v1/answer' && path !== '/v1/answer/stream') throw new HttpError(403, 'Bu işlem için ücretsiz üye olun.', 'guest');
      const kind = path === '/v1/analyze' ? 'analyze' : 'answer';
      const wantStream = path === '/v1/answer/stream';
      await rate(user, 'other');
      checkFreeRegion(req);
      const parsed = (kind === 'analyze' ? AnalyzeSchema : AnswerSchema).safeParse(await readJson(req, kind === 'analyze' ? cfg.maxBodyBytes : 256 * 1024));
      if (!parsed.success) throw new HttpError(400, 'Eksik ya da geçersiz alanlar.', 'bad_request');
      const free = requireFreeAi();
      await admit(kind === 'answer' ? 'answer' : 'guest');
      await takeGuestTurn(user, kind);
      try {
        const { model: wanted, ...input } = parsed.data;
        const model = await free.resolveModel(wanted);
        if (kind === 'analyze') {
          const { model: used, ...out } = await free.analyze({ ...(input as Omit<AnalyzeInput, 'model'>), model });
          send(res, 200, { ...out, readBy: free.label(used ?? model) }, cors);
        } else {
          const ai = { ...(input as Omit<AnswerInput, 'model'>), model };
          const live = await liveFor(ai.question, ai.kind);
          if (wantStream) {
            await streamFree(res, cors, free, { ...ai, liveData: live?.text }, live);
          } else {
            const { model: used, ...out } = await free.answer({ ...ai, liveData: live?.text });
            send(res, 200, { ...withLiveSources(out, live), answeredBy: free.label(used ?? model) }, cors);
          }
        }
      } catch (e) {
        await refundGuestTurn(user, kind);
        throw e;
      }
      return { status: 200, uid: user.id };
    }

    if (path === '/v1/me') {
      await rate(user, 'other');
      send(res, 200, await entitlementOf(user.id), cors);
      return { status: 200, uid: user.id };
    }
    if (path === '/v1/models') {
      await rate(user, 'other');
      const ent = await entitlementOf(user.id);
      if (ent.plan === 'pro' && deps.ai) {
        send(res, 200, { plan: 'pro', models: [{ id: cfg.model, label: modelLabel('claude', cfg.model), free: false }] }, cors);
      } else {
        const free = requireFreeAi();
        const list = await free.models();
        send(res, 200, { plan: ent.plan, freeTier: free.freeTier, models: list.map((m) => ({ id: m.id, label: free.label(m.id), free: true })) }, cors);
      }
      return { status: 200, uid: user.id };
    }
    if (path === '/v1/subscription/refresh') {
      await rate(user, 'other');
      await refreshPro(user.id);
      send(res, 200, await entitlementOf(user.id, true), cors);
      return { status: 200, uid: user.id };
    }
    if (path === '/v1/account') {
      await rate(user, 'other');
      if (cfg.allowSelfDelete === false) throw new HttpError(403, 'Hesap silme talebi web sayfasından yapılır.', 'self_delete_off');
      if (!deps.admin) throw new HttpError(503, 'Hesap silme yapılandırılmamış.', 'admin_off');
      // Yalnizca belirtecin sahibi olan hesap silinir; govdeden kimlik alinmaz.
      await deps.admin.deleteUser(user.id);
      entCache.delete(user.id);
      send(res, 200, { ok: true }, cors);
      return { status: 200, uid: user.id };
    }
    const { plan } = await entitlementOf(user.id);
    // Pro ve Claude varsa istek Gemini'ye gitmez; kapi yalnizca ucretsiz model icindir.
    const viaFree = !(plan === 'pro' && deps.ai);
    if (path === '/v1/analyze') {
      if (viaFree && deps.freeAi) await admit(plan === 'pro' ? 'pro' : 'read');
      await rate(user, 'analyze', plan);
      if (plan === 'free' || !deps.ai) checkFreeRegion(req);
      const parsed = AnalyzeSchema.safeParse(await readJson(req, cfg.maxBodyBytes));
      if (!parsed.success) throw new HttpError(400, 'Eksik ya da geçersiz alanlar.', 'bad_request');
      const { model: wanted, ...input } = parsed.data;
      if (plan === 'pro' && deps.ai) {
        const out = await deps.ai.analyze({ ...input, model: cfg.model });
        send(res, 200, { ...out, readBy: modelLabel('claude', cfg.model) }, cors);
      } else {
        const free = requireFreeAi();
        const model = await free.resolveModel(wanted);
        const { model: used, ...out } = await free.analyze({ ...input, model });
        send(res, 200, { ...out, readBy: free.label(used ?? model) }, cors);
      }
      return { status: 200, uid: user.id };
    }
    // /v1/answer ve /v1/answer/stream
    const wantStream = path === '/v1/answer/stream';
    // Pro/Claude icin akis yok: istemci akissiz uca donsun. HENUZ SAYAC ISLEMEDEN
    // (admit/rate oncesi) donuyoruz; boylece istemci /v1/answer'i cagirinca kullanim
    // yalnizca bir kez sayilir.
    if (wantStream && plan === 'pro' && deps.ai) {
      send(res, 409, { code: 'no_stream' }, cors);
      return { status: 409, uid: user.id };
    }
    if (viaFree && deps.freeAi) await admit(plan === 'pro' ? 'pro' : 'answer');
    await rate(user, 'answer', plan);
    if (plan === 'free' || !deps.ai) checkFreeRegion(req);
    const parsed = AnswerSchema.safeParse(await readJson(req, 256 * 1024));
    if (!parsed.success) throw new HttpError(400, 'Eksik ya da geçersiz alanlar.', 'bad_request');
    const { model: wanted, ...input } = parsed.data;
    const live = await liveFor(input.question, input.kind);
    if (plan === 'pro' && deps.ai) {
      const out = await deps.ai.answer({ ...input, model: cfg.model, liveData: live?.text });
      send(res, 200, { ...withLiveSources(out, live), answeredBy: modelLabel('claude', cfg.model) }, cors);
    } else {
      const free = requireFreeAi();
      const model = await free.resolveModel(wanted);
      if (wantStream) {
        await streamFree(res, cors, free, { ...input, model, liveData: live?.text }, live);
      } else {
        const { model: used, ...out } = await free.answer({ ...input, model, liveData: live?.text });
        send(res, 200, { ...withLiveSources(out, live), answeredBy: free.label(used ?? model) }, cors);
      }
    }
    return { status: 200, uid: user.id };
  }

  return async function handler(req: IncomingMessage, res: ServerResponse) {
    const started = now();
    const reqId = randomBytes(6).toString('hex');
    res.setHeader('X-Request-Id', reqId);
    const cors = corsHeaders(req);
    let status = 500;
    let uid: string | undefined;
    try {
      const r = await route(req, res, cors);
      status = r.status;
      uid = r.uid;
    } catch (e) {
      let err: HttpError;
      if (e instanceof HttpError) err = e;
      else if (e instanceof AiError) err = mapAiError(e);
      else err = new HttpError(500, `Sunucu hatası (kayıt: ${reqId}).`, 'internal');
      status = err.status;
      if (status === 500) log({ level: 'error', reqId, error: e instanceof Error ? e.name : 'unknown' });
      // Okunmamis govdeyi bosalt ki baglanti duzgun kapansin.
      req.resume();
      send(
        res,
        err.status,
        { error: err.message, code: err.code, ...(err.retryAfter ? { retryAfter: err.retryAfter } : {}) },
        { ...cors, ...(err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {}) },
      );
    } finally {
      log({
        t: new Date(started).toISOString(),
        reqId,
        method: req.method,
        path: (req.url ?? '').split('?')[0],
        status,
        ms: now() - started,
        // Kullanici kimligi kayda acik yazilmaz.
        user: uid ? createHash('sha256').update(uid).digest('hex').slice(0, 10) : null,
      });
    }
  };
}
