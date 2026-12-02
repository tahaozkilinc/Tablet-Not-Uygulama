/**
 * Yapay zekadan beklenen yapilandirilmis cikti. Hem Claude hem OpenAI bu
 * semaya uygun JSON dondurmeye zorlanir (structured outputs), boylece uygulama
 * metni ayristirmak zorunda kalmaz.
 *
 * Bu dosya React Native'e bagli degildir; server/ klasoru de kullanir.
 */
import { z } from 'zod';

export const ItemKindSchema = z.enum(['question', 'task', 'research', 'reminder', 'decision', 'note']);

export const AnalysisSchema = z.object({
  title: z.string().describe('Notun kisa basligi, en fazla 6 kelime.'),
  text: z
    .string()
    .describe(
      'Sayfadaki el yazisinin temiz, eksiksiz metni. Satir ve madde yapisi korunur. Madde isareti olarak "- " kullan. Markdown baslik veya kalin yazi kullanma.',
    ),
  summary: z.string().describe('1-3 cumlelik ozet.'),
  items: z
    .array(
      z.object({
        kind: ItemKindSchema.describe(
          'question: cevabi aranacak soru. research: arastirilacak konu/talimat. task: yapilacak is. reminder: hatirlatilacak sey. decision: alinan karar. note: onemli bilgi.',
        ),
        text: z.string().describe('Ogenin duzgun, tek basina anlasilir hali.'),
        original: z.string().describe('Kagitta yazildigi haliyle.'),
        due: z
          .string()
          .nullable()
          .describe('Son tarih ya da hatirlatma zamani, ISO 8601 ve saat dilimi ofsetiyle. Yoksa null.'),
        assignee: z.string().nullable().describe('Sorumlu kisi yaziliysa adi, yoksa null.'),
      }),
    )
    .describe('Nottaki eyleme donuk ogeler, yazildigi sirayla.'),
  uncertain: z
    .array(
      z.object({
        read: z.string().describe('Metne yazdigin okuma.'),
        alternatives: z.array(z.string()).describe('Diger olasi okumalar.'),
      }),
    )
    .describe('Emin olamadigin kelimeler.'),
  newTerms: z
    .array(z.string())
    .describe('Kisisel sozluge eklenmeye deger ozel isimler, kisaltmalar, sirket/urun adlari.'),
  topics: z
    .array(z.string())
    .describe(
      'Notun ana konulari: yazanin ilgilendigi ya da calistigi 0-5 genel alan, 1-3 kelime (ornek: vergi, e-ticaret, futbol). Saglik, din, siyaset, cinsellik, etnik koken gibi hassas kisisel ozellikler asla yazilmaz.',
    ),
});

export type AnalysisResult = z.infer<typeof AnalysisSchema>;

/**
 * Modelin cevabini okurken kullanilir: konu listesi olmayan (eski ya da eksik)
 * cevaplar reddedilmez, liste bos sayilir. Modele giden sema (AnalysisSchema)
 * sade kalir; bazi saglayicilarin kati JSON semasi "default" kabul etmez.
 */
export const AnalysisReadSchema = AnalysisSchema.extend({ topics: z.array(z.string()).default([]) });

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
