/**
 * Arastirmayi MCP uzerinden kullanicinin sectigi yapay zekaya devretme.
 *
 * Akis: nottaki soru + baglam (not, kisi) -> secilen MCP aracina gonderilir
 * -> o yapay zeka arastirir ve cevaplar -> Hatt cevabi sadelestirip
 * kaynaklariyla birlikte notun yanina yazar.
 *
 * Bu dosyadaki yardimcilar saftir (React Native'e bagli degildir) ve test edilir.
 */
import type { JsonSchema, McpCallResult, McpToolInfo } from './mcpClient';
import { tx } from '../i18n';

export interface ResearchPromptInput {
  question: string;
  kind: 'question' | 'research';
  noteTitle: string;
  noteText: string;
  now: string;
  profile: { name: string; role: string; about: string };
  glossary: string[];
  /** false ise sadece soru gider (not icerigi paylasilmaz). */
  sendContext: boolean;
}

/** Disaridaki yapay zekaya gidecek metin: soru + onu dogru anlamasi icin baglam. */
export function buildResearchPrompt(i: ResearchPromptInput): string {
  // "Istatistiki verileri arastir" gibi zaten talimat olan satirlara tekrar "arastir" eklenmez.
  const isInstruction = /araştır|arastir|incele|öğren|ogren|kontrol et|bak\b|bul\b/i.test(i.question);
  const head = i.kind === 'research' && !isInstruction ? tx('Şunu araştır: {0}', i.question) : i.question;
  const lines = [head, ''];
  if (i.sendContext) {
    lines.push(tx('Bağlam (bu soru bir toplantı notundan geliyor):'));
    lines.push(tx('- Not başlığı: {0}', i.noteTitle));
    const who = [i.profile.name, i.profile.role].filter(Boolean).join(', ');
    if (who) lines.push(tx('- Soran kişi: {0}', who));
    if (i.profile.about) lines.push(tx('- İlgi alanları: {0}', i.profile.about));
    if (i.glossary.length) lines.push(tx('- Sık geçen terimler: {0}', i.glossary.slice(0, 40).join(', ')));
    lines.push(tx('- Tarih: {0}', i.now));
    const note = i.noteText.trim();
    if (note) {
      lines.push('', tx('Not metni:'), note.length > 3000 ? note.slice(0, 3000) + ' ...' : note);
    }
    lines.push('');
  }
  lines.push(
    tx('Türkçe, kısa ve net cevap ver: önce 1-2 cümlelik doğrudan cevap, sonra önemli rakamlar, tarihler ve maddeler. Kullandığın kaynakların bağlantılarını ekle.'),
  );
  return lines.join('\n');
}

/**
 * MCP adresi guvenli mi? Erisim belirteci baglantiyla gittigi icin sifresiz
 * (http) adres kabul edilmez; tek istisna gelistirme icin bu cihazin kendisi.
 */
export function isAllowedMcpUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return !!u.hostname;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  return false;
}

const PREFERRED_ARGS = ['query', 'question', 'prompt', 'q', 'input', 'text', 'message', 'search_query', 'topic', 'request', 'task', 'content'];

function isType(s: JsonSchema | undefined, t: string): boolean {
  if (!s?.type) return false;
  return Array.isArray(s.type) ? s.type.includes(t) : s.type === t;
}

function looksLikeMessages(s: JsonSchema | undefined): boolean {
  if (!isType(s, 'array')) return false;
  const props = s?.items?.properties ?? {};
  return 'role' in props && 'content' in props;
}

/** Soru metninin aracin hangi alanina yazilacagini bulur. */
export function detectArgName(schema: JsonSchema | undefined): string {
  const props = schema?.properties ?? {};
  const names = Object.keys(props);
  if ('messages' in props && (looksLikeMessages(props.messages) || isType(props.messages, 'array'))) return 'messages';
  for (const p of PREFERRED_ARGS) if (p in props && isType(props[p], 'string')) return p;
  for (const p of PREFERRED_ARGS) if (p in props) return p;
  const required = schema?.required ?? [];
  const reqString = required.find((r) => isType(props[r], 'string'));
  if (reqString) return reqString;
  const anyString = names.find((n) => isType(props[n], 'string'));
  return anyString ?? 'query';
}

