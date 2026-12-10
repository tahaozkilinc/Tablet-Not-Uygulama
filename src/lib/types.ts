/**
 * Uygulamanin temel veri modeli.
 *
 * Koordinatlar "sayfa birimi" cinsindendir: sayfa genisligi her zaman PAGE_WIDTH
 * birimdir, ekran boyutundan bagimsizdir. Boylece ayni not telefonda, tablette
 * ve yapay zekaya gonderilen gorselde ayni gorunur.
 */

export const PAGE_WIDTH = 1000;

/** Tek bir kalem darbesi. points: [x0, y0, x1, y1, ...] duz dizi (kucuk JSON). */
export interface Stroke {
  id: string;
  color: string;
  width: number;
  points: number[];
  /** Darbenin cizildigi an (ms). Canli analizde "yeni" darbeleri ayirmak icin. */
  t: number;
}

/** Klavyeyle yazilmis metin kutusu (sayfa biriminde konum). */
export interface NoteText {
  id: string;
  x: number;
  /** Kutunun ust kenari; satira hizalanir. */
  y: number;
  text: string;
  color: string;
  /** Yazi boyutu (sayfa birimi). Eski kutularda yok: TEXT_SIZE. */
  size?: number;
  /** Satirlarin kirildigi genislik (sayfa birimi). Telefonda yakinlasarak yazilan kutuda
   *  yazildigi gibi kalsin diye saklanir; yoksa sayfanin sagina kadar. */
  w?: number;
  /** Son degisiklik ani (ms): yeni yazilanlarin okunmasi icin. */
  t: number;
}

export type InsightKind =
  | 'question'
  | 'task'
  | 'research'
  | 'reminder'
  | 'decision'
  | 'note';

export type InsightStatus = 'open' | 'answering' | 'answered' | 'done' | 'error';

/** Yapay zekanin nottan cikardigi eyleme donuk bir oge. */
export interface Insight {
  id: string;
  kind: InsightKind;
  /** Duzgun yazilmis hali. */
  text: string;
  /** Kagitta yazildigi gibi. */
  original: string;
  /** ISO 8601 tarih-saat ya da null. */
  due: string | null;
  assignee: string | null;
  status: InsightStatus;
  /** Soru ve arastirma ogeleri icin cevap. */
  answer?: string;
  sources?: { title: string; url: string }[];
  /** Cevabi kim verdi (ornegin MCP sunucusu ve araci). */
  answeredBy?: string;
  /** Kullanici cevabi bildirdi; cevap gizlenir (yeniden sorulunca kalkar). */
  reported?: boolean;
  /** Kullanicinin hatirlaticiya ekledigi not. */
  detail?: string;
  /** Kullanici metni ya da tarihi degistirdi: yeniden okumada korunur. */
  edited?: boolean;
  /** Kullanici elle ekledi (kagitta yazmiyor): yeniden okumada silinmez. */
  manual?: boolean;
  /** Planlanan yerel bildirim kimligi. */
  notificationId?: string;
  /** Cihaz takvimine / Hatirlaticilara eklenen kaydin kimligi. */
  calendarItemId?: string;
  createdAt: number;
}

export interface NoteAnalysis {
  title: string;
  text: string;
  summary: string;
  /** Yapay zekanin ilk okudugu metin; kullanici duzeltmelerini cikarmak icin saklanir. */
  rawText: string;
  analyzedAt: number;
  /** Okuyan model (ekranda "Okundu 15:47 · Gemini 3.8 Flash" diye gosterilir). */
  readBy?: string;
  /** Analize dahil edilen son darbenin zamani. */
  strokesUntil: number;
  uncertain: { read: string; alternatives: string[] }[];
}

export interface MeetingInfo {
  eventTitle: string;
  start: string;
  end: string;
  attendees: string[];
  location?: string | null;
}

export interface Note {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Sayfa yuksekligi (sayfa birimi). Yazdikca uzar. */
  height: number;
  strokes: Stroke[];
  /** Klavyeyle yazilan metinler (eski notlarda yok). */
  texts?: NoteText[];
  analysis: NoteAnalysis | null;
  insights: Insight[];
  meeting: MeetingInfo | null;
  /** Kullanici panelde metni elle duzelttiyse true. */
  textEdited: boolean;
  /** Kullanici basligi kendisi yazdiysa true; o zaman yapay zeka basligi degistirmez. */
  titleEdited?: boolean;
  folder?: string | null;
  /** Ilk acilista gosterilen ornek not (yapay zekaya gonderilmez, esitlenmez). */
  sample?: boolean;
  /** Kullanicinin sildigi soru ve hatirlaticilar (kagittaki hali); yeniden okununca geri eklenmez. */
  dismissed?: string[];
}

/** Liste ekraninda kullanilan hafif ozet (darbeler olmadan). */
export interface NoteMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  preview: string;
  openItems: number;
  strokeCount: number;
  meeting: boolean;
  sample?: boolean;
}

export function toMeta(note: Note): NoteMeta {
  const preview = (note.analysis?.summary || note.analysis?.text || '').slice(0, 160);
  return {
    id: note.id,
    title: note.title,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    preview,
    // Acik oge: bitmemis gorev/hatirlatma ya da henuz cevaplanmamis soru.
    openItems: note.insights.filter((i) =>
      i.kind === 'task' || i.kind === 'reminder'
        ? i.status !== 'done'
        : (i.kind === 'question' || i.kind === 'research') && i.status !== 'answered' && i.status !== 'done',
    ).length,
    strokeCount: note.strokes.length,
    meeting: note.meeting != null,
    sample: note.sample || undefined,
  };
}
