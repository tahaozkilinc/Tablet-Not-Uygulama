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
