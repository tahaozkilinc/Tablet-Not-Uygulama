/**
 * Guncel veri: bazi sorularin cevabi modelin bildigiyle degil, o gunun
 * verisiyle verilmelidir. Google aramasi her zaman kullanilamadigi icin
 * (ucretsiz katmanda arama kotasi olmayabilir) doviz kurlari dogrudan resmi
 * kaynaktan cekilip modele "guncel veri" olarak verilir.
 *
 * Kaynaklar:
 *  - TCMB gosterge niteligindeki doviz kurlari (her is gunu 15:30'da yayinlanir).
 *  - Yedek: Avrupa Merkez Bankasi referans kurlari (Frankfurter API).
 *  - Zamana bagli her soru (mac sonucu, haber, hava durumu, fiyat, borsa...):
 *    internet aramasi (Tavily). TAVILY_API_KEY verilmemisse arama yapilmaz;
 *    model o zaman guncel bilgiye ulasamadigini acikca soyler.
 */

export interface LiveData {
  /** Modele verilecek metin (kaynak ve tarih dahil). */
  text: string;
  sources: { title: string; url: string }[];
}

type Fetch = (
  url: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string>; method?: string; body?: string },
) => Promise<{ ok: boolean; text(): Promise<string> }>;

/**
 * Soru guncel bilgi gerektiriyor mu? (bugun, son dakika, mac, skor, hava,
 * haber, fiyat, borsa, kripto, secim... ya da bu yilin / gelecegin tarihi.)
 */
