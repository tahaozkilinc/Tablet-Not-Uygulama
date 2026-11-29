/**
 * Uyumluluk testi: Kalem'in MCP istemcisi, resmi MCP TypeScript kutuphanesinin
 * (@modelcontextprotocol/sdk) Streamable HTTP sunucusuna baglanir. Elle yazilmis
 * sahte sunucu degil; gercek MCP sunucularinin kullandigi kutuphane.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { McpClient } from '@/ai/mcpClient';
import { buildArguments, detectArgName, extractAnswer, pickDefaultTool } from '@/ai/research';

function buildMcp() {
  const server = new McpServer({ name: 'kalem-test', version: '1.0.0' }, { capabilities: { logging: {} } });
  server.registerTool(
    'perplexity_ask',
    {
      description: 'Ask a question and get an answer with citations',
      inputSchema: { messages: z.array(z.object({ role: z.string(), content: z.string() })) },
    },
    async ({ messages }) => ({
      content: [{ type: 'text', text: `**Cevap:** ${messages[0].content.split('\n')[0]}\n\nKaynak: [GİB](https://www.gib.gov.tr)` }],
    }),
  );
  server.registerTool(
    'search',
    { description: 'Web search', inputSchema: { query: z.string(), limit: z.number().default(5) } },
    async ({ query }, extra) => {
      // Uzun suren arastirma: once bir ara bildirim gonder, sonra cevapla.
      await extra.sendNotification({ method: 'notifications/message', params: { level: 'info', data: 'araştırılıyor' } });
      return { content: [{ type: 'text', text: `Sonuç: ${query}` }] };
    },
  );
  return server;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : undefined;
}

type Mode = { json: boolean; stateless: boolean };

async function startServer(mode: Mode) {
  const sessions = new Map<string, StreamableHTTPServerTransport>();
  const httpServer: Server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer gizli-anahtar') {
      res.writeHead(401).end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    const body = await readJson(req);
    if (mode.stateless) {
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: mode.json });
      const server = buildMcp();
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
      return;
    }
    const sid = req.headers['mcp-session-id'] as string | undefined;
    let transport = sid ? sessions.get(sid) : undefined;
    if (!transport) {
      if (sid) {
        res.writeHead(404).end(); // bilinmeyen / suresi dolmus oturum
        return;
      }
      if (!isInitializeRequest(body)) {
        res.writeHead(400).end();
        return;
      }
      const t = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableJsonResponse: mode.json,
        onsessioninitialized: (id) => {
          sessions.set(id, t);
        },
      });
      transport = t;
      await buildMcp().connect(t);
    }
    await transport.handleRequest(req, res, body);
  });
  await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}/mcp`;
  return { url, sessions, close: () => new Promise<void>((r) => httpServer.close(() => r())) };
}

const modes: [string, Mode][] = [
  ['oturumlu + SSE', { json: false, stateless: false }],
  ['oturumlu + JSON', { json: true, stateless: false }],
  ['oturumsuz + SSE', { json: false, stateless: true }],
];

describe.each(modes)('resmi MCP sunucusu (%s)', (_name, mode) => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer(mode);
  });
  afterAll(() => srv.close());

  it('baglanir, araclari listeler ve uygun araci secer', async () => {
    const c = new McpClient({ url: srv.url, token: 'gizli-anahtar' });
    const info = await c.initialize();
    expect(info.serverName).toBe('kalem-test');
    const tools = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['perplexity_ask', 'search']);
    expect(pickDefaultTool(tools)).toBe('perplexity_ask');
    expect(detectArgName(tools.find((t) => t.name === 'perplexity_ask')!.inputSchema)).toBe('messages');
    expect(detectArgName(tools.find((t) => t.name === 'search')!.inputSchema)).toBe('query');
  });

  it('soruyu sohbet bicimindeki araca gonderir ve cevabi ayiklar', async () => {
    const c = new McpClient({ url: srv.url, token: 'gizli-anahtar' });
    const tools = await c.listTools();
    const ask = tools.find((t) => t.name === 'perplexity_ask')!;
    const res = await c.callTool(ask.name, buildArguments(ask.inputSchema, 'KDV ne demek?\n\nBağlam: ...'));
    const out = extractAnswer(res);
    expect(out.answer).toBe('Cevap: KDV ne demek?\n\nKaynak: GİB');
    expect(out.sources).toEqual([{ url: 'https://www.gib.gov.tr', title: 'GİB' }]);
  });

  it('arada bildirim gonderen araclarda cevabi dogru bulur', async () => {
    const c = new McpClient({ url: srv.url, token: 'gizli-anahtar' });
    const tools = await c.listTools();
    const search = tools.find((t) => t.name === 'search')!;
    const res = await c.callTool('search', buildArguments(search.inputSchema, 'ihracat 2026'));
    expect(extractAnswer(res).answer).toBe('Sonuç: ihracat 2026');
  });

  it('yanlis anahtarda anlasilir yetki hatasi verir', async () => {
    const c = new McpClient({ url: srv.url, token: 'yanlis' });
    await expect(c.listTools()).rejects.toMatchObject({ code: 'auth' });
  });

  if (!mode.stateless) {
    it('oturum duserse kendiliginden yeniden baglanir', async () => {
      const c = new McpClient({ url: srv.url, token: 'gizli-anahtar' });
      await c.listTools();
      srv.sessions.clear(); // sunucu yeniden baslamis gibi
      const res = await c.callTool('search', { query: 'tekrar' });
      expect(extractAnswer(res).answer).toBe('Sonuç: tekrar');
    });
  }
});
