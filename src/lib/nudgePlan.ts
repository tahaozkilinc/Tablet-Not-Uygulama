/**
 * Hatt'in kendi hatirlatma bildirimleri (gorev hatirlaticilari disinda). Surekli
 * bildirim gonderilmez; yalnizca anlamli anlarda:
 *  1) Sabah 09:30: o gun icin plan (tarihli is ya da takvimde toplanti) varsa.
 *  2) Takvimdeki bir toplantidan 1 saat once (gece 07:00-22:00 disinda degil).
 *  3) Uygulamaya 7, 14 ve 30 gun girilmediyse, birer kez. Uygulama her
 *     acildiginda sayac sifirlanir; 30 gunden sonra bir daha gonderilmez.
 * Bu dosya yalnizca neyin ne zaman gonderilecegini hesaplar (saf islev, test
 * edilir); kurulumu reminders.ts yapar.
 */
import { atDayTime, sameDay } from './dates';
import { tx } from '../i18n';

export const NUDGE_PREFIX = 'hatt-n-';
export const MORNING = { h: 9, m: 30 };
export const AWAY = { h: 11, m: 0 };
export const AWAY_DAYS = [7, 14, 30] as const;
/** Kac gun ilerisi icin sabah ve toplanti bildirimi kurulur (uygulama acildikca yenilenir). */
export const HORIZON_DAYS = 7;
/** Toplanti bildirimleri bu saatler disinda gonderilmez. */
const QUIET = { from: 22, to: 7 };
const MAX_EVENTS = 20;

export interface PlanEvent {
  id: string;
  title: string;
  start: Date;
}

export interface Nudge {
  id: string;
  at: Date;
  title: string;
  body: string;
  /** Dokununca acilacak ekran. */
  route: '/' | '/calendar';
}

type Line = [title: string, body: string];

const morningLines = (): Line[] => [
  [tx('Bugün için planların hazır'), tx('Gözden geçirmek için iyi bir zaman.')],
  [tx('Bugün seni bekleyen planlar var'), tx('Güne başlamadan kısa bir göz at.')],
  [tx('Bugünün planı belli'), tx('Şimdi sıra uygulamakta.')],
];

const eventLines = (title: string): Line[] => [
  [tx('1 saat sonra: {0}', title), tx('Hazırlık için hâlâ vaktin var.')],
  [tx('{0}: 1 saat kaldı', title), tx('Son notlarına göz atmak ister misin?')],
  [tx('Bir sonraki planın 1 saat sonra başlıyor'), tx('Küçük bir hazırlık fark yaratabilir.')],
];

const awayLines = (days: number): Line[] =>
  days === 7
    ? [
        [tx('Bir süredir görüşemedik'), tx('Aklında kalanları toparlamak için iyi bir zaman olabilir.')],
        [tx('Bir hafta hızlı geçti'), tx('Notlarının kaldığı yerden devam edebilirsin.')],
        [tx('Arayı biraz açtık'), tx('Notların seni bekliyor.')],
      ]
    : days === 14
      ? [
          [tx('İki haftadır sessiziz'), tx('Kaldığın yer hâlâ burada.')],
          [tx('Bir süredir not almıyorsun'), tx('Aklındakileri yeniden toparlayalım mı?')],
        ]
      : [
          [tx('Uzun zaman oldu'), tx('Yeni bir notla yeniden başlamak yeterli.')],
          [tx('Bazen ara vermek iyidir'), tx('Hazır olduğunda kaldığın yerden devam edebilirsin.')],
        ];

/** Ayni metin hep gelmesin diye gune ya da toplantiya gore sirayla secilir. */
const dayNumber = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
const pick = (lines: Line[], n: number): Line => lines[n % lines.length];
const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const quiet = (d: Date) => d.getHours() >= QUIET.from || d.getHours() < QUIET.to;

/**
 * @param now      su an (uygulama acik: kullanici aktif)
 * @param taskDays acik ve tarihli islerin zamanlari
 * @param events   telefon takvimindeki toplantilar (tum gun surenler haric)
 */
export function planNudges(now: Date, taskDays: Date[], events: PlanEvent[]): Nudge[] {
  const out: Nudge[] = [];

  // 1) Sabah: plan olan gunler. Bugun haric: kullanici zaten su an uygulamada.
  for (let i = 1; i <= HORIZON_DAYS; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const hasPlan = taskDays.some((d) => sameDay(d, day)) || events.some((e) => sameDay(e.start, day));
    if (!hasPlan) continue;
    const [title, body] = pick(morningLines(), dayNumber(day));
    out.push({ id: `${NUDGE_PREFIX}plan-${ymd(day)}`, at: atDayTime(day, MORNING.h, MORNING.m), title, body, route: '/calendar' });
  }

  // 2) Toplantidan 1 saat once.
  const until = now.getTime() + HORIZON_DAYS * 86_400_000;
  const upcoming = events
    .map((e) => ({ e, at: new Date(e.start.getTime() - 60 * 60_000) }))
    .filter(({ at }) => at.getTime() > now.getTime() + 60_000 && at.getTime() <= until && !quiet(at))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAX_EVENTS);
  for (const { e, at } of upcoming) {
    const name = e.title.trim();
    const lines = eventLines(name);
    const [title, body] = name ? pick(lines, hash(e.id + e.start.getTime())) : lines[2];
    out.push({ id: `${NUDGE_PREFIX}ev-${hash(e.id)}-${e.start.getTime()}`, at, title, body, route: '/calendar' });
  }

  // 3) Uzun ara: son acilistan 7, 14 ve 30 gun sonra, birer kez.
  for (const days of AWAY_DAYS) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    const [title, body] = pick(awayLines(days), dayNumber(now));
    out.push({ id: `${NUDGE_PREFIX}away-${days}`, at: atDayTime(day, AWAY.h, AWAY.m), title, body, route: '/' });
  }
  return out;
}
