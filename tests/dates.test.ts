import { describe, expect, it } from 'vitest';

import { atDayTime, defaultCustomDue, formatRelative, futureAt, hourLabel, MINUTE_STEPS, monthWeeks, parseTurkishDue, sameDay, toLocalIso } from '@/lib/dates';

// 29 Kasim 2026 Pazar 10:00 (yerel saat)
const now = new Date(2026, 10, 29, 10, 0, 0);

const ymd = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : null);

describe('parseTurkishDue', () => {
  it('understands yarın', () => expect(ymd(parseTurkishDue('Raporu yarın gönder', now))).toBe('2026-11-30 9:00'));
  it('understands önümüzdeki hafta (friday of next week)', () =>
    expect(ymd(parseTurkishDue('Önümüzdeki haftaya kadar bitsin', now))).toBe('2026-12-4 9:00'));
  it('understands hafta sonuna kadar (this friday)', () =>
    expect(ymd(parseTurkishDue('hafta sonuna kadar teklif', now))).toBe('2026-12-4 9:00'));
  it('understands weekday names without confusing cuma/cumartesi', () => {
    expect(ymd(parseTurkishDue('cumartesi ara', now))).toBe('2026-12-5 9:00');
    expect(ymd(parseTurkishDue('cuma toplantı', now))).toBe('2026-12-4 9:00');
    expect(ymd(parseTurkishDue('pazartesi sunum', now))).toBe('2026-11-30 9:00');
  });
  it('reads explicit times', () => expect(ymd(parseTurkishDue('yarın 14:30 müşteri', now))).toBe('2026-11-30 14:30'));
  it('rolls a past time today to tomorrow', () => expect(ymd(parseTurkishDue('saat 08:15 ara', now))).toBe('2026-11-30 8:15'));
  it('understands ay sonu', () => expect(ymd(parseTurkishDue('ay sonuna kadar fatura', now))).toBe('2026-11-30 9:00'));
  it('returns null when there is no date', () => expect(parseTurkishDue('KDV ne demek?', now)).toBeNull());
});

describe('formatting', () => {
  it('formats relative days in Turkish', () => {
    expect(formatRelative(new Date(2026, 10, 29, 17, 0), now)).toBe('Bugün 17:00');
    expect(formatRelative(new Date(2026, 10, 30, 9, 0), now)).toBe('Yarın 09:00');
  });
  it('produces local ISO with offset', () => {
    expect(toLocalIso(now)).toMatch(/^2026-11-29T10:00:00[+-]\d{2}:\d{2}$/);
  });
});

describe('hatirlatma zamani secici yardimcilari', () => {
  it('ay gorunumu: pazartesi baslar, yalnizca ayin gunu olan haftalar', () => {
    // Aralik 2026: 1'i sali; 5 hafta.
    const weeks = monthWeeks(2026, 11);
    expect(weeks).toHaveLength(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(ymd(weeks[0][0])).toBe('2026-11-30 0:00');
    expect(ymd(weeks[0][1])).toBe('2026-12-1 0:00');
    expect(ymd(weeks[4][3])).toBe('2026-12-31 0:00');
    // Subat 2027: 1'i pazartesi, 28 gun: tam 4 hafta.
    expect(monthWeeks(2027, 1)).toHaveLength(4);
  });
  it('dakikalar 5 dakikada bir, saat etiketi iki haneli', () => {
    expect(MINUTE_STEPS).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    expect(hourLabel(9)).toBe('09');
    expect(hourLabel(17)).toBe('17');
  });
  it('kendin sec baslangici: bir sonraki tam saat, aksamsa yarin 09:00', () => {
    expect(ymd(defaultCustomDue(new Date(2026, 11, 4, 10, 20)))).toBe('2026-12-4 11:00');
    expect(ymd(defaultCustomDue(new Date(2026, 11, 4, 20, 59)))).toBe('2026-12-4 21:00');
    expect(ymd(defaultCustomDue(new Date(2026, 11, 4, 21, 5)))).toBe('2026-12-5 9:00');
    expect(ymd(defaultCustomDue(new Date(2026, 11, 31, 23, 30)))).toBe('2027-1-1 9:00');
  });
  it('gecmis secim ileri kayar: bugun bir sonraki bos 5 dakika, gun bittiyse ertesi gun', () => {
    const at = new Date(2026, 11, 4, 10, 2);
    expect(ymd(futureAt(at, 15, 30, at))).toBe('2026-12-4 15:30');
    expect(ymd(futureAt(at, 9, 0, at))).toBe('2026-12-4 10:05');
    expect(ymd(futureAt(at, 10, 0, new Date(2026, 11, 4, 10, 5)))).toBe('2026-12-4 10:10');
    const late = new Date(2026, 11, 4, 23, 57);
    expect(ymd(futureAt(late, 23, 0, late))).toBe('2026-12-5 23:00');
    expect(ymd(futureAt(new Date(2026, 11, 8), 14, 0, at))).toBe('2026-12-8 14:00');
  });
  it('gun ve saat birlesir, ayni gun karsilastirmasi saati yok sayar', () => {
    const d = atDayTime(new Date(2026, 11, 5), 14, 30);
    expect(ymd(d)).toBe('2026-12-5 14:30');
    expect(sameDay(d, new Date(2026, 11, 5, 8))).toBe(true);
    expect(sameDay(d, new Date(2026, 11, 6, 8))).toBe(false);
  });
});
