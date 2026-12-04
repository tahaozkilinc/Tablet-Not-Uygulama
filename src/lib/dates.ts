/**
 * Tarih bicimlendirme (Turkce ve Ingilizce) ve basit Turkce goreli tarih cozumleme.
 * Yapay zeka tarihi zaten ISO olarak dondurur; bu cozumleyici yedek olarak
 * (yapay zeka tarih vermediginde ya da cevrimdisiyken) kullanilir.
 */

import { getLang } from '../i18n';

const MONTHS_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];
const DAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const en = () => getLang() === 'en';
/** Ay adlari (uygulamanin diline gore). */
export const months = () => (en() ? MONTHS_EN : MONTHS_TR);
/** Gun adlari, pazardan baslar. */
export const days = () => (en() ? DAYS_EN : DAYS_TR);

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export function formatDate(d: Date): string {
  if (en()) return `${MONTHS_EN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDateTime(d: Date): string {
  return `${formatDate(d)}, ${days()[d.getDay()]} ${formatTime(d)}`;
}

/** Turkcede 14:30, Ingilizcede 2:30 PM. */
export function formatTime(d: Date): string {
  if (en()) {
    const h = d.getHours() % 12 || 12;
    return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  }
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "Bugun 14:30", "Yarin 09:00", "3 Aralik Cuma 10:00" gibi kisa gosterim. */
export function formatRelative(d: Date, now = new Date()): string {
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(d) - startOf(now)) / 86_400_000);
  const time = formatTime(d);
  const E = en();
  if (diffDays === 0) return `${E ? 'Today' : 'Bugün'} ${time}`;
  if (diffDays === 1) return `${E ? 'Tomorrow' : 'Yarın'} ${time}`;
  if (diffDays === -1) return `${E ? 'Yesterday' : 'Dün'} ${time}`;
  if (diffDays > 1 && diffDays < 7) return `${days()[d.getDay()]} ${time}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  if (E) return `${MONTHS_EN[d.getMonth()].slice(0, 3)} ${d.getDate()}${sameYear ? '' : ', ' + d.getFullYear()} ${time}`;
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()} ${time}`;
}

/** Modele verilen "simdi" bilgisi. */
export function nowContext(now = new Date()): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
  const offsetMin = -now.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const off = `${sign}${pad(Math.floor(Math.abs(offsetMin) / 60))}:${pad(Math.abs(offsetMin) % 60)}`;
  return `${formatDateTime(now)} (saat dilimi ${tz}, UTC${off}; ISO ${toLocalIso(now)})`;
}

/** Yerel saat dilimi ofsetli ISO 8601. */
export function toLocalIso(d: Date): string {
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:00` +
    `${sign}${pad(Math.floor(Math.abs(offsetMin) / 60))}:${pad(Math.abs(offsetMin) % 60)}`
  );
}

export function parseIso(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const DAY_WORDS: Record<string, number> = {
  pazar: 0,
  pazartesi: 1,
  salı: 2,
  sali: 2,
  çarşamba: 3,
  carsamba: 3,
  perşembe: 4,
  persembe: 4,
  cuma: 5,
  cumartesi: 6,
};

/**
 * Turkce goreli tarih ifadelerini cozer. Bulamazsa null dondurur.
 * Saat belirtilmemisse varsayilan saat 09:00'dur.
 */
export function parseTurkishDue(text: string, now = new Date()): Date | null {
  const t = text.toLocaleLowerCase('tr');
  let date: Date | null = null;
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0);
  const addDays = (n: number) => {
    const d = new Date(base);
    d.setDate(d.getDate() + n);
    return d;
  };

  if (/\bbugün\b|\bbugun\b|\bakşam\b|\baksam\b/.test(t)) date = addDays(0);
  else if (/\byarın\b|\byarin\b/.test(t)) date = addDays(1);
  else if (/\bhafta ?sonu(na)?\b/.test(t)) {
    // Bu haftanin cuma gunu (is haftasi sonu); cumaysa ya da gectiyse bir sonraki cuma.
    const diff = (5 - now.getDay() + 7) % 7 || 7;
    date = addDays(diff);
  } else if (/(önümüzdeki|onumuzdeki|gelecek) hafta|haftaya/.test(t)) {
    const diff = ((1 - now.getDay() + 7) % 7 || 7) + 4; // gelecek haftanin cumasi
    date = addDays(diff);
  } else if (/\bay ?sonu(na)?\b/.test(t)) {
    date = new Date(now.getFullYear(), now.getMonth() + 1, 0, 9, 0, 0, 0);
  } else {
    const m = t.match(/(\d+)\s*gün\s*(içinde|sonra)|(\d+)\s*gun\s*(icinde|sonra)/);
    if (m) date = addDays(parseInt(m[1] ?? m[3], 10));
    else {
      // Uzun kelimeler once: "cumartesi" "cuma"dan, "pazartesi" "pazar"dan once denenir.
      const words = Object.keys(DAY_WORDS).sort((a, b) => b.length - a.length);
      for (const word of words) {
        if (new RegExp(`(^|\\s)${word}`).test(t)) {
          const diff = (DAY_WORDS[word] - now.getDay() + 7) % 7 || 7;
          date = addDays(diff);
          break;
        }
      }
    }
  }

  const tm = t.match(/(?:saat\s*)?(\d{1,2})[:.](\d{2})/);
  if (tm) {
    const h = parseInt(tm[1], 10);
    const mi = parseInt(tm[2], 10);
    if (h < 24 && mi < 60) {
      if (!date) date = addDays(0);
      date.setHours(h, mi, 0, 0);
      if (date.getTime() < now.getTime()) date.setDate(date.getDate() + 1);
    }
  }
  return date;
}

