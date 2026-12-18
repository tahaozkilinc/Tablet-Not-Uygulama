/** E-posta ile uyelik: e-posta bicimi ve sifre kurallari. */
import { describe, expect, it } from 'vitest';

import { isValidEmail, passwordProblem } from '@/lib/password';

describe('e-posta bicimi', () => {
  it('gecerli adresleri kabul eder', () => {
    for (const e of ['ayse@example.com', ' ayse.yilmaz+not@ornek.com.tr ', 'a@b.co']) expect(isValidEmail(e), e).toBe(true);
  });
  it('hatali adresleri reddeder', () => {
    for (const e of [
      '',
      'ayse',
      'ayse@',
      '@example.com',
      'ayse@example',
      'ay se@example.com',
      'ayse@example.c',
      `${'a'.repeat(250)}@b.com`,
      'ayse..yilmaz@example.com',
      '.ayse@example.com',
      'ayse.@example.com',
      'ayse@@example.com',
      'ayse@example..com',
      'ayse@-example.com',
      'ayse@example-.com',
    ]) {
      expect(isValidEmail(e), e).toBe(false);
    }
  });
});

describe('sifre kurallari', () => {
  it('kisa, cok uzun, harfsiz ya da rakamsiz sifreyi reddeder', () => {
    expect(passwordProblem('abc123')).toMatch('en az 8');
    expect(passwordProblem('a1'.repeat(37))).toMatch('en fazla 72');
    expect(passwordProblem('abcdefgh')).toMatch('harf ve bir rakam');
    expect(passwordProblem('123456789')).toMatch('harf ve bir rakam');
  });
  it('yaygin sifreleri buyuk/kucuk harf farki gozetmeden reddeder', () => {
    expect(passwordProblem('Password1')).toMatch('yaygın');
    expect(passwordProblem('HATT1234')).toMatch('yaygın');
    expect(passwordProblem('Sifre123')).toMatch('yaygın');
    // Turkce kucuk harf donusumunde "I" -> "ı" olsa da yakalanir
    expect(passwordProblem('QWERTY123')).toMatch('yaygın');
    expect(passwordProblem('ILOVEYOU1')).toMatch('yaygın');
  });
  it('e-posta adini iceren sifreyi reddeder', () => {
    expect(passwordProblem('ayseyilmaz7', 'ayseyilmaz@example.com')).toMatch('e-posta');
    expect(passwordProblem('xxAYSEYILMAZ7', 'ayseyilmaz@example.com')).toMatch('e-posta');
    // 4 karakterden kisa e-posta adlari bu kurala takilmaz
    expect(passwordProblem('kartal2026', 'ka@example.com')).toBeNull();
  });
  it('Turkce harfli ve yeterli sifreyi kabul eder', () => {
    expect(passwordProblem('çiçek2026')).toBeNull();
    expect(passwordProblem('Toplantı-notu-9')).toBeNull();
  });
});
