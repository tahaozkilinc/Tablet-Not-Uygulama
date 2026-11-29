/**
 * Kalem Not sunucusu (istege bagli).
 *
 * Uygulamayi baskalarina actiginizda API anahtarinizi uygulamanin icine
 * koymamalisiniz: uygulama dosyasindan cikarilabilir. Bunun yerine bu kucuk
 * sunucuyu calistirin; uygulama Ayarlar > Yapay zeka > "Kendi sunucum" ile
 * buraya baglanir, anahtar yalnizca sunucuda durur.
 *
 * Calistirma:
 *   ANTHROPIC_API_KEY=... APP_TOKENS=gizli1,gizli2 npm run server
 *
 * Ortam degiskenleri:
 *   ANTHROPIC_API_KEY  Claude API anahtari (zorunlu)
 *   APP_TOKENS         Uygulamanin gonderecegi erisim belirtecleri, virgulle ayrilmis.
 *                      Bos birakilirsa herkes kullanabilir (sadece yerel denemede).
 *   PORT               Varsayilan 8787
 *   MODEL              Varsayilan claude-opus-5-5
 *   RATE_PER_MINUTE    Belirtec basina dakikalik istek siniri (varsayilan 30)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { AiError, analyzeWithClaude, answerWithClaude, makeClaudeClient } from '../src/ai/claude';
import type { AnalyzeInput, AnswerInput } from '../src/ai/schema';

const PORT = Number(process.env.PORT || 8787);
const MODEL = process.env.MODEL || 'claude-opus-5-5';
const TOKENS = (process.env.APP_TOKENS || '')
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);
const RATE = Number(process.env.RATE_PER_MINUTE || 30);
const MAX_BODY = 25 * 1024 * 1024;

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('ANTHROPIC_API_KEY tanimli degil.');
  process.exit(1);
}
const client = makeClaudeClient(process.env.ANTHROPIC_API_KEY);

const hits = new Map<string, number[]>();
function rateLimited(token: string): boolean {
  const now = Date.now();
  const list = (hits.get(token) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(token, list);
  return list.length > RATE;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function isAnalyzeInput(b: unknown): b is AnalyzeInput {
  const x = b as AnalyzeInput;
  return !!x && Array.isArray(x.pageImages) && x.pageImages.length > 0 && x.pageImages.length <= 12 && typeof x.now === 'string' && !!x.personal;
}

function isAnswerInput(b: unknown): b is AnswerInput {
  const x = b as AnswerInput;
  return !!x && typeof x.question === 'string' && x.question.length < 4000 && typeof x.now === 'string';
}

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, model: MODEL });
  if (req.method !== 'POST') return send(res, 404, { error: 'Bulunamadı' });

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (TOKENS.length && !TOKENS.includes(token)) return send(res, 401, { error: 'Erişim belirteci geçersiz.', code: 'auth' });
  if (rateLimited(token || req.socket.remoteAddress || 'anon')) {
    return send(res, 429, { error: 'Çok fazla istek. Bir dakika sonra tekrar deneyin.', code: 'rate' });
  }

  let body: unknown;
  try {
    body = await readBody(req);
  } catch {
    return send(res, 400, { error: 'Geçersiz istek gövdesi.', code: 'other' });
  }

  try {
    if (req.url === '/v1/analyze') {
      if (!isAnalyzeInput(body)) return send(res, 400, { error: 'Eksik alanlar.', code: 'other' });
      // Model sunucuda belirlenir; istemcinin gonderdigi deger yok sayilir.
      return send(res, 200, await analyzeWithClaude(client, { ...body, model: MODEL }));
    }
    if (req.url === '/v1/answer') {
      if (!isAnswerInput(body)) return send(res, 400, { error: 'Eksik alanlar.', code: 'other' });
      return send(res, 200, await answerWithClaude(client, { ...body, model: MODEL, mcpServers: (body.mcpServers ?? []).slice(0, 5) }));
    }
    return send(res, 404, { error: 'Bulunamadı' });
  } catch (err) {
    const e = err instanceof AiError ? err : new AiError(String(err), 'other');
    const status = e.code === 'auth' ? 502 : e.code === 'rate' ? 429 : e.code === 'refusal' ? 422 : 500;
    return send(res, status, { error: e.message, code: e.code });
  }
}).listen(PORT, () => {
  console.log(`Kalem Not sunucusu http://localhost:${PORT} adresinde (model: ${MODEL})`);
  if (!TOKENS.length) console.log('UYARI: APP_TOKENS bos; sunucu herkese acik.');
});
