/**
 * Goreli hatirlatma zamanlari: "haftaya bugun" sabah 09:00, "haftaya bu saatlerde"
 * notun yazildigi saat, rakamla yazilan saat her zaman kazanir.
 */
import { describe, expect, it } from 'vitest';

import { relativeDue, toLocalIso, writtenTime } from '@/lib/dates';
import { mergeInsights } from '@/lib/insights';
import type { Insight } from '@/lib/types';

const ymd = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : null);
// 4 Aralik 2026 cuma, 14:20: not bu anda yazildi.
const at = new Date(2026, 11, 4, 14, 20);
const due = (text: string, model: Date | null = null) => ymd(relativeDue(text, at, model));

describe('goreli hatirlatma zamani', () => {
  it('haftaya bugun: bir hafta sonra sabah 09:00', () => {
    expect(due('Haftaya bugün tartış')).toBe('2026-12-11 9:00');
    expect(due('haftaya konuşalım')).toBe('2026-12-11 9:00');
    expect(due('bir hafta sonra kontrol et')).toBe('2026-12-11 9:00');
    expect(due('Discuss next week today')).toBe('2026-12-11 9:00');
  });
  it('haftaya bu saatlerde: bir hafta sonra, notun yazildigi saatte', () => {
    expect(due('haftaya bu saatlerde tekrar bakalım')).toBe('2026-12-11 14:20');
    expect(due('haftaya aynı saatte ara')).toBe('2026-12-11 14:20');
    expect(due('call again this time next week')).toBe('2026-12-11 14:20');
    expect(due('yarın bu saatlerde hatırlat')).toBe('2026-12-5 14:20');
  });
  it('rakamla yazilan saat kazanir', () => {
    expect(due('haftaya pazartesi 14:30 toplantı')).toBe('2026-12-7 14:30');
    expect(due("haftaya saat 3'te müşteri")).toBe('2026-12-11 15:00');
    expect(due("haftaya 10'da sunum")).toBe('2026-12-11 10:00');
    expect(due('2 gün sonra 16.45 ara')).toBe('2026-12-6 16:45');
  });
  it('haftaya + gun adi: gelecek haftanin o gunu', () => {
    expect(due('Haftaya salı sunum')).toBe('2026-12-8 9:00');
    expect(due('haftaya cuma rapor')).toBe('2026-12-11 9:00');
    expect(due('haftaya pazar maç')).toBe('2026-12-13 9:00');
  });
  it('gun / hafta / ay sonra', () => {
    expect(due('2 gün sonra rapor')).toBe('2026-12-6 9:00');
    expect(due('iki hafta sonra değerlendir')).toBe('2026-12-18 9:00');
    expect(due('1 ay sonra bu saatlerde')).toBe('2027-1-4 14:20');
    expect(due('in 3 days follow up')).toBe('2026-12-7 9:00');
    expect(ymd(relativeDue('bir ay sonra kontrol', new Date(2027, 0, 31, 10, 0)))).toBe('2027-2-28 9:00');
  });
  it('gun bolumu yazildiysa modelin sectigi saat korunur', () => {
    expect(due('haftaya akşam ara', new Date(2026, 11, 11, 19, 0))).toBe('2026-12-11 19:00');
    expect(due('haftaya akşam ara')).toBe('2026-12-11 19:00');
    expect(due('yarın öğleden sonra uğra')).toBe('2026-12-5 14:00');
  });
  it('son tarih ifadeleri ve tarihsiz satirlar modele birakilir', () => {
    expect(due('haftaya kadar bitsin')).toBeNull();
    expect(due('by next week')).toBeNull();
    expect(due('Toplantı notu')).toBeNull();
    expect(due('cuma toplantı')).toBeNull();
    expect(due('gelecek hafta sonu piknik')).toBeNull();
  });
  it('saat okuma: para ve yil saat sanilmaz', () => {
    expect(writtenTime('15.000 TL ödeme')).toBeNull();
    expect(writtenTime("2020'de başladı")).toBeNull();
    expect(writtenTime('saat 10 toplantı')).toEqual({ h: 10, m: 0 });
    expect(writtenTime('3 pm call')).toEqual({ h: 15, m: 0 });
    expect(writtenTime('09:30')).toEqual({ h: 9, m: 30 });
    expect(writtenTime('11.12.2026 teslim')).toBeNull();
    expect(writtenTime('toplantı saat 14.30.')).toEqual({ h: 14, m: 30 });
  });
});

describe('okuma sonucuna uygulanmasi', () => {
  const item = (original: string, d: string | null = null) => ({ kind: 'task' as const, text: original, original, due: d, assignee: null });

  it('yeni madde: modelin tarihi yerine kural (yazildigi ana gore)', () => {
    const r = mergeInsights([], [item('Haftaya bugün tartış', '2026-12-11T17:00:00+03:00'), item('haftaya bu saatlerde ara')], at.getTime(), [], at.getTime());
    expect(ymd(new Date(r.added[0].due!))).toBe('2026-12-11 9:00');
    expect(ymd(new Date(r.added[1].due!))).toBe('2026-12-11 14:20');
  });
  it('tarihsiz ya da goreli olmayan maddede modelin tarihi kalir', () => {
    const r = mergeInsights([], [item('Raporu gönder', '2026-12-05T09:00:00+03:00'), { ...item('KDV ne demek?'), kind: 'question' as const }], at.getTime(), [], at.getTime());
    expect(r.added[0].due).toBe('2026-12-05T09:00:00+03:00');
    expect(r.added[1].due).toBeNull();
  });
  it('not sonradan yeniden okununca tarih kaymaz (ilk bulundugu an esas)', () => {
    const existing: Insight = {
      id: 'i1',
      kind: 'task',
      text: 'Haftaya bugün tartış',
      original: 'Haftaya bugün tartış',
      due: toLocalIso(new Date(2026, 11, 11, 9, 0)),
      assignee: null,
      status: 'open',
      createdAt: at.getTime(),
    } as Insight;
    const later = new Date(2026, 11, 6, 10, 0).getTime();
    const r = mergeInsights([existing], [item('Haftaya bugün tartış', '2026-12-13T09:00:00+03:00')], later, [], later);
    expect(ymd(new Date(r.insights[0].due!))).toBe('2026-12-11 9:00');
    expect(r.rescheduled).toHaveLength(0);
  });
});
