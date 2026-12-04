/**
 * Arama cekirdegi: hem cihazda (cevrimdisi / kisisel surum) hem sunucuda
 * (bulut aramasi icin notlari parcalara bolme) kullanilir. React Native'e
 * bagli degildir.
 *
 * Turkce icin onemli noktalar:
 * - Buyuk/kucuk harf ve sapkali harfler: "İ/I/ı/i" ayni kabul edilir;
 *   "ç, ğ, ö, ş, ü" yerine "c, g, o, s, u" yazan da bulur ("butce" -> "Bütçe").
 * - Ekler: "toplantı" aramasi "toplantısında" kelimesini, "toplantıda"
 *   aramasi "toplantı" kelimesini bulur (Turkce sondan eklemeli bir dildir).
 * - El yazisi yanlis okunmus ya da aceleyle yazilmis kelimeler icin bir-iki
 *   harflik yazim farki tolere edilir.
 */

const TR_MAP: Record<string, string> = {
  Ç: 'c', ç: 'c', Ğ: 'g', ğ: 'g', İ: 'i', I: 'i', ı: 'i', Ö: 'o', ö: 'o', Ş: 's', ş: 's', Ü: 'u', ü: 'u',
  Â: 'a', â: 'a', Î: 'i', î: 'i', Û: 'u', û: 'u',
};

/** Turkce harfleri sadelestirip kucuk harfe cevirir (veritabanindaki hatt_fold ile ayni mantik). */
export function fold(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[ÇçĞğİIıÖöŞşÜüÂâÎîÛû]/g, (c) => TR_MAP[c] ?? c)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
}

/** Aramada anlam tasimayan cok sik kelimeler (sadelestirilmis bicimde). */
const STOP = new Set([
  've', 'ile', 'bir', 'bu', 'su', 'o', 'da', 'de', 'ki', 'mi', 'mu', 'ne', 'icin', 'gibi', 'ama', 'veya', 'ya', 'en',
  'cok', 'daha', 'hem', 'ise', 'olan', 'olarak', 'nedir', 'nasil', 'neden', 'hangi', 'kim', 'var', 'yok',
]);

const WORD = /[\p{L}\p{N}]+/gu;

