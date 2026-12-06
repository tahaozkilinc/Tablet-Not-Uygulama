/**
 * Yapay zekadan beklenen yapilandirilmis cikti. Hem Claude hem OpenAI bu
 * semaya uygun JSON dondurmeye zorlanir (structured outputs), boylece uygulama
 * metni ayristirmak zorunda kalmaz.
 *
 * Bu dosya React Native'e bagli degildir; server/ klasoru de kullanir. Uygulamayi kucuk
 * tutmak icin sema dogrulama kutuphanesi (zod) kullanilmaz; sema ve dogrulama elle yazilmistir.
 */
export const ITEM_KINDS = ['question', 'task', 'research', 'reminder', 'decision', 'note'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export interface AnalysisResult {
  title: string;
  text: string;
  summary: string;
  items: { kind: ItemKind; text: string; original: string; due: string | null; assignee: string | null }[];
  uncertain: { read: string; alternatives: string[] }[];
  newTerms: string[];
  topics: string[];
}

const str = (description: string) => ({ type: 'string', description }) as const;
const strList = (description: string) => ({ type: 'array', items: { type: 'string' }, description }) as const;
const nullableStr = (description: string) => ({ description, type: ['string', 'null'] }) as const;

/**
 * Modele giden JSON semasi (Claude, ChatGPT ve Gemini ayni semayi kullanir). Kati
 * yapilandirilmis cikti icin her nesnede butun alanlar zorunludur ve fazladan
 * alan yoktur (additionalProperties: false).
 */
export const ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: str('Notun kisa basligi, en fazla 6 kelime.'),
    text: str(
      'Sayfadaki el yazisinin temiz, eksiksiz metni. Satir ve madde yapisi korunur. Madde isareti olarak "- " kullan. Markdown baslik veya kalin yazi kullanma.',
    ),
    summary: str('1-3 cumlelik ozet.'),
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ITEM_KINDS,
            description:
              'question: cevabi aranacak soru. research: arastirilacak konu/talimat. task: yapilacak is. reminder: hatirlatilacak sey. decision: alinan karar. note: onemli bilgi.',
          },
          text: str('Ogenin duzgun, tek basina anlasilir hali.'),
          original: str('Kagitta yazildigi haliyle.'),
          due: nullableStr('Son tarih ya da hatirlatma zamani, ISO 8601 ve saat dilimi ofsetiyle. Yoksa null.'),
          assignee: nullableStr('Sorumlu kisi yaziliysa adi, yoksa null.'),
        },
        required: ['kind', 'text', 'original', 'due', 'assignee'],
        additionalProperties: false,
      },
      description: 'Nottaki eyleme donuk ogeler, yazildigi sirayla.',
    },
    uncertain: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          read: str('Metne yazdigin okuma.'),
          alternatives: strList('Diger olasi okumalar.'),
        },
        required: ['read', 'alternatives'],
        additionalProperties: false,
      },
      description: 'Emin olamadigin kelimeler.',
    },
    newTerms: strList('Kisisel sozluge eklenmeye deger ozel isimler, kisaltmalar, sirket/urun adlari.'),
    topics: strList(
      'Notun ana konulari: yazanin ilgilendigi ya da calistigi 0-5 genel alan, 1-3 kelime (ornek: vergi, e-ticaret, futbol). Saglik, din, siyaset, cinsellik, etnik koken gibi hassas kisisel ozellikler asla yazilmaz.',
    ),
  },
  required: ['title', 'text', 'summary', 'items', 'uncertain', 'newTerms', 'topics'],
  additionalProperties: false,
} as const;

const isStr = (v: unknown): v is string => typeof v === 'string';
const strArray = (v: unknown): string[] | null => (Array.isArray(v) && v.every(isStr) ? [...v] : null);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Modelin cevabini dogrular ve yalnizca semadaki alanlari dondurur; uymuyorsa null.
 * Konu listesi olmayan (eski ya da eksik) cevaplar reddedilmez, liste bos sayilir;
 * tarih ya da sorumlu kisi hic yazilmamissa null sayilir.
 */
export function parseAnalysis(json: unknown): AnalysisResult | null {
  if (!isObj(json) || !isStr(json.title) || !isStr(json.text) || !isStr(json.summary)) return null;
  if (!Array.isArray(json.items) || !Array.isArray(json.uncertain)) return null;
  const items: AnalysisResult['items'] = [];
  for (const it of json.items) {
    if (!isObj(it) || !isStr(it.text) || !isStr(it.original)) return null;
    if (!(ITEM_KINDS as readonly unknown[]).includes(it.kind)) return null;
    const due = it.due ?? null;
    const assignee = it.assignee ?? null;
    if ((due !== null && !isStr(due)) || (assignee !== null && !isStr(assignee))) return null;
    items.push({ kind: it.kind as ItemKind, text: it.text, original: it.original, due, assignee });
  }
  const uncertain: AnalysisResult['uncertain'] = [];
  for (const u of json.uncertain) {
    const alternatives = isObj(u) ? strArray(u.alternatives) : null;
    if (!isObj(u) || !isStr(u.read) || !alternatives) return null;
    uncertain.push({ read: u.read, alternatives });
  }
  const newTerms = strArray(json.newTerms);
  const topics = json.topics === undefined ? [] : strArray(json.topics);
  if (!newTerms || !topics) return null;
  return { title: json.title, text: json.text, summary: json.summary, items, uncertain, newTerms, topics };
}

export interface PersonalContext {
  profile: { name: string; role: string; about: string };
  glossary: string[];
  /** "okunan -> dogru" satirlari */
  corrections: string;
  calibrationSheet: { png: string; legend: string } | null;
}

export interface AnalyzeInput {
  model: string;
  pageImages: string[];
  personal: PersonalContext;
  /** "Simdi" bilgisi (tarih, saat, saat dilimi). */
  now: string;
  meeting: {
    eventTitle: string;
    start: string;
    end: string;
    attendees: string[];
    location?: string | null;
  } | null;
  previousText: string | null;
  /** Klavyeyle yazilan satirlar ve sayfadaki yerleri (el yazisiyla birlestirmek icin). */
  typedText?: string | null;
}

export interface AnswerInput {
  model: string;
  question: string;
  kind: 'question' | 'research';
  /** Notun tamami: sorunun baglami. */
  noteText: string;
  noteTitle: string;
  now: string;
  webSearch: boolean;
  profile: PersonalContext['profile'];
  mcpServers: { name: string; url: string; token?: string }[];
  /** Sunucunun resmi kaynaktan o an cektigi veri (ornegin TCMB doviz kurlari). */
  liveData?: string;
}

export interface AnswerResult {
  answer: string;
  sources: { title: string; url: string }[];
}
