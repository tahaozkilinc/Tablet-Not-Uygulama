/**
 * Notun diskte (ve bulutta) kucuk tutulmasi.
 *
 * El yazisi notun neredeyse tamami kalem noktalaridir. Bellekte noktalar
 * [x0, y0, x1, y1, ...] sayi dizisidir; kaydedilirken kisa bir metne cevrilir:
 * - Noktalar 0,1 sayfa birimine yuvarlanir (ekranda bir pikselin onda birinden kucuk;
 *   darbeler zaten bu hassasiyetle kaydediliyordu, bkz. ink.ts roundPoints).
 * - Her nokta bir oncekine gore fark olarak yazilir (yazarken noktalar birbirine yakindir,
 *   farklar kucuk sayilardir).
 * - Farklar degisken uzunlukta, URL'de guvenli 64 karakterlik alfabeyle yazilir:
 *   her karakter 5 bit veri + "devami var" biti tasir. Cogu fark 1-2 karakter tutar.
 * - Her darbe alan adlari tekrarlanmadan kisa bir dizi olarak yazilir:
 *   [kimlik, renk, kalinlik, bir onceki darbeden bu yana gecen ms, noktalar].
 *
 * Boylece el yazili bir not dosyasi aynen kalirken yaklasik ucte birine iner. Eski
 * bicimde (points dizisiyle) kaydedilmis notlar da okunur; bir sonraki kayitta yeni
 * bicime gecer.
 */
import type { Note, Stroke } from './types';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE = new Map([...ALPHABET].map((c, i) => [c.charCodeAt(0), i]));

/** Kaydedilen darbe: [kimlik, renk, kalinlik, onceki darbeden bu yana ms, noktalar]. */
export type StoredStroke = [id: string, color: string, width: number, dt: number, points: string];

/** Diskteki / buluttaki not: bicim surumu 2, darbeler sikistirilmis. */
export type StoredNote = Omit<Note, 'strokes'> & { v: 2; strokes: StoredStroke[] };

function pushVarint(out: string[], n: number) {
  // n >= 0 tam sayi; 32 biti asan degerlerde de dogru calissin diye bit islemi yerine bolme.
  do {
    const low = n % 32;
    n = Math.floor(n / 32);
    out.push(ALPHABET[n > 0 ? low + 32 : low]);
  } while (n > 0);
}

export function encodePoints(points: number[]): string {
  const out: string[] = [];
  let px = 0;
  let py = 0;
  for (let i = 0; i < points.length; i++) {
    const v = Number.isFinite(points[i]) ? Math.round(points[i] * 10) : 0;
    const d = i % 2 === 0 ? v - px : v - py;
    if (i % 2 === 0) px = v;
    else py = v;
    pushVarint(out, d >= 0 ? d * 2 : -d * 2 - 1);
  }
  return out.join('');
}

export function decodePoints(s: string): number[] {
  const out: number[] = [];
  let px = 0;
  let py = 0;
  let n = 0;
  let mul = 1;
  for (let i = 0; i < s.length; i++) {
    const c = VALUE.get(s.charCodeAt(i));
    if (c === undefined) throw new Error('bozuk nokta verisi');
    n += (c & 31) * mul;
    if (c & 32) {
      mul *= 32;
      continue;
    }
    const d = n % 2 === 0 ? n / 2 : -(n + 1) / 2;
    if (out.length % 2 === 0) out.push((px += d) / 10);
    else out.push((py += d) / 10);
    n = 0;
    mul = 1;
  }
  if (mul !== 1 || out.length % 2 !== 0) throw new Error('bozuk nokta verisi');
  return out;
}

/** Notu kaydedilecek bicime cevirir (bellekteki not degismez). */
export function encodeNote(note: Note): StoredNote {
  let prevT = 0;
  const strokes = note.strokes.map((s): StoredStroke => {
    const dt = s.t - prevT;
    prevT = s.t;
    return [s.id, s.color, s.width, dt, encodePoints(s.points)];
  });
  return { ...note, v: 2, strokes };
}

/** Diskten / buluttan okunan notu bellekteki bicime cevirir; eski bicimi de okur. */
export function decodeNote(raw: unknown): Note | null {
  if (typeof raw !== 'object' || raw === null || typeof (raw as Note).id !== 'string') return null;
  const n = raw as Note & { v?: number; strokes?: unknown[] };
  const strokes: Stroke[] = [];
  let prevT = 0;
  for (const s of n.strokes ?? []) {
    if (Array.isArray(s)) {
      const [id, color, width, dt, p] = s as unknown as StoredStroke;
      const t = prevT + (Number(dt) || 0);
      prevT = t;
      if (typeof id !== 'string' || typeof p !== 'string') continue;
      try {
        strokes.push({ id, color: String(color), width: Number(width) || 1, t, points: decodePoints(p) });
      } catch {
        // Bozuk tek darbe notun geri kalanini engellemez.
      }
    } else if (s && typeof s === 'object' && Array.isArray((s as Stroke).points)) {
      strokes.push(s as Stroke);
    }
  }
  const { v: _v, ...note } = n;
  return { ...note, strokes, insights: note.insights ?? [], textEdited: note.textEdited ?? false };
}
