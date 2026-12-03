import { describe, expect, it } from 'vitest';

import { atDayTime, dayChipLabel, formatRelative, parseTurkishDue, sameDay, timeSlots, toLocalIso, upcomingDays } from '@/lib/dates';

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
  it('gunler bugunden baslar ve ay degisimini dogru gecer', () => {
    const list = upcomingDays(5, now);
    expect(list.map(ymd)).toEqual(['2026-11-29 0:00', '2026-11-30 0:00', '2026-12-1 0:00', '2026-12-2 0:00', '2026-12-3 0:00']);
  });
  it('gun kutucuklari: Bugün, Yarın, sonra kisa gun adi; ayin ilk gunu ay adiyla', () => {
    const [today, tomorrow, first, second] = upcomingDays(4, now);
    expect(dayChipLabel(today, now)).toBe('Bugün');
    expect(dayChipLabel(tomorrow, now)).toBe('Yarın');
    expect(dayChipLabel(first, now)).toBe('Sal 1 Ara');
    expect(dayChipLabel(second, now)).toBe('Çar 2');
  });
  it('saatler 07:00 ile 22:00 arasinda yarim saatte bir', () => {
    const slots = timeSlots();
    expect(slots[0]).toEqual({ h: 7, m: 0 });
    expect(slots[1]).toEqual({ h: 7, m: 30 });
    expect(slots[slots.length - 1]).toEqual({ h: 22, m: 0 });
    expect(slots).toHaveLength(31);
  });
  it('gun ve saat birlesir, ayni gun karsilastirmasi saati yok sayar', () => {
    const d = atDayTime(new Date(2026, 11, 5), 14, 30);
    expect(ymd(d)).toBe('2026-12-5 14:30');
    expect(sameDay(d, new Date(2026, 11, 5, 8))).toBe(true);
    expect(sameDay(d, new Date(2026, 11, 6, 8))).toBe(false);
  });
});
