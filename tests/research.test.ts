import { describe, expect, it } from 'vitest';

import { buildArguments, buildResearchPrompt, cleanMarkdown, detectArgName, effectiveResearchMode, extractAnswer, pickDefaultTool } from '@/ai/research';

describe('detectArgName / buildArguments', () => {
  it('uses a query field', () => {
    const schema = { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] };
    expect(detectArgName(schema)).toBe('query');
    expect(buildArguments(schema, 'KDV?')).toEqual({ query: 'KDV?' });
  });
  it('sends chat style messages when the tool expects them', () => {
    const schema = {
      type: 'object',
      properties: { messages: { type: 'array', items: { type: 'object', properties: { role: { type: 'string' }, content: { type: 'string' } } } } },
      required: ['messages'],
    };
    expect(buildArguments(schema, 'KDV?')).toEqual({ messages: [{ role: 'user', content: 'KDV?' }] });
  });
  it('falls back to the first required string field', () => {
    const schema = { type: 'object', properties: { lang: { type: 'string', default: 'tr' }, soru: { type: 'string' } }, required: ['soru'] };
    expect(detectArgName(schema)).toBe('soru');
  });
  it('honours a manual override and fills required defaults', () => {
    const schema = { type: 'object', properties: { depth: { type: 'number', default: 2 }, topic: { type: 'string' } }, required: ['depth', 'topic'] };
    expect(buildArguments(schema, 'x', 'topic')).toEqual({ depth: 2, topic: 'x' });
  });
  it('defaults to query when there is no schema', () => {
    expect(buildArguments(undefined, 'x')).toEqual({ query: 'x' });
  });
});

describe('pickDefaultTool', () => {
  it('prefers research and ask tools', () => {
    expect(pickDefaultTool([{ name: 'list_files' }, { name: 'perplexity_search' }, { name: 'perplexity_ask' }])).toBe('perplexity_ask');
    expect(pickDefaultTool([{ name: 'deep_research' }, { name: 'ask' }])).toBe('deep_research');
    expect(pickDefaultTool([{ name: 'foo' }])).toBe('foo');
    expect(pickDefaultTool([])).toBeNull();
  });
});

describe('extractAnswer', () => {
  it('joins text parts, cleans markdown and collects sources', () => {
    const r = extractAnswer({
      content: [
        { type: 'text', text: '## Cevap\n**KDV** katma değer vergisidir. Bkz. [GİB](https://www.gib.gov.tr/kdv) ve https://example.com/x.' },
        { type: 'resource_link', uri: 'https://mevzuat.gov.tr', name: 'Mevzuat' },
      ],
    });
    expect(r.answer).toBe('Cevap\nKDV katma değer vergisidir. Bkz. GİB ve https://example.com/x.');
    expect(r.sources).toEqual([
      { url: 'https://mevzuat.gov.tr', title: 'Mevzuat' },
      { url: 'https://www.gib.gov.tr/kdv', title: 'GİB' },
      { url: 'https://example.com/x', title: 'example.com' },
    ]);
  });
  it('reads structuredContent when there is no text', () => {
    const r = extractAnswer({ structuredContent: { answer: 'Yüzde 20', citations: ['https://a.com'] } });
    expect(r.answer).toBe('Yüzde 20');
    expect(r.sources).toEqual([{ url: 'https://a.com', title: 'a.com' }]);
  });
  it('throws on tool errors', () => {
    expect(() => extractAnswer({ isError: true, content: [{ type: 'text', text: 'kota doldu' }] })).toThrow('kota doldu');
  });
});

describe('cleanMarkdown', () => {
  it('turns star bullets into dashes and drops emphasis', () => {
    expect(cleanMarkdown('* bir\n* *iki*\n\n\n\nüç')).toBe('- bir\n- iki\n\nüç');
  });
});

describe('buildResearchPrompt', () => {
  const base = {
    question: 'KDV ne demek?',
    kind: 'question' as const,
    noteTitle: 'Bütçe toplantısı',
    noteText: 'KDV ne demek?\nRapor cuma',
    now: '29 Kasım 2026',
    profile: { name: 'Taha', role: 'Finans', about: 'vergi' },
    glossary: ['KDV'],
  };
  it('includes context when allowed', () => {
    const p = buildResearchPrompt({ ...base, sendContext: true });
    expect(p.startsWith('KDV ne demek?')).toBe(true);
    expect(p).toContain('Not başlığı: Bütçe toplantısı');
    expect(p).toContain('Soran kişi: Taha, Finans');
    expect(p).toContain('Rapor cuma');
  });
  it('sends only the question when context is off', () => {
    const p = buildResearchPrompt({ ...base, kind: 'research', sendContext: false });
    expect(p.startsWith('Şunu araştır: KDV ne demek?')).toBe(true);
    expect(p).not.toContain('Bütçe toplantısı');
    expect(p).not.toContain('Taha');
  });
  it('does not repeat the instruction when the line already says araştır', () => {
    const p = buildResearchPrompt({ ...base, question: 'İstatistiki verileri araştır', kind: 'research', sendContext: false });
    expect(p.startsWith('İstatistiki verileri araştır')).toBe(true);
  });
});

describe('effectiveResearchMode', () => {
  const servers = [{ id: 'm1' }];
  it('uses MCP only when a server and a tool are selected', () => {
    expect(effectiveResearchMode({ mode: 'mcp', serverId: 'm1', tool: 'ask' }, servers)).toBe('mcp');
  });
  it('falls back to the reading AI when MCP is not set up', () => {
    expect(effectiveResearchMode({ mode: 'mcp', serverId: null, tool: null }, servers)).toBe('builtin');
    expect(effectiveResearchMode({ mode: 'mcp', serverId: 'm1', tool: null }, servers)).toBe('builtin');
    expect(effectiveResearchMode({ mode: 'mcp', serverId: 'gone', tool: 'ask' }, servers)).toBe('builtin');
  });
  it('keeps builtin as builtin', () => {
    expect(effectiveResearchMode({ mode: 'builtin', serverId: 'm1', tool: 'ask' }, servers)).toBe('builtin');
  });
});
