/** Not aramasi: Turkce harfler, ekler, yazim farklari, siralama ve parcalara bolme. */
import { describe, expect, it } from 'vitest';

import { chunkNote, editDistance, fold, type NoteLike, queryTerms, searchableText, searchNotes, termMatch, topPassages } from '@/lib/searchCore';

const day = 86_400_000;
const base = Date.UTC(2026, 10, 20, 9);

function note(id: string, title: string, text: string, extra: Partial<NoteLike> = {}): NoteLike {
  return {
    id,
    title,
    createdAt: base,
    updatedAt: base,
    meeting: null,
    analysis: { text, summary: '' },
    insights: [],
    ...extra,
  };
}

const NOTES: NoteLike[] = [
  note('n1', 'Bütçe toplantısı', 'Q1 bütçesi onaylandı.\nPazarlama harcamaları yüzde 10 azaltılacak.', {
    insights: [
      { kind: 'question', text: 'KDV ne demek?', answer: 'Katma Değer Vergisi, mal ve hizmet teslimlerinde alınan dolaylı vergidir.', status: 'answered' },
      { kind: 'task', text: 'Raporu bitir', assignee: 'Ayşe', due: new Date(base + 7 * day).toISOString(), status: 'open' },
      { kind: 'decision', text: 'Q1 bütçesi onaylandı', status: 'open' },
    ],
    meeting: { eventTitle: 'Finans haftalık', attendees: ['Ayşe Yılmaz', 'Mehmet Demir'] },
    updatedAt: base + 3 * day,
  }),
  note('n2', 'Satış planı', 'İstanbul ve İzmir bayileriyle görüşülecek.\nIşık firmasının teklifi bekleniyor.', { updatedAt: base + 2 * day }),
  note('n3', 'Ürün yol haritası', 'Mobil uygulamada arama özelliği geliştirilecek.\nToplantıda tasarım ekibi sunum yaptı.', { updatedAt: base + day }),
  note('n4', 'İK görüşmesi', 'Yeni işe alımlar için mülakat takvimi hazırlanacak.', { updatedAt: base }),
];

describe('Turkce harf sadelestirme', () => {
  it('buyuk/kucuk ve noktali/noktasiz harfleri ayni kabul eder', () => {
    expect(fold('İSTANBUL')).toBe('istanbul');
    expect(fold('IŞIK')).toBe('isik');
    expect(fold('ışık')).toBe('isik');
    expect(fold('Bütçe ÇĞÖŞÜ')).toBe('butce cgosu');
    expect(fold('Café')).toBe('cafe');
  });
  it('sorgudan sik kelimeleri atar, hepsi sik kelimeyse korur', () => {
    expect(queryTerms('KDV ne demek?')).toEqual(['kdv', 'demek']);
    expect(queryTerms('bu ve şu')).toEqual(['bu', 've', 'su']);
  });
});

describe('kelime eslestirme', () => {
  it('ekleri tolere eder', () => {
    expect(termMatch('toplanti', 'toplantisinda')).toBeGreaterThanOrEqual(0.9);
    expect(termMatch('toplantida', 'toplanti')).toBeGreaterThanOrEqual(0.75);
    expect(termMatch('butcesi', 'butceyi')).toBeGreaterThanOrEqual(0.6);
  });
  it('kucuk yazim farklarini tolere eder, ilgisiz kelimeyi eslestirmez', () => {
    expect(termMatch('butce', 'bucte')).toBe(0.5); // harf yer degistirmesi
    expect(termMatch('pazarlama', 'pazarlma')).toBeGreaterThanOrEqual(0.5);
    expect(termMatch('pazarlama', 'pzarlama')).toBe(0.5);
    expect(termMatch('rapor', 'kapak')).toBe(0);
    expect(termMatch('kdv', 'kdd')).toBe(0); // cok kisa kelimede yazim farki kabul edilmez
    expect(editDistance('abc', 'xyzw', 1)).toBeGreaterThan(1);
  });
});

