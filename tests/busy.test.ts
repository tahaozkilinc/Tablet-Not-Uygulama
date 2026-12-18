/**
 * Sunucu "yogun" derse uygulama hata gostermeden bekleyip yeniden dener.
 */
import { describe, expect, it } from 'vitest';

import { busyDelayMs, retryWhenBusy } from '@/ai/busy';
import { AiError } from '@/ai/claude';

describe('yogunlukta otomatik yeniden deneme', () => {
  it('sunucunun onerdigi sure kadar bekler, artarak; sonra basarir', async () => {
    const waits: number[] = [];
    let n = 0;
    const out = await retryWhenBusy(
      async () => {
        if (++n < 3) throw new AiError('yogun', 'busy', 10);
        return 'tamam';
      },
      { sleep: async (ms) => void waits.push(ms), random: () => 0.5 },
    );
    expect(out).toBe('tamam');
    expect(waits).toEqual([10_000, 20_000]);
  });

  it('denemeler biterse anlasilir "yogun" hatasi verir', async () => {
    let n = 0;
    await expect(
      retryWhenBusy(
        async () => {
          n++;
          throw new AiError('Şu an çok yoğun; notunuz birazdan otomatik okunacak.', 'busy', 5);
        },
        { sleep: async () => {}, retries: 2 },
      ),
    ).rejects.toMatchObject({ code: 'busy', message: expect.stringMatching(/yeniden deneyin/) });
    expect(n).toBe(3);
  });

  it('baska hatalarda beklemez', async () => {
    let n = 0;
    await expect(
      retryWhenBusy(
        async () => {
          n++;
          throw new AiError('kota', 'quota');
        },
        { sleep: async () => {} },
      ),
    ).rejects.toMatchObject({ code: 'quota' });
    expect(n).toBe(1);
  });

  it('bekleme 3-60 saniye arasinda kalir ve dagitilir', () => {
    expect(busyDelayMs(undefined, 0, () => 0.5)).toBe(15_000);
    expect(busyDelayMs(1, 0, () => 0.5)).toBe(3_000);
    expect(busyDelayMs(40, 2, () => 0.5)).toBe(60_000);
    expect(busyDelayMs(10, 0, () => 0)).toBe(8_500);
    expect(busyDelayMs(10, 0, () => 1)).toBe(11_500);
  });
});
