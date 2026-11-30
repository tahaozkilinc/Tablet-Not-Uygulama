/**
 * ChatGPT (OpenAI) saglayicisi: kullanici ayarlardan "ChatGPT" secerse
 * kullanilir. Claude saglayicisiyla ayni girdi/cikti tiplerini paylasir.
 */
import OpenAI from 'openai';

import { explainProviderError } from './keys';
import { zodTextFormat } from 'openai/helpers/zod';

import { AiError } from './claude';
import { ANALYZE_SYSTEM, ANSWER_SYSTEM, analyzeUserText, answerUserText, legendText } from './prompts';
import { type AnalysisResult, AnalysisSchema, type AnalyzeInput, type AnswerInput, type AnswerResult } from './schema';
import { tx } from '../i18n';

export function makeOpenAiClient(apiKey: string): OpenAI {
  return new OpenAI({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 });
}

export function toOpenAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof OpenAI.APIConnectionError) {
    return new AiError(tx('İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.'), 'network');
  }
  if (err instanceof OpenAI.APIError) {
    // OpenAI kredisi bitince 429 + "insufficient_quota" doner; bu bir yogunluk degil, kredi sorunudur.
    const ex = explainProviderError('openai', { status: err.status, message: err.message, code: err.code, type: err.type });
    const code = ex.kind === 'quota' ? 'quota' : ex.kind === 'auth' ? 'auth' : ex.kind === 'busy' ? 'rate' : 'other';
    return new AiError(ex.message, code);
  }
  return new AiError(err instanceof Error ? err.message : String(err), 'other');
}

export async function analyzeWithOpenAi(client: OpenAI, input: AnalyzeInput): Promise<AnalysisResult> {
  const content: OpenAI.Responses.ResponseInputContent[] = [];
  const sheet = input.personal.calibrationSheet;
  if (sheet) {
    content.push({ type: 'input_image', image_url: `data:image/png;base64,${sheet.png}`, detail: 'high' });
    content.push({ type: 'input_text', text: legendText(sheet.legend) });
  }
  for (const img of input.pageImages) {
    content.push({ type: 'input_image', image_url: `data:image/png;base64,${img}`, detail: 'high' });
  }
  content.push({ type: 'input_text', text: analyzeUserText(input) });
  try {
    const response = await client.responses.parse({
      model: input.model,
      instructions: ANALYZE_SYSTEM,
      input: [{ role: 'user', content }],
      text: { format: zodTextFormat(AnalysisSchema, 'note_analysis') },
    });
    if (!response.output_parsed) throw new AiError(tx('Yapay zekadan geçerli bir yanıt alınamadı.'), 'bad_output');
    return response.output_parsed;
  } catch (err) {
    throw toOpenAiError(err);
  }
}

export async function answerWithOpenAi(client: OpenAI, input: AnswerInput): Promise<AnswerResult> {
  const tools: OpenAI.Responses.Tool[] = [];
  if (input.webSearch) tools.push({ type: 'web_search' });
  for (const s of input.mcpServers) {
    tools.push({
      type: 'mcp',
      server_label: s.name,
      server_url: s.url,
      require_approval: 'never',
      ...(s.token ? { authorization: s.token } : {}),
    });
  }
  try {
    const response = await client.responses.create({
      model: input.model,
      instructions: ANSWER_SYSTEM,
      input: answerUserText(input),
      tools: tools.length ? tools : undefined,
    });
    const sources = new Map<string, string>();
    for (const item of response.output) {
      if (item.type !== 'message') continue;
      for (const part of item.content) {
        if (part.type !== 'output_text') continue;
        for (const a of part.annotations) {
          if (a.type === 'url_citation') sources.set(a.url, a.title || a.url);
        }
      }
    }
    const answer = response.output_text.trim();
    if (!answer) throw new AiError(tx('Boş yanıt döndü.'), 'bad_output');
    return { answer, sources: [...sources.entries()].slice(0, 6).map(([url, title]) => ({ url, title })) };
  } catch (err) {
    throw toOpenAiError(err);
  }
}
