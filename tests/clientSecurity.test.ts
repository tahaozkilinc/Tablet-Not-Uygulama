/**
 * Uygulama tarafi guvenlik testleri: oturum saklama, OAuth donus adresi
 * sahteciligi, PDF/e-posta ciktisinda kod enjeksiyonu (XSS), MCP adres
 * kurallari ve abonelik hesabi.
 */
import { describe, expect, it } from 'vitest';

import { isAllowedMcpUrl } from '@/ai/research';
import { AuthCallbackError, matchAuthLink, parseAuthCallback } from '@/lib/authCallback';
import { createChunkedStorage, safeKey } from '@/lib/chunkedStorage';
import { computeEntitlement } from '@/lib/entitlement';
import { buildNoteHtml, esc } from '@/lib/noteHtml';
import type { Note } from '@/lib/types';

function memStore() {
  const m = new Map<string, string>();
  return {
    m,
    store: {
      get: async (k: string) => m.get(k) ?? null,
      set: async (k: string, v: string) => void m.set(k, v),
      del: async (k: string) => void m.delete(k),
    },
  };
}

describe('oturum saklama (parcali guvenli depo)', () => {
  it('buyuk oturumu parcalara boler ve aynen geri okur', async () => {
    const { m, store } = memStore();
    const s = createChunkedStorage(store);
    const session = JSON.stringify({ access_token: 'a'.repeat(3000), refresh_token: 'r'.repeat(500), user: { id: 'x' } });
    await s.setItem('sb-abcd-auth-token', session);
    expect(await s.getItem('sb-abcd-auth-token')).toBe(session);
    for (const [k, v] of m) {
      expect(k).toMatch(/^[A-Za-z0-9._-]+$/);
      expect(v.length).toBeLessThanOrEqual(1800);
    }
  });
  it('kisalan oturumda eski parcalar kalmaz; silince hicbir sey kalmaz', async () => {
    const { m, store } = memStore();
    const s = createChunkedStorage(store);
    await s.setItem('k', 'x'.repeat(5000));
    await s.setItem('k', 'kisa');
    expect(await s.getItem('k')).toBe('kisa');
    expect([...m.keys()].sort()).toEqual(['k.0', 'k.n']);
    await s.removeItem('k');
    expect(m.size).toBe(0);
  });
  it('bozuk / eksik kayit oturum sayilmaz', async () => {
    const { m, store } = memStore();
    const s = createChunkedStorage(store);
    await s.setItem('k', 'y'.repeat(4000));
    m.delete('k.1');
    expect(await s.getItem('k')).toBeNull();
    m.set('k.n', '99999');
    expect(await s.getItem('k')).toBeNull();
  });
  it('anahtar adlari guvenli depo kurallarina uyar', () => {
    expect(safeKey('sb-abc:auth/token')).toBe('sb-abc_auth_token');
  });
});

describe('OAuth donus adresi', () => {
  const redirect = 'hatt://auth/callback';
  it('beklenen adresten gelen kodu kabul eder', () => {
    expect(parseAuthCallback('hatt://auth/callback?code=abc123DEF456', redirect)).toBe('abc123DEF456');
  });
  it('baska adresten gelen kodu reddeder', () => {
    for (const u of ['evil://auth/callback?code=abc123DEF456', 'hatt://auth/callback-evil?code=abc123DEF456', 'https://evil.example/auth/callback?code=abc123DEF456']) {
      expect(() => parseAuthCallback(u, redirect), u).toThrow(AuthCallbackError);
    }
  });
  it('saglayici hatasini okunur hale getirir, kodsuz donusu reddeder', () => {
    expect(() => parseAuthCallback('hatt://auth/callback?error=access_denied&error_description=Kullanici%20vazgecti', redirect)).toThrow('Kullanici vazgecti');
    expect(() => parseAuthCallback('hatt://auth/callback', redirect)).toThrow('Giriş kodu');
    expect(() => parseAuthCallback('hatt://auth/callback?code=<script>', redirect)).toThrow('Giriş kodu');
  });
});

