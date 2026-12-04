/**
 * Notlardan ogrenilen ilgi alanlari. Her okumada yapay zeka notun genel
 * konularini (en fazla 5) dondurur; burada kac notta gectikleri sayilir.
 * Liste arayuzde gosterilmez; yapay zekaya "yazan neyle ugrasiyor" baglami
 * olarak gider (gizlilik politikasinda belirtilir).
 *
 * Hassas ozellikler (saglik, din, siyaset vb.) hic saklanmaz.
 */
export interface Interest {
  topic: string;
  count: number;
  last: number;
}

const MAX = 15;
const SENSITIVE =
  /(sağlık|hastal|tedavi|ilaç|psikoloj|terapi|din|ibadet|namaz|kilise|cami|siyas|parti|seçim|oy |cinsel|etnik|ırk|kürt|alevi|sünni|hamile|gebelik|health|disease|therapy|religio|church|mosque|politic|election|sexual|ethnic|pregnan)/i;

function clean(t: string): string | null {
  const v = t.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
  if (v.length < 2 || v.length > 40 || SENSITIVE.test(v)) return null;
  return v;
}

export function mergeInterests(list: readonly Interest[], topics: readonly string[], now = Date.now()): Interest[] {
  const map = new Map(list.map((i) => [i.topic, { ...i }]));
  for (const raw of topics.slice(0, 5)) {
    const topic = clean(raw);
    if (!topic) continue;
    const cur = map.get(topic);
    map.set(topic, { topic, count: (cur?.count ?? 0) + 1, last: now });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, MAX);
}

/** Yapay zekaya giden kisa satir; ilgi alani yoksa bos. */
export function interestLine(list: readonly Interest[] | undefined): string {
  const top = (list ?? []).slice(0, 8).map((i) => i.topic);
  return top.length ? `Notlarından anlaşılan ilgi alanları: ${top.join(', ')}` : '';
}

// ---------------------------------------------------------------- kullanicinin kendi yazdiklari
//
// Profil > Ilgi alanlariniz: kullanici istedigi kelimeleri yazar; her bosluktan
// sonra kelime kendiliginden kaydedilir (virgul gerekmez). Yapay zekaya baglam
// olarak gider ve okumada bu kelimelerin yazilisi tercih edilir.

/** Yazilabilecek en fazla ilgi alani. */
export const MAX_OWN_INTERESTS = 30;
const OWN_LENGTH = 40;

/** Bastaki ve sondaki noktalamayi atar (ornek: "#futbol," -> "futbol"). */
function cleanOwn(word: string): string {
  return word
    .replace(/^[\s.,;:!?()"'#-]+|[\s.,;:!?()"'-]+$/g, '')
    .slice(0, OWN_LENGTH);
}

/**
 * Kutuya yazilani boler: bosluktan (ya da virgulden) once biten kelimeler
 * kaydedilecekler, son bosluktan sonra hala yazilmakta olan kisim kutuda kalir.
 */
export function splitInterestDraft(text: string): { words: string[]; rest: string } {
  const parts = text.split(/[\s,;]+/);
  const rest = parts.pop() ?? '';
  return { words: parts.map(cleanOwn).filter(Boolean), rest };
}

/** Yeni kelimeleri sona ekler; ayni kelime (buyuk-kucuk harf fark etmeden) iki kez eklenmez. */
export function addOwnInterests(list: readonly string[], words: readonly unknown[]): string[] {
  const out = list.filter((x) => typeof x === 'string' && x);
  const seen = new Set(out.map((x) => x.toLocaleLowerCase('tr')));
  for (const raw of words) {
    if (typeof raw !== 'string') continue;
    const word = cleanOwn(raw);
    const key = word.toLocaleLowerCase('tr');
    if (!word || seen.has(key) || out.length >= MAX_OWN_INTERESTS) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
}

/** Yapay zekaya giden kisa satir; kullanici bir sey yazmadiysa bos. */
export function ownInterestLine(list: readonly string[] | undefined): string {
  const words = (list ?? []).filter(Boolean).slice(0, MAX_OWN_INTERESTS);
  return words.length ? `Kendi belirttiği ilgi alanları: ${words.join(', ')}` : '';
}