/** Pazartesiden baslayan kisa gun adlari (takvim basligi). */
export const weekdaysShort = () => (en() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']);

/** "29 Kasım" / "November 29" */
export function formatDayMonth(d: Date): string {
  return en() ? `${MONTHS_EN[d.getMonth()]} ${d.getDate()}` : `${d.getDate()} ${MONTHS_TR[d.getMonth()]}`;
}

/** Yerel tarihe gore gun anahtari: "2026-11-29". */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Ay gorunumu icin 6 haftalik (42 gun) izgara; hafta pazartesi baslar.
 * month: 0-11
 */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // pazartesi = 0
  const start = new Date(year, month, 1 - offset);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/** Gorevlere hizli tarih verme secenekleri (gecmis olanlar elenir). */
export function quickDueOptions(now = new Date()): { label: string; date: Date }[] {
  const at = (days: number, h: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, 0, 0, 0);
  const friday = (5 - now.getDay() + 7) % 7 || 7;
  const monday = (1 - now.getDay() + 7) % 7 || 7;
  const E = en();
  return [
    { label: `${E ? 'Today' : 'Bugün'} ${formatTime(at(0, 17))}`, date: at(0, 17) },
    { label: `${E ? 'Tomorrow' : 'Yarın'} ${formatTime(at(1, 9))}`, date: at(1, 9) },
    { label: `${days()[5]} ${formatTime(at(friday, 17))}`, date: at(friday, 17) },
    { label: E ? 'Next week' : 'Gelecek hafta', date: at(monday, 9) },
  ].filter((o) => o.date.getTime() > now.getTime());
}

/** Ay gorunumundeki haftalar: yalnizca o ayin gunu bulunan haftalar (bos son satir olmaz). */
export function monthWeeks(year: number, month: number): Date[][] {
  const grid = monthGrid(year, month);
  const weeks: Date[][] = [];
  for (let i = 0; i < grid.length; i += 7) {
    const week = grid.slice(i, i + 7);
    if (week.some((d) => d.getMonth() === month)) weeks.push(week);
  }
  return weeks;
}

/** "Kendin sec"te secilebilen dakikalar: 5 dakikada bir. */
export const MINUTE_STEPS = Array.from({ length: 12 }, (_, i) => i * 5);

/** Saat kutucugu: Turkcede "09", Ingilizcede "9 AM". */
export function hourLabel(h: number): string {
  if (en()) return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  return pad(h);
}

/** "Kendin sec" acilinca baslangic: bir sonraki tam saat (21:00'e kadar), yoksa yarin 09:00. */
export function defaultCustomDue(now = new Date()): Date {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 0, 0);
  if (sameDay(next, now) && next.getHours() <= 21) return next;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
}

/**
 * Secilen gun ve saat; gecmisse ileriye kayar: bugun icin bir sonraki bos 5 dakika,
 * gun bittiyse ertesi gun ayni saat.
 */
export function futureAt(day: Date, h: number, m: number, now = new Date()): Date {
  const at = atDayTime(day, h, m);
  if (at.getTime() > now.getTime()) return at;
  if (sameDay(day, now)) {
    const next = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 5) * 5;
    if (next < 24 * 60) return atDayTime(day, Math.floor(next / 60), next % 60);
  }
  return atDayTime(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), h, m);
}

/** Secilen gun ve saati birlestirir (yerel saat). */
export function atDayTime(day: Date, h: number, m: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0);
}

/** Ayni takvim gunu mu. */
export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