/** Metindeki kelimeler (sadelestirilmis) ve orijinal metindeki yerleri. */
export function words(text: string): { w: string; start: number; end: number }[] {
  const out: { w: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(WORD)) {
    const w = fold(m[0]);
    if (w) out.push({ w, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** Sorgu kelimeleri: sadelestirilmis, tekrarsiz, sik kelimeler atilmis (hepsi sik kelimeyse korunur). */
export function queryTerms(query: string): string[] {
  const all = [...new Set(words(query.slice(0, 300)).map((x) => x.w))].slice(0, 12);
  const meaningful = all.filter((w) => !STOP.has(w));
  return meaningful.length ? meaningful : all;
}

// ---------------------------------------------------------------- parcalara bolme

export interface NoteLike {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  meeting?: { eventTitle: string; attendees: string[] } | null;
  analysis?: { text: string; summary: string } | null;
  insights: { kind: string; text: string; answer?: string; assignee?: string | null; due?: string | null; status: string }[];
}

export type ChunkKind = 'title' | 'question' | 'tasks' | 'decisions' | 'text';
export interface Chunk {
  idx: number;
  kind: ChunkKind;
  content: string;
}

const CHUNK_CHARS = 700;
const MAX_CHUNK = 1500;
const MAX_CHUNKS = 80;

function dateLabel(ms: number): string {
  const d = new Date(ms);
  const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/** Uzun metni paragraf ve satir sinirlarinda ~700 karakterlik parcalara boler. */
function splitText(text: string): string[] {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const line of lines) {
    if (line.length > MAX_CHUNK) {
      if (cur) out.push(cur);
      cur = '';
      for (let i = 0; i < line.length; i += CHUNK_CHARS) out.push(line.slice(i, i + CHUNK_CHARS));
      continue;
    }
    if (cur && cur.length + line.length + 1 > CHUNK_CHARS) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Notu aranabilir parcalara boler: baslik + toplanti + ozet; her soru (cevabiyla);
 * gorevler; kararlar; not metni. Her parca tek basina anlamli olacak sekilde
 * kurulur (anlamsal arama ve yapay zeka cevaplari icin).
 */
export function chunkNote(note: NoteLike): Chunk[] {
  const chunks: Omit<Chunk, 'idx'>[] = [];
  const head = [note.title, `Tarih: ${dateLabel(note.createdAt)}`];
  if (note.meeting) {
    head.push(`Toplantı: ${note.meeting.eventTitle}`);
    if (note.meeting.attendees.length) head.push(`Katılımcılar: ${note.meeting.attendees.slice(0, 30).join(', ')}`);
  }
  if (note.analysis?.summary) head.push(`Özet: ${note.analysis.summary}`);
  chunks.push({ kind: 'title', content: head.join('\n').slice(0, MAX_CHUNK) });

  const tasks: string[] = [];
  const decisions: string[] = [];
  for (const i of note.insights) {
    if (i.kind === 'question' || i.kind === 'research') {
      const q = `Soru: ${i.text}` + (i.answer ? `\nCevap: ${i.answer}` : '');
      chunks.push({ kind: 'question', content: q.slice(0, MAX_CHUNK) });
    } else if (i.kind === 'task' || i.kind === 'reminder') {
      const parts = [i.text];
      if (i.assignee) parts.push(`sorumlu: ${i.assignee}`);
      if (i.due) parts.push(`son tarih: ${dateLabel(Date.parse(i.due))}`);
      if (i.status === 'done') parts.push('tamamlandı');
      tasks.push(`Görev: ${parts.join(', ')}`);
    } else {
      decisions.push(`${i.kind === 'decision' ? 'Karar' : 'Not'}: ${i.text}`);
    }
  }
  for (const part of splitText(tasks.join('\n'))) chunks.push({ kind: 'tasks', content: part });
  for (const part of splitText(decisions.join('\n'))) chunks.push({ kind: 'decisions', content: part });
  for (const part of splitText(note.analysis?.text ?? '')) chunks.push({ kind: 'text', content: part });

  return chunks.slice(0, MAX_CHUNKS).map((c, idx) => ({ ...c, idx }));
}

/** Notun aranabilir tum metni (bulutta tam metin aramasi icin saklanir). */
export function searchableText(note: NoteLike): string {
  return chunkNote(note)
    .map((c) => c.content)
    .join('\n')
    .slice(0, 200_000);
}

// ---------------------------------------------------------------- eslestirme

/** Iki kelime arasindaki duzenleme uzakligi (yer degistirme dahil), ust sinirla. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Sorgu kelimesi ile metindeki kelimenin ne kadar eslestigi (0-1).
 * 1: ayni; 0.9: kelime sorguyla basliyor (ek almis); 0.75: sorgu kelimeyle
 * basliyor (sorgu ek almis); 0.65: ortak kok; 0.5: yazim farki.
 */
export function termMatch(q: string, w: string): number {
  if (q === w) return 1;
  if (q.length >= 2 && w.startsWith(q)) return q.length >= 3 || w.length <= 4 ? 0.9 : 0.6;
  if (w.length >= 4 && q.startsWith(w)) return 0.75;
  let common = 0;
  while (common < q.length && common < w.length && q[common] === w[common]) common++;
  // Iki kelime de ek almis olabilir ("toplantisinda" / "toplantida"): ortak kok kisa kelimenin cogunu kapsamali.
  if (common >= 5 && common >= Math.ceil(Math.min(q.length, w.length) * 0.7)) return 0.65;
  if (q.length >= 4) {
    const max = q.length >= 8 ? 2 : 1;
    // Ekli kelimede yazim farki: kelimenin sorgu uzunlugundaki basini da dene.
    const head = w.slice(0, q.length);
    if (editDistance(q, w, max) <= max || (w.length > q.length && editDistance(q, head, max) <= max)) return 0.5;
  }
  return 0;
}

// ---------------------------------------------------------------- yerel arama

export interface SearchHit {
  noteId: string;
  title: string;
  /** Eslesmenin gectigi kisa bolum. */
  snippet: string;
  /** snippet icindeki vurgulanacak araliklar [bas, son). */
  highlights: [number, number][];
  score: number;
  updatedAt: number;
  /** Eslesme turu: kelime (birebir / ek) ya da yaklasik (yazim farki). */
  match: 'word' | 'fuzzy' | 'meaning';
}

const KIND_WEIGHT: Record<ChunkKind, number> = { title: 2, question: 1.3, tasks: 1.2, decisions: 1.2, text: 1 };

interface Prepared {
  updatedAt: number;
  chunks: { kind: ChunkKind; content: string; words: ReturnType<typeof words> }[];
}
const prepCache = new Map<string, Prepared>();

function prepare(note: NoteLike): Prepared {
  const c = prepCache.get(note.id);
  if (c && c.updatedAt === note.updatedAt) return c;
  const p: Prepared = {
    updatedAt: note.updatedAt,
    chunks: chunkNote(note).map((ch) => ({ kind: ch.kind, content: ch.content, words: words(ch.content) })),
  };
  prepCache.set(note.id, p);
  return p;
}

const SNIPPET = 180;

function makeSnippet(content: string, hits: { start: number; end: number }[]): { snippet: string; highlights: [number, number][] } {
  if (!hits.length) return { snippet: content.slice(0, SNIPPET), highlights: [] };
  const first = hits[0].start;
  let from = Math.max(0, first - 50);
  // Kelime ortasindan baslama.
  if (from > 0) {
    const sp = content.lastIndexOf(' ', from);
    from = sp >= 0 && first - sp < 80 ? sp + 1 : from;
  }
  const to = Math.min(content.length, from + SNIPPET);
  const pre = from > 0 ? '…' : '';
  const post = to < content.length ? '…' : '';
  const snippet = pre + content.slice(from, to).replace(/\n/g, ' · ') + post;
  const shift = pre.length - from;
  const highlights = hits
    .filter((h) => h.start >= from && h.end <= to)
    .map((h) => [h.start + shift, h.end + shift] as [number, number]);
  return { snippet, highlights };
}

/**
 * Notlarda arama (cihazda). Her not parcalara bolunur; her sorgu kelimesi icin
 * en iyi eslesme bulunur. Nadir kelimeler daha agir basar. Baslik ve
 * gorev/soru parcalari not metninden daha onemlidir. Tum kelimeleri iceren
 * parca, kelimelerin bir kismini iceren parcadan once gelir.
 */
export function searchNotes(notes: NoteLike[], query: string, limit = 30): SearchHit[] {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const phrase = fold(query).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const prepared = notes.map((n) => ({ n, p: prepare(n) }));

  // Kelime nadirligi: kac notta geciyor (yaklasik eslesmeler dahil).
  const df = new Map<string, number>();
  for (const t of terms) {
    let count = 0;
    for (const { p } of prepared) {
      if (p.chunks.some((c) => c.words.some((x) => termMatch(t, x.w) >= 0.6))) count++;
    }
    df.set(t, count);
  }
  const N = Math.max(1, notes.length);
  const idf = (t: string) => Math.log(1 + N / (1 + (df.get(t) ?? 0)));
  const totalIdf = terms.reduce((s, t) => s + idf(t), 0);

  const hits: SearchHit[] = [];
  for (const { n, p } of prepared) {
    let best: { score: number; content: string; spans: { start: number; end: number }[]; fuzzy: boolean } | null = null;
    let others = 0;
    for (const c of p.chunks) {
      let sum = 0;
      let matched = 0;
      let fuzzy = false;
      const spans: { start: number; end: number }[] = [];
      for (const t of terms) {
        let bestM = 0;
        let bestSpan: { start: number; end: number } | null = null;
        for (const x of c.words) {
          const m = termMatch(t, x.w);
          if (m > bestM) {
            bestM = m;
            bestSpan = x;
            if (m === 1) break;
          }
        }
        if (bestM > 0) {
          matched++;
          sum += bestM * idf(t);
          if (bestM < 0.6) fuzzy = true;
          // Bu kelimenin parcadaki tum gecislerini vurgula.
          for (const x of c.words) if (termMatch(t, x.w) >= Math.min(bestM, 0.6)) spans.push(x);
          if (bestSpan && !spans.includes(bestSpan)) spans.push(bestSpan);
        }
      }
      if (!matched) continue;
      const coverage = matched / terms.length;
      // Kelimelerin yarisindan azi eslesiyorsa zayif sonuc.
      if (terms.length > 1 && coverage < 0.5) continue;
      let score = (sum / totalIdf) * KIND_WEIGHT[c.kind] * (coverage === 1 ? 1 : 0.45);
      if (terms.length > 1 && phrase.length > 3 && fold(c.content).replace(/[^\p{L}\p{N}]+/gu, ' ').includes(phrase)) score *= 1.5;
      if (!best || score > best.score) {
        if (best) others += best.score;
        best = { score, content: c.content, spans: spans.sort((a, b) => a.start - b.start), fuzzy };
      } else {
        others += score;
      }
    }
    if (!best) continue;
    const { snippet, highlights } = makeSnippet(best.content, best.spans);
    hits.push({
      noteId: n.id,
      title: n.title,
      snippet,
      highlights,
      score: best.score + Math.min(0.3, others * 0.1),
      updatedAt: n.updatedAt,
      match: best.fuzzy ? 'fuzzy' : 'word',
    });
  }
  return hits.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt).slice(0, limit);
}

/** Bir parcadan sorguya gore kisa bolum ve vurgu araliklari (sunucu aramasi icin). */
export function snippetFor(content: string, terms: string[]): { snippet: string; highlights: [number, number][] } {
  const ws = words(content);
  const spans = ws.filter((x) => terms.some((t) => termMatch(t, x.w) >= 0.6));
  return makeSnippet(content, spans);
}

export interface PassageSource {
  noteId: string;
  title: string;
  createdAt: number;
  chunks: { kind: string; content: string }[];
}

/**
 * Yapay zekaya gidecek bolumler: her not icin baslik parcasi + soruyla en ilgili
 * en fazla 3 parca. Toplam uzunluk sinirlidir (maliyet ve hiz icin).
 */
export function buildPassages(sources: PassageSource[], query: string, maxChars = 12_000): { noteId: string; title: string; date: string; text: string }[] {
  const terms = queryTerms(query);
  const out: { noteId: string; title: string; date: string; text: string }[] = [];
  let used = 0;
  for (const s of sources) {
    if (!s.chunks.length) continue;
    const prepared = s.chunks.map((c) => ({ ...c, words: words(c.content) }));
    const head = prepared.find((c) => c.kind === 'title') ?? prepared[0];
    const ranked = prepared.filter((c) => c !== head).sort((a, b) => chunkScore(b, terms) - chunkScore(a, terms));
    const text = [head.content, ...ranked.slice(0, 3).map((c) => c.content)].join('\n').slice(0, 2500);
    if (used + text.length > maxChars) break;
    used += text.length;
    out.push({ noteId: s.noteId, title: s.title, date: dateLabel(s.createdAt), text });
  }
  return out;
}

/** Yapay zekaya gonderilecek parcalar (cihazda): en iyi notlarin en ilgili parcalari. */
export function topPassages(notes: NoteLike[], query: string, maxNotes = 8, maxChars = 12_000): { noteId: string; title: string; date: string; text: string }[] {
  const hits = searchNotes(notes, query, maxNotes);
  const byId = new Map(notes.map((n) => [n.id, n]));
  // Hic eslesme yoksa en yeni notlar verilir (ornegin "gecen hafta ne konustuk").
  const source = hits.length ? hits.map((h) => byId.get(h.noteId)!) : [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, maxNotes);
  return buildPassages(
    source.map((n) => ({ noteId: n.id, title: n.title, createdAt: n.createdAt, chunks: prepare(n).chunks })),
    query,
    maxChars,
  );
}

function chunkScore(c: { words: { w: string }[] }, terms: string[]): number {
  let s = 0;
  for (const t of terms) {
    let b = 0;
    for (const x of c.words) b = Math.max(b, termMatch(t, x.w));
    s += b;
  }
  return s;
}
