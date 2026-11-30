/**
 * Kullanicinin yapistirdigi API anahtarini temizler ve bicimini denetler.
 * En sik kurulum hatalari: anahtarin sonunda bosluk / satir sonu kalmasi,
 * Claude yerine OpenAI anahtari (ya da tersi) girilmesi, eksik kopyalama.
 */
import { tx } from '../i18n';
export type KeyProvider = 'gemini' | 'claude' | 'openai' | 'server';

export class KeyFormatError extends Error {
  readonly userFacing = true;
}

export function cleanApiKey(provider: KeyProvider, raw: string): string {
  // Kopyalarken gelen bosluk, satir sonu, tirnak ve gorunmez karakterler atilir.
  const key = raw.replace(/[\s"'`​-‍﻿]/g, '');
  if (!key) return '';
  // Google anahtarlari eskiden "AIza", yenileri "AQ." ile baslar. Google bicimi
  // degistirebildigi icin baska bir baslangic reddedilmez; anahtari asil
  // dogrulayan "Kaydet ve test et" ile yapilan gercek istektir.
  const looksGemini = /^(AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_.-]{30,})$/.test(key);
  if (provider === 'gemini') {
    if (key.startsWith('sk-')) {
      throw new KeyFormatError(tx('Bu bir Claude ya da ChatGPT anahtarı. Üstteki seçimden doğru yapay zekayı seçin.'));
    }
    if (key.length < 30 || !/^[0-9A-Za-z_.-]+$/.test(key)) {
      throw new KeyFormatError(tx('Anahtar eksik ya da hatalı kopyalanmış görünüyor. aistudio.google.com/apikey adresinden anahtarın tamamını kopyalayıp yeniden yapıştırın.'));
    }
  }
  if (provider !== 'gemini' && provider !== 'server' && looksGemini) {
    throw new KeyFormatError(tx('Bu bir Google Gemini anahtarı. Üstteki seçimden Gemini\'yi seçin.'));
  }
  if (provider === 'claude') {
    if (/^sk-(proj-)?[A-Za-z0-9_-]{20,}$/.test(key) && !key.startsWith('sk-ant-')) {
      throw new KeyFormatError(tx('Bu bir OpenAI (ChatGPT) anahtarına benziyor. Üstteki seçimden ChatGPT\'yi seçin ya da Anthropic anahtarı girin.'));
    }
    if (!key.startsWith('sk-ant-')) {
      throw new KeyFormatError(tx('Anthropic API anahtarı "sk-ant-" ile başlar. console.anthropic.com > API Keys bölümünden anahtarın tamamını kopyalayın.'));
    }
    if (key.length < 40) throw new KeyFormatError(tx('Anahtar eksik kopyalanmış görünüyor. Tamamını kopyalayıp yeniden yapıştırın.'));
  }
  if (provider === 'openai') {
    if (key.startsWith('sk-ant-')) {
      throw new KeyFormatError(tx('Bu bir Anthropic (Claude) anahtarı. Üstteki seçimden Claude\'u seçin.'));
    }
    if (!key.startsWith('sk-')) throw new KeyFormatError(tx('OpenAI API anahtarı "sk-" ile başlar. platform.openai.com > API keys bölümünden kopyalayın.'));
    if (key.length < 30) throw new KeyFormatError(tx('Anahtar eksik kopyalanmış görünüyor. Tamamını kopyalayıp yeniden yapıştırın.'));
  }
  if (!/^[\x21-\x7E]+$/.test(key)) throw new KeyFormatError(tx('Anahtarda geçersiz karakter var. Yeniden kopyalayıp yapıştırın.'));
  return key;
}

/** Saglayicinin dondurdugu hatayi, kullanicinin ne yapmasi gerektigini soyleyen mesaja cevirir. */
export function explainProviderError(
  provider: 'claude' | 'openai' | 'gemini',
  e: { status?: number; message?: string; code?: string | null; type?: string | null },
): { message: string; kind: 'quota' | 'auth' | 'model' | 'busy' | 'other' } {
  const text = `${e.message ?? ''} ${e.code ?? ''} ${e.type ?? ''}`.toLowerCase();
  if (provider === 'gemini') {
    if (e.status === 429 || /resource_exhausted|quota/.test(text)) {
      return {
        kind: 'quota',
        message: tx('Gemini ücretsiz kullanım hakkı şimdilik doldu. Birkaç dakika sonra tekrar denenecek; günlük sınır gece yenilenir.'),
      };
    }
    if (/location is not supported|user location|failed_precondition/.test(text)) {
      return { kind: 'auth', message: tx('Gemini ücretsiz kullanımı bulunduğunuz bölgede açık değil. Ayarlar\'dan Claude ya da ChatGPT seçebilirsiniz.') };
    }
    if (e.status === 401 || e.status === 403 || /api key not valid|api_key_invalid|permission_denied|unauthenticated/.test(text)) {
      return { kind: 'auth', message: tx('Gemini anahtarı geçersiz. aistudio.google.com/apikey adresinden yeni bir ücretsiz anahtar alıp tamamını yapıştırın.') };
    }
  }
  const console_ = provider === 'claude' ? 'console.anthropic.com' : provider === 'gemini' ? 'aistudio.google.com' : 'platform.openai.com';
  if (/credit balance|insufficient_quota|exceeded your current quota|billing/.test(text)) {
    return {
      kind: 'quota',
      message:
        provider === 'claude'
          ? tx('Anthropic hesabınızda kredi yok. console.anthropic.com > Billing bölümünden kredi yükleyin (5 dolar yeterli). claude.ai aboneliği API kredisi sayılmaz.')
          : tx('OpenAI hesabınızda kredi yok. platform.openai.com > Billing bölümünden kredi yükleyin. ChatGPT Plus aboneliği API kredisi sayılmaz.'),
    };
  }
  if (e.status === 401 || /invalid x-api-key|invalid_api_key|incorrect api key|authentication/.test(text)) {
    return { kind: 'auth', message: tx('Anahtar geçersiz ya da silinmiş. {0} adresinden yeni bir anahtar oluşturup tamamını yapıştırın.', console_) };
  }
  if (e.status === 403) {
    return { kind: 'auth', message: tx('Bu anahtarın yetkisi yok. {0} adresinde anahtarın ve çalışma alanının izinlerini kontrol edin.', console_) };
  }
  if (e.status === 404 || /model.*not found|does not exist|model_not_found/.test(text)) {
    return { kind: 'model', message: tx('Seçili model bu hesapta kullanılamıyor. Ayarlar > Model alanını varsayılana döndürün.') };
  }
  if (e.status === 429) {
    return { kind: 'busy', message: tx('Hesabınızın dakikalık istek sınırı doldu. Biraz sonra tekrar denenecek.') };
  }
  if (e.status === 529 || e.status === 503 || /overloaded/.test(text)) {
    return { kind: 'busy', message: tx('Yapay zeka hizmeti şu an çok yoğun. Biraz sonra tekrar denenecek.') };
  }
  const detail = (e.message ?? '').replace(/\s+/g, ' ').slice(0, 140);
  return { kind: 'other', message: tx('Yapay zeka hatası ({0}){1}', e.status ?? '?', detail ? `: ${detail}` : '') };
}
