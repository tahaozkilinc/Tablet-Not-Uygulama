/**
 * Dil destegi: her tx('...') metninin ve sunucu mesajinin Ingilizce karsiligi
 * olmali; yer tutucular ({0}, {1}) iki dilde de ayni olmali. Ingilizce tarih,
 * tekil/cogul ve ornek not denetlenir.
 */
import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { applyLangPref, getLang, translate, tx } from '@/i18n';
import { EN } from '@/i18n/en';
import { formatDate, formatRelative, formatTime, quickDueOptions } from '@/lib/dates';
import { friendlyMessage } from '@/lib/errors';

vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, f: unknown) => f, setJson: async () => {} }));
vi.mock('@/lib/notes', () => ({ putNote: async () => {} }));
const { buildSampleNote } = await import('@/lib/onboarding');

const ROOT = path.resolve(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(f)) out.push(p);
  }
  return out;
}

function txKeys(): { key: string; where: string }[] {
  const out: { key: string; where: string }[] = [];
  for (const file of walk(path.join(ROOT, 'src'))) {
    if (file.includes(`${path.sep}i18n${path.sep}`)) continue;
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.expression.getText(sf) === 'tx') {
        const a = n.arguments[0];
        if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) {
          out.push({ key: a.text, where: `${path.relative(ROOT, file)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}` });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

const placeholders = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort();

afterEach(() => applyLangPref('tr'));

describe('Ingilizce sozluk', () => {
  it('koddaki her metnin Ingilizce karsiligi var', () => {
    const missing = txKeys().filter((k) => !(k.key in EN));
    expect(missing.map((m) => `${m.where}: ${m.key}`)).toEqual([]);
  });

  it('sunucunun Turkce hata mesajlari da cevrilir', () => {
    const missing: string[] = [];
    for (const file of walk(path.join(ROOT, 'server'))) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/HttpError\(\d+,\s*(?:free \? )?'([^']+)'(?:\s*:\s*'([^']+)')?/g)) {
        for (const msg of [m[1], m[2]]) if (msg && !(msg in EN)) missing.push(msg);
      }
    }
    expect(missing).toEqual([]);
  });

  it('yer tutucular iki dilde ayni', () => {
    const bad = Object.entries(EN).filter(([tr, en]) => placeholders(tr).join() !== placeholders(en.split('|').pop()!).join());
    expect(bad).toEqual([]);
  });

  it('Ingilizce karsiliklarda Turkce harf kalmadi', () => {
    const bad = Object.entries(EN).filter(([, en]) => /[çğıöşüÇĞİÖŞÜ]/.test(en) && !/Türkçe/.test(en));
    expect(bad).toEqual([]);
  });
});

describe('tx', () => {
  it('varsayilan dil testlerde Turkce; metin aynen doner', () => {
    expect(getLang()).toBe('tr');
    expect(tx('Yeni not')).toBe('Yeni not');
    expect(tx('{0} görev', 3)).toBe('3 görev');
  });
  it('Ingilizcede cevirir, tekil/cogul secer', () => {
    applyLangPref('en');
    expect(tx('Yeni not')).toBe('New note');
    expect(tx('{0} görev', 1)).toBe('1 task');
    expect(tx('{0} görev', 4)).toBe('4 tasks');
    expect(tx('Adım {0} / {1}', 2, 10)).toBe('Step 2 of 10');
    // Sozlukte olmayan metin oldugu gibi kalir.
    expect(translate('en', 'Sozlukte yok', [])).toBe('Sozlukte yok');
  });
  it('Ingilizcede uygulamanin kendi mesaji teknik hata sanilmaz', () => {
    applyLangPref('en');
    expect(friendlyMessage(new Error(tx('Hesap silinemedi. Lütfen tekrar deneyin.')))).toBe('Could not delete the account. Please try again.');
  });
});

describe('Ingilizce tarih ve ornek not', () => {
  const now = new Date(2026, 10, 30, 10, 0); // 30 Kasim 2026 Pazartesi
  it('tarih ve saat bicimi', () => {
    applyLangPref('en');
    expect(formatDate(now)).toBe('November 30, 2026');
    expect(formatTime(new Date(2026, 10, 30, 15, 5))).toBe('3:05 PM');
    expect(formatRelative(new Date(2026, 11, 1, 9, 0), now)).toBe('Tomorrow 9:00 AM');
    expect(quickDueOptions(now).map((o) => o.label)).toEqual(['Today 5:00 PM', 'Tomorrow 9:00 AM', 'Friday 5:00 PM', 'Next week']);
  });
  it('ornek not uygulamanin dilinde', () => {
    applyLangPref('en');
    const en = buildSampleNote(now);
    expect(en.title).toBe('Sample: Weekly budget meeting');
    expect(en.insights.map((i) => i.text)).toContain('When is the VAT refund paid?');
    applyLangPref('tr');
    expect(buildSampleNote(now).title).toBe('Örnek: Haftalık bütçe toplantısı');
  });
});
