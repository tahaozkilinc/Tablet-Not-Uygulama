/**
 * Guncel veri: bazi sorularin cevabi modelin bildigiyle degil, o gunun
 * verisiyle verilmelidir. Google aramasi her zaman kullanilamadigi icin
 * (ucretsiz katmanda arama kotasi olmayabilir) doviz kurlari dogrudan resmi
 * kaynaktan cekilip modele "guncel veri" olarak verilir.
 *
 * Kaynaklar:
 *  - TCMB gosterge niteligindeki doviz kurlari (her is gunu 15:30'da yayinlanir).
 *  - Yedek: Avrupa Merkez Bankasi referans kurlari (Frankfurter API).
 */

export interface LiveData {
  /** Modele verilecek metin (kaynak ve tarih dahil). */
  text: string;
  sources: { title: string; url: string }[];
}

type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; text(): Promise<string> }>;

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

export function liveDataSource(fetchImpl: Fetch = fetch as unknown as Fetch, now: () => number = Date.now) {
  let cache: { at: number; xml: string } | null = null;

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

  /** Soruya uygun guncel veri; yoksa null (soru doviz kuruyla ilgili degil ya da kaynaga ulasilamadi). */
  return async function liveData(question: string): Promise<LiveData | null> {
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
  };
}
