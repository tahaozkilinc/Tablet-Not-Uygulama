/**
 * Kucuk bir MCP (Model Context Protocol) istemcisi.
 *
 * Hatt sorulari kendisi arastirmaz: kullanicinin bagladigi MCP sunucusundaki
 * yapay zekaya (ornegin bir arastirma / soru-cevap araci) gonderir ve gelen
 * cevabi nota yazar.
 *
 * Neden resmi SDK degil? Resmi istemci, sunucunun "text/event-stream"
 * yanitini akis (ReadableStream) olarak okur; React Native'in fetch'i akis
 * desteklemez. Bu istemci yaniti tamamen bekler ve SSE satirlarini kendisi
 * ayristirir; bu sayede iOS, Android, web ve Node'da ayni sekilde calisir.
 *
 * Desteklenen tasima: Streamable HTTP (tek uc nokta, JSON-RPC 2.0 POST).
 * React Native'e bagli degildir.
 */
import { tx } from '../i18n';

export const MCP_PROTOCOL_VERSION = '2025-06-18';

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: JsonSchema;
}

export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  default?: unknown;
  description?: string;
  enum?: unknown[];
}

export interface McpContent {
  type: string;
  text?: string;
  uri?: string;
  name?: string;
  title?: string;
  resource?: { uri?: string; text?: string; mimeType?: string };
}

export interface McpCallResult {
  content?: McpContent[];
  structuredContent?: unknown;
  isError?: boolean;
}

export class McpError extends Error {
  readonly userFacing = true;
  constructor(
    message: string,
    public readonly code: 'auth' | 'network' | 'protocol' | 'tool' | 'timeout',
  ) {
    super(message);
  }
}

interface Session {
  id: string | null;
  protocolVersion: string;
}

interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** "text/event-stream" govdesindeki "data:" satirlarini JSON mesajlarina cevirir. */
export function parseSse(body: string): JsonRpcMessage[] {
  const out: JsonRpcMessage[] = [];
  for (const block of body.replace(/\r\n/g, '\n').split('\n\n')) {
    const data = block
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).replace(/^ /, ''))
      .join('\n');
    if (!data) continue;
    try {
      const parsed = JSON.parse(data) as JsonRpcMessage | JsonRpcMessage[];
      if (Array.isArray(parsed)) out.push(...parsed);
      else out.push(parsed);
    } catch {
      // yorum satiri ya da bozuk parca: yok say
    }
  }
  return out;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface McpClientOptions {
  url: string;
  token?: string;
  /** Uzun arastirmalar dakikalar surebilir. */
  timeoutMs?: number;
  fetchImpl?: FetchLike;
  clientName?: string;
}

export class McpClient {
  private session: Session | null = null;
  private nextId = 1;
  private readonly fetchImpl: FetchLike;

  constructor(private readonly opts: McpClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => fetch(url, init));
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...extra,
    };
    if (this.opts.token) h.Authorization = /^(Bearer|Basic) /i.test(this.opts.token) ? this.opts.token : `Bearer ${this.opts.token}`;
    if (this.session?.id) h['Mcp-Session-Id'] = this.session.id;
    if (this.session) h['MCP-Protocol-Version'] = this.session.protocolVersion;
    return h;
  }

  private async post(payload: object, timeoutMs: number): Promise<{ res: Response; body: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(this.opts.url, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (controller.signal.aborted) throw new McpError(tx('MCP sunucusu zamanında cevap vermedi.'), 'timeout');
      throw new McpError(tx('MCP sunucusuna bağlanılamadı: {0}', e instanceof Error ? e.message : String(e)), 'network');
    }
    try {
      const body = await res.text();
      return { res, body };
    } catch (e) {
      if (controller.signal.aborted) throw new McpError(tx('MCP sunucusu zamanında cevap vermedi.'), 'timeout');
      throw new McpError(tx('MCP yanıtı okunamadı: {0}', e instanceof Error ? e.message : String(e)), 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Ayni anda gelen birden fazla soru icin baglanti tek sefer kurulur. */
  private initializing: Promise<unknown> | null = null;

  private ensureSession(): Promise<unknown> {
    if (!this.initializing) {
      this.initializing = this.initialize().finally(() => {
        this.initializing = null;
      });
    }
    return this.initializing;
  }

  private async request<T>(method: string, params: object | undefined, timeoutMs: number, retried = false): Promise<T> {
    if (!this.session && method !== 'initialize') await this.ensureSession();
    const id = this.nextId++;
    const { res, body } = await this.post({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }, timeoutMs);

    if (res.status === 401 || res.status === 403) {
      throw new McpError(tx('MCP sunucusu erişimi reddetti. Erişim belirtecini (token) kontrol edin.'), 'auth');
    }
    // Oturum suresi dolmus: bir kez yeniden baglan.
    if (res.status === 404 && this.session?.id && !retried && method !== 'initialize') {
      this.session = null;
      return this.request<T>(method, params, timeoutMs, true);
    }
    if (!res.ok) {
      throw new McpError(tx('MCP sunucusu hata döndürdü ({0}). {1}', res.status, body.slice(0, 200)), 'protocol');
    }

    if (method === 'initialize') {
      const sid = res.headers.get('mcp-session-id');
      this.session = { id: sid, protocolVersion: MCP_PROTOCOL_VERSION };
    }

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    let messages: JsonRpcMessage[];
    if (ctype.includes('text/event-stream')) {
      messages = parseSse(body);
    } else {
      try {
        const parsed = JSON.parse(body) as JsonRpcMessage | JsonRpcMessage[];
        messages = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        throw new McpError(tx('MCP sunucusunun yanıtı anlaşılamadı.'), 'protocol');
      }
    }
    const reply = messages.find((m) => m.id === id && (m.result !== undefined || m.error));
    if (!reply) throw new McpError(tx('MCP sunucusu bu isteğe cevap vermedi.'), 'protocol');
    if (reply.error) throw new McpError(tx('MCP hatası: {0}', reply.error.message), 'protocol');
    return reply.result as T;
  }

  async initialize(): Promise<{ serverName: string; protocolVersion: string }> {
    this.session = null;
    const result = await this.request<{ protocolVersion?: string; serverInfo?: { name?: string } }>(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: this.opts.clientName ?? 'hatt', version: '1.0.0' },
      },
      30_000,
    );
    // request() oturumu kurdu; TypeScript bunu bilemedigi icin acikca okuyoruz.
    const sess = this.session as Session | null;
    if (sess && result.protocolVersion) sess.protocolVersion = result.protocolVersion;
    // Bildirim: cevap beklenmez (sunucu 202 dondurur).
    try {
      await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, 15_000);
    } catch {
      // bazi sunucular bu bildirimi beklemez
    }
    return { serverName: result.serverInfo?.name ?? '', protocolVersion: sess?.protocolVersion ?? MCP_PROTOCOL_VERSION };
  }

  async listTools(): Promise<McpToolInfo[]> {
    const tools: McpToolInfo[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await this.request<{ tools?: McpToolInfo[]; nextCursor?: string }>(
        'tools/list',
        cursor ? { cursor } : {},
        30_000,
      );
      tools.push(...(r.tools ?? []));
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    return this.request<McpCallResult>('tools/call', { name, arguments: args }, this.opts.timeoutMs ?? 300_000);
  }
}
