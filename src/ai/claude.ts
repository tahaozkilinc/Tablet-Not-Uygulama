/**
 * Claude (Anthropic) saglayicisi. Hem uygulama (kendi anahtarinizla) hem de
 * server/ klasorundeki sunucu bu dosyayi kullanir; React Native'e bagli degildir.
 *
 * - Okuma: Claude Opus 5.5 gorsel girdi + yapilandirilmis cikti (JSON sema).
 * - Cevaplama: web aramasi ve istege bagli MCP sunuculari (Gmail, Drive,
 *   Notion vb. uzak MCP sunuculari) ile.
 * - Guvenlik filtresi bir istegi reddederse sunucu tarafli yedek model devreye
 *   girer (fallbacks: "default").
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';

import { explainProviderError } from './keys';
import { ANALYZE_SYSTEM, ANSWER_SYSTEM, analyzeUserText, answerUserText, legendText } from './prompts';
import { ANALYSIS_JSON_SCHEMA, type AnalysisResult, type AnalyzeInput, type AnswerInput, type AnswerResult, parseAnalysis } from './schema';
import { tx } from '../i18n';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MCP_BETA = 'mcp-client-2025-11-20';

export class AiError extends Error {
  /** Mesaj kullaniciya gosterilecek sekilde yazilmistir (bkz. lib/errors.ts). */
  readonly userFacing = true;
  constructor(
    message: string,
    public readonly code: 'auth' | 'rate' | 'refusal' | 'network' | 'bad_output' | 'payment' | 'quota' | 'guest' | 'busy' | 'other',
    /** 'busy': sunucunun onerdigi yeniden deneme suresi (saniye). */
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export function makeClaudeClient(apiKey: string, baseURL?: string): Anthropic {
  return new Anthropic({
    apiKey,
    baseURL,
    // Uygulama icinde kullanicinin kendi anahtariyla calisirken gerekir.
    // Herkese acik dagitimda anahtar uygulamaya konmaz; server/ kullanilir.
    dangerouslyAllowBrowser: true,
    maxRetries: 2,
    timeout: 120_000,
  });
}

const KIND_CODE = { quota: 'quota', auth: 'auth', busy: 'rate', model: 'other', other: 'other' } as const;

export function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.APIConnectionError) {
    return new AiError(tx('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.'), 'network');
  }
  if (err instanceof Anthropic.APIError) {
    // Kredi bitti, anahtar gecersiz, model yok, yogunluk: kullaniciya ne yapacagini soyleyen mesaj.
    const body = err.error as { error?: { message?: string; type?: string } } | undefined;
    const ex = explainProviderError('claude', { status: err.status, message: body?.error?.message ?? err.message, type: body?.error?.type });
    return new AiError(ex.message, KIND_CODE[ex.kind]);
  }
  return new AiError(err instanceof Error ? err.message : String(err), 'other');
}

export async function analyzeWithClaude(client: Anthropic, input: AnalyzeInput): Promise<AnalysisResult> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  const sheet = input.personal.calibrationSheet;
  if (sheet) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: sheet.png } });
    // Sistem talimati + referans sayfasi her istekte aynidir: onbellege al.
    content.push({ type: 'text', text: legendText(sheet.legend), cache_control: { type: 'ephemeral' } });
  }
  for (const img of input.pageImages) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: img } });
  }
  content.push({ type: 'text', text: analyzeUserText(input) });

  try {
    const response = await client.beta.messages.parse({
      model: input.model,
      max_tokens: 16000,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      system: [{ type: 'text', text: ANALYZE_SYSTEM, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(ANALYSIS_JSON_SCHEMA) },
      messages: [{ role: 'user', content }],
    });
    if (response.stop_reason === 'refusal') {
      throw new AiError(tx('Bu sayfa güvenlik filtresine takıldı ve okunamadı.'), 'refusal');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AiError(tx('Not çok uzun; yanıt yarıda kesildi. Notu bölmeyi deneyin.'), 'bad_output');
    }
    // JSON semaya uygun mu: alanlar ve turler ayrica dogrulanir.
    const parsed = parseAnalysis(response.parsed_output);
    if (!parsed) throw new AiError(tx('Yapay zekadan geçerli bir yanıt alınamadı.'), 'bad_output');
    return parsed;
  } catch (err) {
    throw toAiError(err);
  }
}

export async function answerWithClaude(client: Anthropic, input: AnswerInput): Promise<AnswerResult> {
  const tools: Anthropic.Beta.BetaToolUnion[] = [];
  if (input.webSearch) {
    tools.push({ type: 'web_search_20260209', name: 'web_search', max_uses: 5 });
  }
  const mcpServers: Anthropic.Beta.BetaRequestMCPServerURLDefinition[] = input.mcpServers.map((s) => ({
    type: 'url',
    url: s.url,
    name: s.name,
    ...(s.token ? { authorization_token: s.token } : {}),
  }));
  for (const s of mcpServers) tools.push({ type: 'mcp_toolset', mcp_server_name: s.name });
  const betas: Anthropic.Beta.AnthropicBeta[] = [FALLBACK_BETA];
  if (mcpServers.length) betas.push(MCP_BETA);

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: answerUserText(input) }];
  try {
    let response: Anthropic.Beta.BetaMessage | null = null;
    // Sunucu tarafli araclar (web aramasi, MCP) uzun surerse yanit "pause_turn"
    // ile durur; ayni konusmayi geri gondererek devam ettiririz.
    for (let i = 0; i < 4; i++) {
      response = await client.beta.messages.create({
        model: input.model,
        max_tokens: 16000,
        betas,
        fallbacks: 'default',
        system: ANSWER_SYSTEM,
        output_config: { effort: 'medium' },
        tools: tools.length ? tools : undefined,
        mcp_servers: mcpServers.length ? mcpServers : undefined,
        messages,
      });
      if (response.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: response.content });
    }
    if (!response) throw new AiError(tx('Yanıt alınamadı.'), 'other');
    if (response.stop_reason === 'refusal') {
      throw new AiError(tx('Bu soru güvenlik filtresine takıldı ve cevaplanamadı.'), 'refusal');
    }
    const texts: string[] = [];
    const sources = new Map<string, string>();
    for (const block of response.content) {
      if (block.type === 'text') {
        texts.push(block.text);
        for (const c of block.citations ?? []) {
          if (c.type === 'web_search_result_location') sources.set(c.url, c.title ?? c.url);
        }
      }
    }
    const answer = texts.join('').trim();
    if (!answer) throw new AiError(tx('Boş yanıt döndü.'), 'bad_output');
    return {
      answer,
      sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })),
    };
  } catch (err) {
    throw toAiError(err);
  }
}