describe('not aramasi', () => {
  it('Turkce harf yazmadan bulur', () => {
    expect(searchNotes(NOTES, 'butce')[0].noteId).toBe('n1');
    expect(searchNotes(NOTES, 'istanbul')[0].noteId).toBe('n2');
    expect(searchNotes(NOTES, 'ISIK')[0].noteId).toBe('n2');
  });
  it('ekli kelimelerle bulur', () => {
    expect(searchNotes(NOTES, 'toplantısında').map((h) => h.noteId)).toEqual(expect.arrayContaining(['n1', 'n3']));
    expect(searchNotes(NOTES, 'bayiler')[0].noteId).toBe('n2');
  });
  it('yazim hatasina ragmen bulur ve bunu belirtir', () => {
    expect(searchNotes(NOTES, 'pazarlma')[0].noteId).toBe('n1');
    const h = searchNotes(NOTES, 'pzarlama')[0];
    expect(h.noteId).toBe('n1');
    expect(h.match).toBe('fuzzy');
  });
  it('ortak kok kurali ilgisiz kelimeleri eslestirmez', () => {
    expect(termMatch('toplantisinda', 'toplumsal')).toBe(0);
    expect(termMatch('kalemler', 'kalemsiz')).toBe(0);
  });
  it('soru cevaplarinda, gorevlerde ve katilimcilarda da arar', () => {
    expect(searchNotes(NOTES, 'katma değer vergisi')[0].noteId).toBe('n1');
    expect(searchNotes(NOTES, 'Ayşe raporu')[0].noteId).toBe('n1');
    expect(searchNotes(NOTES, 'Mehmet Demir')[0].noteId).toBe('n1');
  });
  it('tum kelimeleri iceren not once gelir; basliktaki eslesme metindekinden agirdir', () => {
    const r = searchNotes(NOTES, 'toplantı tasarım');
    expect(r[0].noteId).toBe('n3');
    const t = searchNotes(NOTES, 'toplantı');
    expect(t[0].noteId).toBe('n1'); // baslikta "toplantısı"
  });
  it('alakasiz sorguda sonuc dondurmez', () => {
    expect(searchNotes(NOTES, 'uzay mekiği')).toEqual([]);
    expect(searchNotes(NOTES, '   ')).toEqual([]);
  });
  it('kisa bolum ve vurgu araliklari dogru', () => {
    const h = searchNotes(NOTES, 'mülakat')[0];
    expect(h.noteId).toBe('n4');
    const [s, e] = h.highlights[0];
    expect(h.snippet.slice(s, e)).toBe('mülakat');
  });
});

describe('parcalara bolme', () => {
  it('baslik, toplanti, soru, gorev ve karar parcalari olusur', () => {
    const c = chunkNote(NOTES[0]);
    expect(c[0].kind).toBe('title');
    expect(c[0].content).toContain('Katılımcılar: Ayşe Yılmaz, Mehmet Demir');
    expect(c.find((x) => x.kind === 'question')?.content).toContain('Cevap: Katma Değer Vergisi');
    expect(c.find((x) => x.kind === 'tasks')?.content).toContain('sorumlu: Ayşe');
    expect(c.find((x) => x.kind === 'decisions')?.content).toContain('Karar: Q1');
    expect(c.map((x) => x.idx)).toEqual(c.map((_, i) => i));
  });
  it('cok uzun metni sinirli parcalara boler', () => {
    const long = note('x', 'Uzun', Array.from({ length: 400 }, (_, i) => `Satır ${i} ` + 'kelime '.repeat(20)).join('\n'));
    const c = chunkNote(long);
    expect(c.length).toBeLessThanOrEqual(80);
    expect(Math.max(...c.map((x) => x.content.length))).toBeLessThanOrEqual(1500);
    expect(searchableText(long).length).toBeLessThanOrEqual(200_000);
  });
  it('yapay zekaya gidecek parcalar sinirli ve ilgili notlardan', () => {
    const p = topPassages(NOTES, 'KDV');
    expect(p[0].noteId).toBe('n1');
    expect(p[0].text).toContain('Katma Değer');
    expect(p.reduce((s, x) => s + x.text.length, 0)).toBeLessThanOrEqual(12_000);
    // Eslesme yoksa en yeni notlar verilir (ornegin "gecen hafta ne konustuk")
    expect(topPassages(NOTES, 'zzzz qqqq').length).toBeGreaterThan(0);
  });
});
