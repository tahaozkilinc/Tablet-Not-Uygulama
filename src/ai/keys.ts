/**
 * Kullanicinin yapistirdigi API anahtarini temizler ve bicimini denetler.
 * En sik kurulum hatalari: anahtarin sonunda bosluk / satir sonu kalmasi,
 * Claude yerine OpenAI anahtari (ya da tersi) girilmesi, eksik kopyalama.
 */
export type KeyProvider = 'claude' | 'openai' | 'server';

export class KeyFormatError extends Error {}

export function cleanApiKey(provider: KeyProvider, raw: string): string {
  // Kopyalarken gelen bosluk, satir sonu, tirnak ve gorunmez karakterler atilir.
  const key = raw.replace(/[\s"'`​-‍﻿]/g, '');
  if (!key) return '';
  if (provider === 'claude') {
    if (/^sk-(proj-)?[A-Za-z0-9_-]{20,}$/.test(key) && !key.startsWith('sk-ant-')) {
      throw new KeyFormatError('Bu bir OpenAI (ChatGPT) anahtarına benziyor. Üstteki seçimden ChatGPT\'yi seçin ya da Anthropic anahtarı girin.');
    }
    if (!key.startsWith('sk-ant-')) {
      throw new KeyFormatError('Anthropic API anahtarı "sk-ant-" ile başlar. console.anthropic.com > API Keys bölümünden anahtarın tamamını kopyalayın.');
    }
    if (key.length < 40) throw new KeyFormatError('Anahtar eksik kopyalanmış görünüyor. Tamamını kopyalayıp yeniden yapıştırın.');
  }
  if (provider === 'openai') {
    if (key.startsWith('sk-ant-')) {
      throw new KeyFormatError('Bu bir Anthropic (Claude) anahtarı. Üstteki seçimden Claude\'u seçin.');
    }
    if (!key.startsWith('sk-')) throw new KeyFormatError('OpenAI API anahtarı "sk-" ile başlar. platform.openai.com > API keys bölümünden kopyalayın.');
    if (key.length < 30) throw new KeyFormatError('Anahtar eksik kopyalanmış görünüyor. Tamamını kopyalayıp yeniden yapıştırın.');
  }
  if (!/^[\x21-\x7E]+$/.test(key)) throw new KeyFormatError('Anahtarda geçersiz karakter var. Yeniden kopyalayıp yapıştırın.');
  return key;
}

/** Saglayicinin dondurdugu hatayi, kullanicinin ne yapmasi gerektigini soyleyen mesaja cevirir. */
export function explainProviderError(
  provider: 'claude' | 'openai',
  e: { status?: number; message?: string; code?: string | null; type?: string | null },
): { message: string; kind: 'quota' | 'auth' | 'model' | 'busy' | 'other' } {
  const text = `${e.message ?? ''} ${e.code ?? ''} ${e.type ?? ''}`.toLowerCase();
  const console_ = provider === 'claude' ? 'console.anthropic.com' : 'platform.openai.com';
  if (/credit balance|insufficient_quota|exceeded your current quota|billing/.test(text)) {
    return {
      kind: 'quota',
      message:
        provider === 'claude'
          ? 'Anthropic hesabınızda kredi yok. console.anthropic.com > Billing bölümünden kredi yükleyin (5 dolar yeterli). claude.ai aboneliği API kredisi sayılmaz.'
          : 'OpenAI hesabınızda kredi yok. platform.openai.com > Billing bölümünden kredi yükleyin. ChatGPT Plus aboneliği API kredisi sayılmaz.',
    };
  }
  if (e.status === 401 || /invalid x-api-key|invalid_api_key|incorrect api key|authentication/.test(text)) {
    return { kind: 'auth', message: `Anahtar geçersiz ya da silinmiş. ${console_} adresinden yeni bir anahtar oluşturup tamamını yapıştırın.` };
  }
  if (e.status === 403) {
    return { kind: 'auth', message: `Bu anahtarın yetkisi yok. ${console_} adresinde anahtarın ve çalışma alanının izinlerini kontrol edin.` };
  }
  if (e.status === 404 || /model.*not found|does not exist|model_not_found/.test(text)) {
    return { kind: 'model', message: 'Seçili model bu hesapta kullanılamıyor. Ayarlar > Model alanını varsayılana döndürün.' };
  }
  if (e.status === 429) {
    return { kind: 'busy', message: 'Hesabınızın dakikalık istek sınırı doldu. Biraz sonra tekrar denenecek.' };
  }
  if (e.status === 529 || e.status === 503 || /overloaded/.test(text)) {
    return { kind: 'busy', message: 'Yapay zeka hizmeti şu an çok yoğun. Biraz sonra tekrar denenecek.' };
  }
  const detail = (e.message ?? '').replace(/\s+/g, ' ').slice(0, 140);
  return { kind: 'other', message: `Yapay zeka hatası (${e.status ?? '?'})${detail ? `: ${detail}` : ''}` };
}
