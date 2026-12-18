/**
 * Hatt'tan hatirlatmalar: surekli bildirim yok; yalnizca plan olan gunlerin
 * sabahi, toplantidan 1 saat once ve 7, 14, 30 gun girilmediginde.
 */
import { describe, expect, it } from 'vitest';

import { NUDGE_PREFIX, planNudges, type PlanEvent } from '@/lib/nudgePlan';

const now = new Date(2026, 11, 7, 10, 0); // 7 Aralik 2026 Pazartesi 10:00
const day = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const ev = (id: string, title: string, start: Date): PlanEvent => ({ id, title, start });

const morning = (list: ReturnType<typeof planNudges>) => list.filter((n) => n.id.startsWith(`${NUDGE_PREFIX}plan-`));
const events = (list: ReturnType<typeof planNudges>) => list.filter((n) => n.id.startsWith(`${NUDGE_PREFIX}ev-`));
const away = (list: ReturnType<typeof planNudges>) => list.filter((n) => n.id.startsWith(`${NUDGE_PREFIX}away-`));

describe('planNudges', () => {
  it('plan yoksa yalnizca uzun ara bildirimleri kurulur', () => {
    const list = planNudges(now, [], []);
    expect(morning(list)).toEqual([]);
    expect(events(list)).toEqual([]);
    expect(away(list)).toHaveLength(3);
  });

  it('sabah 09:30 bildirimi yalnizca plan olan gunlere kurulur; bugun haric', () => {
    const list = morning(planNudges(now, [day(7, 15), day(9, 14)], [ev('e', 'Toplanti', day(11, 13))]));
    expect(list.map((n) => n.at)).toEqual([day(9, 9, 30), day(11, 9, 30)]);
    expect(list.every((n) => n.route === '/calendar')).toBe(true);
    expect(list[0].id).toBe(`${NUDGE_PREFIX}plan-20261209`);
  });

  it('ayni gunde birden cok plan varsa tek sabah bildirimi kurulur', () => {
    const list = morning(planNudges(now, [day(8, 10), day(8, 16)], [ev('e', 'A', day(8, 11))]));
    expect(list).toHaveLength(1);
  });

  it('7 gunden sonraki planlar icin sabah bildirimi kurulmaz', () => {
    expect(morning(planNudges(now, [day(15, 10)], []))).toEqual([]);
  });

  it('toplantidan 1 saat once, toplantinin adiyla bildirim kurulur', () => {
    const list = events(planNudges(now, [], [ev('e1', 'Tedarikçi toplantısı', day(8, 14))]));
    expect(list).toHaveLength(1);
    expect(list[0].at).toEqual(day(8, 13));
    expect(list[0].route).toBe('/calendar');
    // Uc metin sirayla kullanilir; ikisinde toplantinin adi gecer.
    const titles = new Set(
      Array.from({ length: 12 }, (_, i) => events(planNudges(now, [], [ev(`e${i}`, 'Tedarikçi toplantısı', day(8, 14))]))[0].title),
    );
    expect([...titles].sort()).toEqual(
      ['1 saat sonra: Tedarikçi toplantısı', 'Bir sonraki planın 1 saat sonra başlıyor', 'Tedarikçi toplantısı: 1 saat kaldı'].sort(),
    );
  });

  it('adi olmayan toplantida genel metin kullanilir', () => {
    const [n] = events(planNudges(now, [], [ev('e1', '  ', day(8, 14))]));
    expect(n.title).toBe('Bir sonraki planın 1 saat sonra başlıyor');
  });

  it('gece (22:00-07:00) ve zamani gecmis toplantilar icin bildirim kurulmaz', () => {
    const list = events(
      planNudges(now, [], [ev('gece', 'Erken', day(8, 7, 30)), ev('gec', 'Aksam', day(8, 23)), ev('gecti', 'Az once', day(7, 10, 30))]),
    );
    expect(list).toEqual([]);
  });

  it('toplanti kimlikleri sabittir: ayni toplanti ikinci kez kurulsa da tek bildirim olur', () => {
    const e = ev('abc', 'Haftalik', day(9, 11));
    expect(events(planNudges(now, [], [e]))[0].id).toBe(events(planNudges(day(7, 18), [], [e]))[0].id);
  });

  it('en fazla 20 toplanti bildirimi kurulur, en yakindan baslayarak', () => {
    const many = Array.from({ length: 30 }, (_, i) => ev(`e${i}`, `T${i}`, day(8 + Math.floor(i / 6), 9 + (i % 6))));
    const list = events(planNudges(now, [], many));
    expect(list).toHaveLength(20);
    expect(list[0].at).toEqual(day(8, 8));
  });

  it('uzun ara bildirimleri son acilistan 7, 14 ve 30 gun sonra saat 11:00a kurulur', () => {
    const list = away(planNudges(now, [], []));
    expect(list.map((n) => n.id)).toEqual([`${NUDGE_PREFIX}away-7`, `${NUDGE_PREFIX}away-14`, `${NUDGE_PREFIX}away-30`]);
    expect(list.map((n) => n.at)).toEqual([day(14, 11), day(21, 11), new Date(2027, 0, 6, 11)]);
    expect(list.every((n) => n.route === '/')).toBe(true);
    expect(list[0].body.length).toBeGreaterThan(0);
  });
});
