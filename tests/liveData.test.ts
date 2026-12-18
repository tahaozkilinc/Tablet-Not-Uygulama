import { describe, expect, it } from 'vitest';

import { currenciesIn, isTimely, liveDataSource, parseTcmb } from '../server/liveData';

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

describe('zamana bağlı soruları tanıma', () => {
  it('maç, haber, hava, fiyat gibi güncel soruları tanır', () => {
    for (const q of [
      'Dün Fenerbahçe maçı kaç kaç bitti?',
      'Galatasaray kimi yendi?',
      'İstanbul hava durumu yarın nasıl?',
      'Gram altın ne kadar?',
      'Bitcoin şu an kaç dolar?',
      'Asgari ücret zammı açıklandı mı?',
      'Son dakika deprem haberi',
      'Who won the Champions League final?',
      '2026 seçim sonuçları',
    ]) {
      expect(isTimely(q, 2026), q).toBe(true);
    }
  });
  it('zamandan bağımsız soruları aramaya göndermez', () => {
    for (const q of ['KDV ne demek?', 'Raporu kim yazacak?', 'Fotosentez nasıl olur?', '1923 yılında ne oldu?']) {
      expect(isTimely(q, 2026), q).toBe(false);
    }
  });
});

describe('internet araması', () => {
  const TAVILY = JSON.stringify({
    results: [
      { title: 'Fenerbahçe 2-1 Beşiktaş', url: 'https://ornek.com/mac', content: 'Derbide Fenerbahçe 2-1 kazandı.', published_date: '2026-12-01' },
      { title: 'Eksik içerik', url: 'https://ornek.com/bos' },
    ],
  });

  it('anahtar varsa güncel soruda arar, sonuçları kaynaklarıyla verir', async () => {
    const calls: { url: string; init?: { headers?: Record<string, string>; body?: string } }[] = [];
    const src = liveDataSource(
      async (url, init) => {
        calls.push({ url, init });
        return { ok: true, text: async () => (url.includes('tavily') ? TAVILY : '') };
      },
      () => Date.UTC(2026, 11, 2, 12, 0),
      { tavilyKey: 'test-anahtar' },
    );
    const live = await src('Dünkü derbi kaç kaç bitti?');
    expect(live?.text).toContain('Fenerbahçe 2-1');
    expect(live?.text).toContain('2026-12-01');
    expect(live?.sources).toEqual([{ title: 'Fenerbahçe 2-1 Beşiktaş', url: 'https://ornek.com/mac' }]);
    const call = calls.find((c) => c.url.includes('tavily'));
    expect(call?.init?.headers?.Authorization).toBe('Bearer test-anahtar');
    expect(JSON.parse(call?.init?.body ?? '{}').query).toContain('derbi');

    // ayni soru kisa surede tekrar sorulursa yeniden aranmaz
    await src('Dünkü derbi kaç kaç bitti?');
    expect(calls.filter((c) => c.url.includes('tavily'))).toHaveLength(1);
  });

  it('güncel olmayan soruda aramaz; araştırma isteğinde her zaman arar', async () => {
    let n = 0;
    const src = liveDataSource(
      async (url) => {
        if (url.includes('tavily')) n++;
        return { ok: true, text: async () => (url.includes('tavily') ? TAVILY : '') };
      },
      Date.now,
      { tavilyKey: 'k' },
    );
    expect(await src('KDV ne demek?')).toBeNull();
    expect(n).toBe(0);
    expect((await src('Rakip firmaları araştır', 'research'))?.sources[0].url).toBe('https://ornek.com/mac');
    expect(n).toBe(1);
  });

  it('anahtar yoksa ya da arama başarısızsa veri uydurmaz', async () => {
    const noKey = liveDataSource(async () => ({ ok: true, text: async () => TAVILY }));
    expect(await noKey('Dün maç kaç kaç bitti?')).toBeNull();
    const down = liveDataSource(async () => ({ ok: false, text: async () => '' }), Date.now, { tavilyKey: 'k' });
    expect(await down('Dün maç kaç kaç bitti?')).toBeNull();
  });

  it('döviz sorusunda resmi kuru ve arama sonucunu birlikte verir', async () => {
    const src = liveDataSource(
      async (url) => ({ ok: true, text: async () => (url.includes('tcmb') ? XML : url.includes('tavily') ? TAVILY : '') }),
      Date.now,
      { tavilyKey: 'k' },
    );
    const live = await src('Dolar bugün kaç TL?');
    expect(live?.text).toContain('TCMB');
    expect(live?.text).toContain('İnternet araması');
    expect(live?.sources[0].url).toContain('tcmb.gov.tr');
  });
});

describe('zamana bağlı soru: yanlış alarm vermez', () => {
  it('benzer kelimeleri güncel soru sanmaz', () => {
    for (const q of ['Toplantı ne zaman?', 'Dünya nüfusu yaklaşık kaç?', 'Machine learning nedir?', 'Şirket vizyonumuz ne olmalı?', 'Toplantının sonucunda ne karar verildi?']) {
      expect(isTimely(q, 2026), q).toBe(false);
    }
    for (const q of ['Benzine zam geldi mi?', 'Dün ne oldu borsada?', 'Maçın sonucu ne?', 'Süper Lig puan durumu']) {
      expect(isTimely(q, 2026), q).toBe(true);
    }
  });
});
