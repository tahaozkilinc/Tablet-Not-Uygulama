/**
 * Referans (davet) kodu istemci mantigi: kodun tek bicime indirgenmesi, bicim
 * dogrulamasi ve sunucu RPC'sinin (set_referral_code) sonuclarinin dogru
 * eslenmesi. Gercek kod kaydini sunucudaki guvenlik-tanimli fonksiyon yapar;
 * burada yalnizca istemci tarafi denenir (supabase taklit edilir).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/auth', () => ({ supabase: { rpc } }));

import { normalizeReferral, submitReferral, validReferralFormat } from '@/lib/referral';

afterEach(() => rpc.mockReset());

describe('referans kodu bicimi', () => {
  it('bosluklari atar ve buyuk harfe cevirir', () => {
    expect(normalizeReferral(' ahmet 10 ')).toBe('AHMET10');
    expect(normalizeReferral('Yt-Kanal')).toBe('YT-KANAL');
  });

  it('gecerli bicim yalniz A-Z 0-9 ve 3-24 karakter', () => {
    expect(validReferralFormat('ahmet10')).toBe(true);
    expect(validReferralFormat('ABC')).toBe(true);
    expect(validReferralFormat('ab')).toBe(false); // cok kisa
    expect(validReferralFormat('a'.repeat(25))).toBe(false); // cok uzun
    expect(validReferralFormat('kod-1')).toBe(false); // tire
    expect(validReferralFormat('türk1')).toBe(false); // turkce harf
  });
});

describe('submitReferral', () => {
  it('gecersiz bicimi sunucuya hic gondermeden eler', async () => {
    expect(await submitReferral('ab')).toBe('invalid');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('kodu normalize ederek dogru RPC ile gonderir, ok doner', async () => {
    rpc.mockResolvedValue({ data: 'ok', error: null });
    expect(await submitReferral(' ahmet10 ')).toBe('ok');
    expect(rpc).toHaveBeenCalledWith('set_referral_code', { p_code: 'AHMET10' });
  });

  it('kullanicinin zaten kodu varsa already', async () => {
    rpc.mockResolvedValue({ data: 'already', error: null });
    expect(await submitReferral('ahmet10')).toBe('already');
  });

  it('sunucu kodu tanimadiysa invalid', async () => {
    rpc.mockResolvedValue({ data: 'invalid', error: null });
    expect(await submitReferral('YOKKOD')).toBe('invalid');
  });

  it('sunucu hatasinda error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await submitReferral('ahmet10')).toBe('error');
  });
});