/** Aracin girdi semasina gore cagri argumanlarini olusturur. */
export function buildArguments(schema: JsonSchema | undefined, prompt: string, override?: string): Record<string, unknown> {
  const props = schema?.properties ?? {};
  const arg = override?.trim() || detectArgName(schema);
  const args: Record<string, unknown> = {};
  // Zorunlu alanlardan varsayilan degeri olanlari doldur.
  for (const r of schema?.required ?? []) {
    if (r !== arg && props[r]?.default !== undefined) args[r] = props[r].default;
  }
  if (arg === 'messages' || looksLikeMessages(props[arg])) {
    args[arg] = [{ role: 'user', content: prompt }];
  } else {
    args[arg] = prompt;
  }
  return args;
}

const TOOL_PRIORITY = ['research', 'ask', 'answer', 'chat', 'search', 'query', 'question'];

/** Bir sunucunun araclari arasindan arastirmaya en uygun olani tahmin eder. */
export function pickDefaultTool(tools: McpToolInfo[]): string | null {
  if (tools.length === 0) return null;
  for (const key of TOOL_PRIORITY) {
    const hit = tools.find((t) => t.name.toLowerCase().includes(key));
    if (hit) return hit.name;
  }
  return tools[0].name;
}

const URL_RE = /https?:\/\/[^\s)\]>"'<]+/g;

function hostOf(url: string): string {
  const m = url.match(/^https?:\/\/([^/]+)/);
  return m ? m[1].replace(/^www\./, '') : url;
}

/**
 * Disaridan gelen markdown cevabini paneldeki duz metne uygun hale getirir:
 * basliklar, kalin/italik isaretleri ve [metin](adres) baglantilari sadelesir.
 */
export function cleanMarkdown(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, ''))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/^\s*[*+]\s+/gm, '- ')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .replace(/\[(\d+)\]/g, '[$1]')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ResearchAnswer {
  answer: string;
  sources: { title: string; url: string }[];
}

/** MCP aracinin sonucundan cevap metnini ve kaynaklari cikarir. */
export function extractAnswer(result: McpCallResult): ResearchAnswer {
  const parts: string[] = [];
  const sources = new Map<string, string>();
  for (const c of result.content ?? []) {
    if (c.type === 'text' && c.text) parts.push(c.text);
    else if (c.type === 'resource' && c.resource?.text) parts.push(c.resource.text);
    else if (c.type === 'resource_link' && c.uri && /^https?:/.test(c.uri)) sources.set(c.uri, c.title || c.name || hostOf(c.uri));
  }
  if (parts.length === 0 && result.structuredContent != null) {
    const sc = result.structuredContent as Record<string, unknown>;
    const field = ['answer', 'result', 'text', 'content', 'response', 'output'].find((k) => typeof sc[k] === 'string');
    parts.push(field ? (sc[field] as string) : JSON.stringify(sc, null, 2));
    const cites = (sc.citations ?? sc.sources) as unknown;
    if (Array.isArray(cites)) {
      for (const c of cites) {
        const url = typeof c === 'string' ? c : (c as { url?: string })?.url;
        if (url && /^https?:/.test(url)) sources.set(url, (c as { title?: string })?.title || hostOf(url));
      }
    }
  }
  const raw = parts.join('\n\n').trim();
  if (result.isError) throw new Error(raw || tx('MCP aracı hata döndürdü.'));
  // Markdown baglantilarindan basliklari al, sonra duz adresleri topla.
  for (const m of raw.matchAll(/\[([^\]]+)\]\((https?:[^)]+)\)/g)) {
    if (!sources.has(m[2])) sources.set(m[2], m[1]);
  }
  for (const u of raw.match(URL_RE) ?? []) {
    const url = u.replace(/[.,;:]+$/, '');
    if (!sources.has(url)) sources.set(url, hostOf(url));
  }
  const answer = cleanMarkdown(raw);
  if (!answer) throw new Error(tx('MCP aracı boş cevap döndürdü.'));
  return {
    answer,
    sources: [...sources.entries()].slice(0, 8).map(([url, title]) => ({ url, title })),
  };
}

/**
 * Sorulari kimin cevaplayacagi. MCP yalnizca bir baglanti ve araci gercekten
 * secilmisse kullanilir; aksi halde notu okuyan yapay zeka web aramasiyla
 * cevaplar. Boylece hicbir sey ayarlamayan kullanici da cevap alir.
 */
export function effectiveResearchMode(
  research: { mode: 'mcp' | 'builtin'; serverId: string | null; tool: string | null },
  servers: { id: string }[],
): 'mcp' | 'builtin' {
  if (research.mode !== 'mcp' || !research.tool) return 'builtin';
  return servers.some((s) => s.id === research.serverId) ? 'mcp' : 'builtin';
}
