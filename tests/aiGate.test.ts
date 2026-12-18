/**
 * Yapay zeka hiz kapisi: ortak kova, oncelik payi, veritabani cagrisi ve
 * kova ulasilamazken istegin gecirilmesi.
 */
import { describe, expect, it } from 'vitest';

import { createAiGate, dbBucket, memoryBucket } from '../server/aiGate';

describe('hiz kapisi (token bucket)', () => {
  it('patlama payi kadar istek gecer, sonra kova dakikalik hizla dolar', async () => {
    let t = 0;
    const gate = createAiGate({ rpm: 60, burst: 5, store: memoryBucket(() => t) });
    const first = await Promise.all(Array.from({ length: 7 }, () => gate.take('pro')));
    expect(first.filter(Boolean)).toHaveLength(5);
    expect(await gate.take('pro')).toBe(false);
    // Dakikada 60 = saniyede 1 jeton.
    t += 1000;
    expect(await gate.take('pro')).toBe(true);
    expect(await gate.take('pro')).toBe(false);
    // Kova kapasitesinden fazla dolmaz.
    t += 10 * 60_000;
    const later = await Promise.all(Array.from({ length: 8 }, () => gate.take('pro')));
    expect(later.filter(Boolean)).toHaveLength(5);
  });

  it('kova azalinca once Pro ve sorular, en son misafirler gecer', async () => {
    const t = 0;
    const gate = createAiGate({ rpm: 60, burst: 10, store: memoryBucket(() => t) });
    // Misafir payi: kovada 4 jeton kalmali (10 * 0.4). 6 misafir gecer.
    let guests = 0;
    while (await gate.take('guest')) guests++;
    expect(guests).toBe(6);
    // Kalan 4 jetonun 2'sini okumalar (kovada 2 kalmali), 1'ini sorular (1 kalmali), sonuncuyu Pro kullanir.
    expect(await gate.take('read')).toBe(true);
    expect(await gate.take('read')).toBe(true);
    expect(await gate.take('read')).toBe(false);
    expect(await gate.take('answer')).toBe(true);
    expect(await gate.take('answer')).toBe(false);
    expect(await gate.take('pro')).toBe(true);
    expect(await gate.take('pro')).toBe(false);
  });

  it('kova ulasilamazsa istek gecirilir ve hata kaydedilir', async () => {
    const errors: unknown[] = [];
    const gate = createAiGate({
      rpm: 10,
      store: async () => {
        throw new Error('db down');
      },
      onError: (e) => errors.push(e),
    });
    expect(await gate.take('guest')).toBe(true);
    expect(errors).toHaveLength(1);
  });

  it('veritabani kovasi: dogru RPC, sunucu anahtari, oncelik payi', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response('false', { status: 200 });
    }) as unknown as typeof fetch;
    const gate = createAiGate({ rpm: 900, burst: 100, store: dbBucket('https://x.supabase.co/', 'svc-key', fake) });
    expect(await gate.take('read')).toBe(false);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://x.supabase.co/rest/v1/rpc/take_ai_token');
    expect(seen[0].init.method).toBe('POST');
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.apikey).toBe('svc-key');
    expect(h.Authorization).toBe('Bearer svc-key');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ p_name: 'gemini', p_rate_per_min: 900, p_burst: 100, p_reserve: 25 });
  });

  it('veritabani hata donerse (kapi gecirir)', async () => {
    const fake = (async () => new Response('{"message":"x"}', { status: 500 })) as unknown as typeof fetch;
    const gate = createAiGate({ rpm: 10, store: dbBucket('https://x.supabase.co', 'k', fake) });
    expect(await gate.take('read')).toBe(true);
  });

  it('varsayilan patlama payi 10 saniyelik istektir (en az 3)', async () => {
    const seen: number[] = [];
    const store = async (_n: string, _r: number, burst: number) => (seen.push(burst), true);
    await createAiGate({ rpm: 600, store }).take('pro');
    await createAiGate({ rpm: 5, store }).take('pro');
    expect(seen).toEqual([100, 3]);
  });
});
