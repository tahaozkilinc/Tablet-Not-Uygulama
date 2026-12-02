import { describe, expect, it } from 'vitest';

import { currenciesIn, liveDataSource, parseTcmb } from '../server/liveData';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="02.12.2026" Date="12/02/2026" Bulten_No="2026/230">
<Currency CrossOrder="0" Kod="USD" CurrencyCode="USD"><Unit>1</Unit><Isim>ABD DOLARI</Isim><ForexBuying>41.2345</ForexBuying><ForexSelling>41.3087</ForexSelling><BanknoteBuying>41.2056</BanknoteBuying><BanknoteSelling>41.3707</BanknoteSelling></Currency>
<Currency CrossOrder="9" Kod="EUR" CurrencyCode="EUR"><Unit>1</Unit><Isim>EURO</Isim><ForexBuying>48.1000</ForexBuying><ForexSelling>48.1866</ForexSelling><BanknoteBuying>48.0663</BanknoteBuying><BanknoteSelling>48.2589</BanknoteSelling></Currency>
<Currency CrossOrder="5" Kod="JPY" CurrencyCode="JPY"><Unit>100</Unit><Isim>JAPON YENİ</Isim><ForexBuying>27.1</ForexBuying><ForexSelling>27.3</ForexSelling><BanknoteBuying></BanknoteBuying><BanknoteSelling></BanknoteSelling></Currency>
</Tarih_Date>`;

describe('döviz sorusunu tanıma', () => {
  it('para birimini Türkçe eklerle de bulur', () => {
    expect(currenciesIn('Dolar kuru şu an kaç TL?')).toEqual(['USD']);
    expect(currenciesIn("Euro'nun bugünkü değeri ne?")).toEqual(['EUR']);
    expect(currenciesIn('100 doları TL karşılığı')).toEqual(['USD']);
    expect(currenciesIn('Kanada doları kaç lira')).toEqual(['CAD']);
    expect(currenciesIn('Japon yeni ne kadar')).toEqual(['JPY']);
    expect(currenciesIn('döviz kurları nasıl')).toEqual(['USD', 'EUR', 'GBP']);
  });
  it('döviz dışı soruları karıştırmaz', () => {
    expect(currenciesIn('Toplantıyı kur ve yarın ara')).toEqual([]);
    expect(currenciesIn('Kuru temizlemeci nerede?')).toEqual([]);
    expect(currenciesIn('Yeni ofis ne zaman açılıyor?')).toEqual([]);
    expect(currenciesIn('KDV iadesi ne zaman yatar?')).toEqual([]);
  });
});

describe('TCMB kurları', () => {
  it('bülten tarihini ve istenen kurları okur', () => {
    const r = parseTcmb(XML, ['USD', 'JPY']);
    expect(r?.date).toBe('02.12.2026');
    expect(r?.lines[0]).toContain('1 USD');
    expect(r?.lines[0]).toContain('41,3087');
    expect(r?.lines[1]).toContain('100 JPY');
  });

  it('kaynağa ulaşılamazsa yedek kaynağa geçer, o da yoksa veri uydurmaz', async () => {
    const fail = liveDataSource(async () => ({ ok: false, text: async () => '' }));
    expect(await fail('Dolar kaç TL?')).toBeNull();
    const ok = liveDataSource(async (url: string) => ({ ok: true, text: async () => (url.includes('tcmb') ? XML : '') }));
    const live = await ok('Dolar kaç TL?');
    expect(live?.text).toContain('TCMB');
    expect(live?.sources[0].url).toContain('tcmb.gov.tr');
    expect(await ok('Raporu kim yazacak?')).toBeNull();
  });
});
