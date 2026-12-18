import { afterEach, describe, expect, it, vi } from 'vitest';

import { BAD_RESPONSE, friendlyMessage, OFFLINE, STORAGE_FULL, TIMEOUT, UNKNOWN } from '@/lib/errors';

afterEach(() => vi.restoreAllMocks());

describe('friendlyMessage', () => {
  it('tarayici depolama hatalari anlasilir cumleye cevrilir', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const e = Object.assign(new Error("Failed to execute 'setItem' on 'Storage': Setting the value of 'calibration:v1' exceeded the quota."), { name: 'QuotaExceededError' });
    expect(friendlyMessage(e)).toBe(STORAGE_FULL());
    expect(friendlyMessage({ name: 'QuotaExceededError', message: '' })).toBe(STORAGE_FULL());
  });
  it('ag, zaman asimi ve bozuk yanit', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(friendlyMessage(new TypeError('Failed to fetch'))).toBe(OFFLINE());
    expect(friendlyMessage(new Error('Network request failed'))).toBe(OFFLINE());
    expect(friendlyMessage(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))).toBe(TIMEOUT());
    expect(friendlyMessage(new SyntaxError('Unexpected token < in JSON at position 0'))).toBe(BAD_RESPONSE());
  });
  it('uygulamanin kendi Turkce mesajlari oldugu gibi kalir', () => {
    expect(friendlyMessage(new Error('Gemini anahtarı geçersiz. Ayarlar > Yapay zeka bölümünden kontrol edin.'))).toMatch(/^Gemini anahtarı geçersiz/);
  });
  it('taninmayan teknik mesaj yerine genel ve yol gosteren cumle', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(friendlyMessage(new Error('Cannot read properties of undefined (reading x)'))).toBe(UNKNOWN());
    expect(friendlyMessage('weird', 'Not paylaşılamadı.')).toBe('Not paylaşılamadı.');
  });
});