const TIMELY_STEMS = [
  'bugün', 'bugun', 'dünkü', 'şu an', 'şuan', 'güncel', 'son dakika', 'son durum', 'en güncel',
  'bu hafta', 'bu ay', 'bu sezon', 'geçen hafta', 'yarınki', 'maç', 'skor', 'kaç kaç', 'sonuçları',
  'kim kazandı', 'kazandı', 'kazanan', 'yendi', 'puan durumu', 'ligde', 'şampiyon', 'transfer', 'hava durumu', 'hava nasıl',
  'sıcaklık', 'yağmur', 'kar yağ', 'haberi', 'haberler', 'gündem', 'deprem', 'seçim', 'borsa', 'hisse', 'endeks',
  'altın', 'bitcoin', 'ethereum', 'kripto', 'fiyat', 'kaç para', 'zamm', 'zamlı', 'enflasyon', 'faiz', 'asgari ücret',
  'akaryakıt', 'benzin', 'motorin', 'trafik', 'uçuş', 'açık mı', 'nöbetçi', 'vizyonda', 'konser',
  'today', 'yesterday', 'tonight', 'right now', 'currently', 'latest', 'score', 'who won',
  'weather', 'forecast', 'price', 'stock', 'election', 'earthquake',
];
// Kisa ya da baska kelimelerin basi olabilen sozcukler yalnizca tam kelime olarak
// aranir ("zam" ama "zaman" degil, "dün" ama "dünya" degil).
const TIMELY_WORDS = ['dün', 'dun', 'şimdi', 'en son', 'mac', 'maci', 'macı', 'sonucu', 'lig', 'ligi', 'haber', 'zam', 'zamlar', 'bist', 'btc', 'live', 'news', 'result', 'results'];
const TIMELY = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:${TIMELY_STEMS.join('|')})|(?:${TIMELY_WORDS.join('|')})(?![\\p{L}\\p{N}]))`,
  'u',
);

export function isTimely(question: string, year = new Date().getFullYear()): boolean {
  const q = question.toLocaleLowerCase('tr');
  if (TIMELY.test(q)) return true;
  // "2026 seçimleri", "2027 bütçesi" gibi bu yilin ya da sonrasinin tarihi
  return (q.match(/\b(20\d\d)\b/g) ?? []).some((y) => Number(y) >= year);
}

// Turkce ekler icin yalnizca kelimenin basi aranir ("doları", "dolar'ın", "euroya").
const L = '(?<![\\p{L}\\p{N}])';
const stem = (...w: string[]) => new RegExp(`${L}(${w.join('|')})`, 'u');
const word = (...w: string[]) => new RegExp(`${L}(${w.join('|')})(?![\\p{L}\\p{N}])`, 'u');

const CURRENCIES: { code: string; tr: string; words: RegExp }[] = [
  { code: 'USD', tr: 'ABD doları', words: /\$|(?<![\p{L}\p{N}])(dolar|usd)(?!\s*(kanada|avustralya))/u },
  { code: 'EUR', tr: 'Euro', words: /€|(?<![\p{L}\p{N}])(euro|avro|eur(?![\p{L}]))/u },
  { code: 'GBP', tr: 'İngiliz sterlini', words: /£|(?<![\p{L}\p{N}])(sterlin|pound|gbp)/u },
  { code: 'CHF', tr: 'İsviçre frangı', words: stem('isviçre frang', 'frank', 'chf') },
  { code: 'JPY', tr: 'Japon yeni', words: stem('japon yen', 'jpy') },
  { code: 'SAR', tr: 'Suudi Arabistan riyali', words: stem('riyal', 'sar(?![\\p{L}])') },
  { code: 'RUB', tr: 'Rus rublesi', words: stem('ruble', 'rub(?![\\p{L}])') },
  { code: 'CNY', tr: 'Çin yuanı', words: stem('yuan', 'cny') },
  { code: 'CAD', tr: 'Kanada doları', words: stem('kanada dolar', 'cad(?![\\p{L}])') },
  { code: 'AUD', tr: 'Avustralya doları', words: stem('avustralya dolar', 'aud(?![\\p{L}])') },
  { code: 'KWD', tr: 'Kuveyt dinarı', words: stem('kuveyt dinar', 'kwd') },
  { code: 'AZN', tr: 'Azerbaycan manatı', words: stem('manat', 'azn') },
];
// "kur" ve "kuru" tek basina (toplanti kur, kuru temizleme) doviz sayilmaz; para birimi adi gecmiyorsa bu kelimeler aranir.
const FX_WORDS = word('döviz\\p{L}*', 'doviz\\p{L}*', 'parite', 'exchange rates?', 'kurlar\\p{L}*', 'kaç tl', 'kac tl', 'tl karşılığı', 'merkez bankası kur\\p{L}*');

/** Soru doviz kuruyla mi ilgili? Ilgiliyse hangi para birimleri. */
export function currenciesIn(question: string): string[] {
  const q = question.toLocaleLowerCase('tr');
  const found = CURRENCIES.filter((c) => c.words.test(q)).map((c) => c.code);
  // "Kanada doları" sorusunda ABD doları da eslesir; ozel olan varsa genel olani birak.
  const specific = found.filter((c) => c !== 'USD');
  const list = found.includes('USD') && (specific.includes('CAD') || specific.includes('AUD')) ? specific : found;
  if (list.length) return list;
  return FX_WORDS.test(q) ? ['USD', 'EUR', 'GBP'] : [];
}

const num = (s: string | undefined) => {
  const v = Number(String(s ?? '').trim());
  return Number.isFinite(v) && v > 0 ? v : null;
};
const tl = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** TCMB today.xml icinden istenen kurlari okur. */
export function parseTcmb(xml: string, codes: string[]): { date: string; lines: string[] } | null {
  const date = /Tarih="([^"]+)"/.exec(xml)?.[1] ?? '';
  const lines: string[] = [];
  for (const code of codes) {
    const block = new RegExp(`<Currency[^>]*CurrencyCode="${code}"[^>]*>([\\s\\S]*?)</Currency>`).exec(xml)?.[1];
    if (!block) continue;
    const get = (tag: string) => num(new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(block)?.[1]);
    const unit = get('Unit') ?? 1;
    const buy = get('ForexBuying');
    const sell = get('ForexSelling');
    const bSell = get('BanknoteSelling');
    if (!buy && !sell) continue;
    const name = CURRENCIES.find((c) => c.code === code)?.tr ?? code;
    const parts = [buy ? `döviz alış ${tl(buy)} TL` : '', sell ? `döviz satış ${tl(sell)} TL` : '', bSell ? `efektif satış ${tl(bSell)} TL` : ''].filter(Boolean);
    lines.push(`- ${unit} ${code} (${name}): ${parts.join(', ')}`);
  }
  return lines.length ? { date, lines } : null;
}

const TCMB_URL = 'https://www.tcmb.gov.tr/kurlar/today.xml';
const TCMB_PAGE = 'https://www.tcmb.gov.tr/kurlar/kurlar_tr.html';
const ECB_URL = 'https://api.frankfurter.dev/v1/latest';

async function getText(fetchImpl: Fetch, url: string, ms = 5000): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Hatt/1.0 (+https://hattnote.com)' } });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function liveDataSource(
  fetchImpl: Fetch = fetch as unknown as Fetch,
  now: () => number = Date.now,
  opts: { tavilyKey?: string } = {},
) {
  let cache: { at: number; xml: string } | null = null;
  const searches = new Map<string, { at: number; data: LiveData | null }>();

  /** Internet aramasi (Tavily): ilk 5 sonucun basligi, tarihi ve ozeti. */
  async function webSearch(question: string): Promise<LiveData | null> {
    if (!opts.tavilyKey) return null;
    const key = question.trim().toLocaleLowerCase('tr');
    const hit = searches.get(key);
    if (hit && now() - hit.at < 5 * 60_000) return hit.data;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    let data: LiveData | null = null;
    try {
      const r = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.tavilyKey}` },
        body: JSON.stringify({ query: question.slice(0, 380), search_depth: 'basic', max_results: 5, include_answer: false }),
      });
      if (r.ok) {
        const j = JSON.parse(await r.text()) as { results?: { title?: string; url?: string; content?: string; published_date?: string }[] };
        const results = (j.results ?? []).filter((x) => x.url && x.content).slice(0, 5);
        if (results.length) {
          data = {
            text: `İnternet araması sonuçları (${new Date(now()).toISOString().slice(0, 16).replace('T', ' ')} UTC):\n${results
              .map((x, i) => `${i + 1}. ${x.title ?? ''}${x.published_date ? ` (${x.published_date})` : ''}: ${String(x.content).replace(/\s+/g, ' ').slice(0, 500)} [${x.url}]`)
              .join('\n')}`,
            sources: results.slice(0, 4).map((x) => ({ title: x.title || x.url!, url: x.url! })),
          };
        }
      }
    } catch {
      data = null;
    } finally {
      clearTimeout(timer);
    }
    if (searches.size > 200) searches.clear();
    searches.set(key, { at: now(), data });
    return data;
  }

  async function tcmbXml(): Promise<string | null> {
    if (cache && now() - cache.at < 10 * 60_000) return cache.xml;
    const xml = await getText(fetchImpl, TCMB_URL);
    if (xml && xml.includes('<Currency')) cache = { at: now(), xml };
    return cache?.xml ?? null;
  }

  async function ecb(codes: string[]): Promise<LiveData | null> {
    const body = await getText(fetchImpl, `${ECB_URL}?base=TRY&symbols=${codes.filter((c) => c !== 'TRY').join(',')}`);
    if (!body) return null;
    try {
      const j = JSON.parse(body) as { date?: string; rates?: Record<string, number> };
      const lines = codes
        .filter((c) => j.rates?.[c])
        .map((c) => `- 1 ${c} (${CURRENCIES.find((x) => x.code === c)?.tr ?? c}): yaklaşık ${tl(1 / j.rates![c])} TL`);
      if (!lines.length) return null;
      return {
        text: `Avrupa Merkez Bankası referans kurları, ${j.date ?? ''} tarihli:\n${lines.join('\n')}`,
        sources: [{ title: 'Avrupa Merkez Bankası referans kurları', url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html' }],
      };
    } catch {
      return null;
    }
  }

  async function fx(question: string): Promise<LiveData | null> {
    const codes = currenciesIn(question);
    if (!codes.length) return null;
    const xml = await tcmbXml();
    const parsed = xml ? parseTcmb(xml, codes) : null;
    if (parsed) {
      return {
        text: `Türkiye Cumhuriyet Merkez Bankası (TCMB) gösterge niteliğindeki döviz kurları, ${parsed.date} tarihli bülten (her iş günü 15:30'da yayımlanır; piyasa kuru gün içinde değişebilir):\n${parsed.lines.join('\n')}`,
        sources: [{ title: 'TCMB gösterge niteliğindeki döviz kurları', url: TCMB_PAGE }],
      };
    }
    return ecb(codes);
  }

  /**
   * Soruya uygun guncel veri: doviz kuru sorusunda resmi kur, zamana bagli
   * her soruda (ve arastirma isteklerinde) internet aramasi. Hicbiri yoksa null.
   */
  return async function liveData(question: string, kind: 'question' | 'research' = 'question'): Promise<LiveData | null> {
    const wantSearch = kind === 'research' || isTimely(question, new Date(now()).getFullYear());
    const [rates, found] = await Promise.all([fx(question), wantSearch ? webSearch(question) : Promise.resolve(null)]);
    const parts = [rates, found].filter((x): x is LiveData => !!x);
    if (!parts.length) return null;
    return { text: parts.map((p) => p.text).join('\n\n'), sources: parts.flatMap((p) => p.sources).slice(0, 6) };
  };
}
