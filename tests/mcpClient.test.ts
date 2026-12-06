import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { McpClient, McpError, parseSse } from '@/ai/mcpClient';

// Streamable HTTP kurallarina uyan kucuk bir MCP sunucusu: oturum kimligi verir,
// arac cagrisina SSE ile (once ilerleme bildirimi, sonra cevap) yanit verir.
let server: Server;
let url = '';
const seen: { method: string; session?: string; auth?: string; version?: string }[] = [];
let expireNext = false;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const msg = JSON.parse(body);
      const session = req.headers['mcp-session-id'] as string | undefined;
      seen.push({ method: msg.method, session, auth: req.headers.authorization, version: req.headers['mcp-protocol-version'] as string | undefined });
      if (req.headers.authorization !== 'Bearer gizli') {
        res.writeHead(401).end();
        return;
      }
      if (msg.method !== 'initialize' && session !== 'oturum-1') {
        res.writeHead(404).end();
        return;
      }
      if (msg.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'oturum-1' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'deneme' }, capabilities: { tools: {} } } }));
        return;
      }
      if (msg.method === 'notifications/initialized') {
        res.writeHead(202).end();
        return;
      }
      if (expireNext) {
        expireNext = false;
        res.writeHead(404).end();
        return;
      }
      if (msg.method === 'tools/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'ask', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } }] } }));
        return;
      }
      if (msg.method === 'tools/call') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } })}\n\n`);
        res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `Cevap: ${msg.params.arguments.query}` }] } })}\n\n`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'yok' } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('McpClient', () => {
  it('initializes, lists tools and calls a tool over SSE', async () => {
    const c = new McpClient({ url, token: 'gizli' });
    const tools = await c.listTools();
    expect(tools.map((t) => t.name)).toEqual(['ask']);
    const r = await c.callTool('ask', { query: 'KDV?' });
    expect(r.content?.[0]).toEqual({ type: 'text', text: 'Cevap: KDV?' });
    const after = seen.filter((s) => s.method === 'tools/call').at(-1)!;
    expect(after.session).toBe('oturum-1');
    expect(after.version).toBe('2025-06-18');
  });

  it('initializes only once for parallel calls', async () => {
    const before = seen.filter((x) => x.method === 'initialize').length;
    const c = new McpClient({ url, token: 'gizli' });
    await Promise.all([c.callTool('ask', { query: 'a' }), c.callTool('ask', { query: 'b' }), c.listTools()]);
    expect(seen.filter((x) => x.method === 'initialize').length - before).toBe(1);
  });

  it('re-initializes once when the session expires', async () => {
    const c = new McpClient({ url, token: 'gizli' });
    await c.listTools();
    expireNext = true;
    const r = await c.callTool('ask', { query: 'tekrar' });
    expect(r.content?.[0].text).toBe('Cevap: tekrar');
  });

  it('reports a bad token as an auth error', async () => {
    const c = new McpClient({ url, token: 'yanlis' });
    await expect(c.listTools()).rejects.toMatchObject({ code: 'auth' });
    await expect(c.listTools()).rejects.toBeInstanceOf(McpError);
  });

  it('reports protocol errors', async () => {
    const c = new McpClient({ url, token: 'gizli' });
    // @ts-expect-error ozel metodu test icin cagir
    await expect(c.request('olmayan/metot', {}, 5000)).rejects.toThrow('yok');
  });
});

describe('parseSse', () => {
  it('reads multi-line data and ignores comments', () => {
    const body = ': ping\n\nevent: message\ndata: {"jsonrpc":"2.0",\ndata: "id":3,"result":{}}\n\n';
    expect(parseSse(body)).toEqual([{ jsonrpc: '2.0', id: 3, result: {} }]);
  });
});
