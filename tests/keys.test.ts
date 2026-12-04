/** API anahtari kurulumu: yapistirma hatalari ve saglayici hatalarinin anlasilir mesajlari. */
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';

import { toAiError } from '@/ai/claude';
import { cleanApiKey, explainProviderError, KeyFormatError } from '@/ai/keys';
import { OpenAiConnectionError, OpenAiHttpError, toOpenAiError } from '@/ai/openai';

const CLAUDE = 'sk-ant-api03-' + 'a'.repeat(80);
const OPENAI = 'sk-proj-' + 'b'.repeat(60);

describe('anahtar temizleme ve bicim denetimi', () => {
  it('bosluk, satir sonu, tirnak ve gorunmez karakterleri atar', () => {
    expect(cleanApiKey('claude', `  ${CLAUDE}\n`)).toBe(CLAUDE);
    expect(cleanApiKey('claude', `"${CLAUDE}"`)).toBe(CLAUDE);
    expect(cleanApiKey('claude', `${CLAUDE}​`)).toBe(CLAUDE);
    expect(cleanApiKey('claude', '   ')).toBe('');
  });
  it('yanlis saglayicinin anahtarini yakalar', () => {
    expect(() => cleanApiKey('claude', OPENAI)).toThrow(/OpenAI/);
    expect(() => cleanApiKey('openai', CLAUDE)).toThrow(/Claude/);
  });
  it('eksik ya da bicimsiz anahtari yakalar', () => {
    expect(() => cleanApiKey('claude', 'sk-ant-kisa')).toThrow(KeyFormatError);
    expect(() => cleanApiKey('claude', 'merhaba')).toThrow(/sk-ant-/);
    expect(() => cleanApiKey('openai', 'abc')).toThrow(/sk-/);
  });
  it('sunucu belirtecine dokunmaz (yalnizca temizler)', () => {
    expect(cleanApiKey('server', ' abc123 ')).toBe('abc123');
  });
});

describe('saglayici hatalari anlasilir mesaja cevrilir', () => {
  it('Anthropic kredisi yoksa ne yapilacagini soyler', () => {
    const err = new Anthropic.BadRequestError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, undefined, new Headers());
    const e = toAiError(err);
    expect(e.code).toBe('quota');
    expect(e.message).toMatch(/kredi yok.*Billing/);
    expect(e.message).toMatch(/claude.ai aboneliği/);
  });
  it('gecersiz anahtar', () => {
    const err = new Anthropic.AuthenticationError(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, undefined, new Headers());
    expect(toAiError(err)).toMatchObject({ code: 'auth' });
    expect(toAiError(err).message).toMatch(/console.anthropic.com/);
  });
  it('OpenAI kredisi bitince (429 insufficient_quota) yogunluk degil kredi sorunu der', () => {
    const err = new OpenAiHttpError(429, 'You exceeded your current quota', 'insufficient_quota', 'insufficient_quota');
    const e = toOpenAiError(err);
    expect(e.code).toBe('quota');
    expect(e.message).toMatch(/ChatGPT Plus/);
  });
  it('yogunluk ve baglanti hatalari', () => {
    expect(explainProviderError('claude', { status: 529, message: 'Overloaded' }).kind).toBe('busy');
    expect(toAiError(new Anthropic.APIConnectionError({ message: 'x' })).code).toBe('network');
    expect(toOpenAiError(new OpenAiConnectionError('x')).code).toBe('network');
  });
});