describe('e-posta baglantilari (dogrulama ve sifre sifirlama)', () => {
  const cb = 'hatt://auth/callback';
  const reset = 'hatt://auth/reset';
  it('iki beklenen adresi ayirt eder', () => {
    expect(matchAuthLink('hatt://auth/callback?code=abc123DEF456', cb, reset)).toEqual({ kind: 'signed-in', code: 'abc123DEF456' });
    expect(matchAuthLink('hatt://auth/reset?code=abc123DEF456', cb, reset)).toEqual({ kind: 'recovery', code: 'abc123DEF456' });
    expect(matchAuthLink('hatt://auth/reset/?code=abc123DEF456#', cb, reset)?.kind).toBe('recovery');
  });
  it('baska adresleri, hatali ya da eksik kodu yok sayar', () => {
    for (const u of [
      'hatt://note/123',
      'hatt://auth/reset-evil?code=abc123DEF456',
      'evil://auth/reset?code=abc123DEF456',
      'https://evil.example/auth/reset?code=abc123DEF456',
      'hatt://auth/reset',
      'hatt://auth/reset?code=<script>alert(1)</script>',
      'hatt://auth/callback?error=access_denied',
    ]) {
      expect(matchAuthLink(u, cb, reset), u).toBeNull();
    }
  });
});

describe('PDF / e-posta ciktisi (XSS)', () => {
  const evil: Note = {
    id: 'n',
    title: '<script>alert(1)</script>',
    createdAt: 0,
    updatedAt: 0,
    height: 1,
    strokes: [],
    analysis: { title: '', text: '<img src=x onerror=alert(1)>', rawText: '', summary: '"><svg onload=alert(1)>', analyzedAt: 0, strokesUntil: 0, uncertain: [] },
    insights: [
      {
        id: 'q',
        kind: 'question',
        text: "Soru' onmouseover='alert(1)",
        original: '',
        due: null,
        assignee: null,
        status: 'answered',
        answer: '<iframe src="javascript:alert(1)">',
        sources: [
          { title: 'kotu', url: 'javascript:alert(document.cookie)' },
          { title: 'iyi', url: 'https://www.gib.gov.tr' },
        ],
        createdAt: 0,
      },
    ],
    meeting: null,
    textEdited: false,
  };
  const html = buildNoteHtml(evil, ['bm90IGJhc2U2NA==', 'kotu"><script>']);

  it('hicbir kullanici metni HTML olarak calismaz', () => {
    expect(html).not.toMatch(/<script>alert/);
    expect(html).not.toMatch(/<img src=x/);
    expect(html).not.toMatch(/<svg onload/);
    expect(html).not.toMatch(/<iframe/);
    expect(html).not.toMatch(/onmouseover='/);
  });
  it('javascript: baglantisi tiklanabilir olmaz, https olan olur', () => {
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://www.gib.gov.tr"');
  });
  it('yalnizca gecerli base64 gorsel eklenir', () => {
    expect(html).toContain('data:image/png;base64,bm90IGJhc2U2NA==');
    expect(html).not.toContain('kotu"');
  });
  it('kacis fonksiyonu tum ozel karakterleri kapsar', () => {
    expect(esc(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });
});

describe('MCP adresi kurali', () => {
  it('sifreli (https) adres zorunlu; belirtec acik metinle gitmez', () => {
    expect(isAllowedMcpUrl('https://mcp.example.com/mcp')).toBe(true);
    expect(isAllowedMcpUrl('http://mcp.example.com/mcp')).toBe(false);
    expect(isAllowedMcpUrl('https://user:sifre@mcp.example.com')).toBe(false);
    expect(isAllowedMcpUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedMcpUrl('file:///etc/passwd')).toBe(false);
  });
  it('yalnizca gelistirme icin bu cihaz (localhost) http olabilir', () => {
    expect(isAllowedMcpUrl('http://localhost:8791/mcp')).toBe(true);
    expect(isAllowedMcpUrl('http://127.0.0.1:8791/mcp')).toBe(true);
  });
});

describe('plan hesabi', () => {
  const now = Date.UTC(2026, 10, 29);
  it('aboneligi olmayan herkes ucretsiz planda (reklamli); abonelikle Pro', () => {
    expect(computeEntitlement(null, now)).toMatchObject({ plan: 'free', ads: true });
    expect(computeEntitlement({ trial_ends_at: new Date(now + 1e9).toISOString(), pro_expires_at: null }, now)).toMatchObject({ plan: 'free' });
    expect(computeEntitlement({ pro_expires_at: new Date(now + 1000).toISOString() }, now)).toMatchObject({ plan: 'pro', ads: false });
    expect(computeEntitlement({ pro_expires_at: new Date(now - 1000).toISOString() }, now)).toMatchObject({ plan: 'free' });
  });
  it('bozuk tarih Pro acmaz', () => {
    expect(computeEntitlement({ trial_ends_at: 'yarin', pro_expires_at: 'sonsuz' }, now).plan).toBe('free');
  });
});
