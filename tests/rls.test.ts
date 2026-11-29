/**
 * Veritabani guvenlik testleri: Supabase goci (migration) gercek PostgreSQL
 * uzerinde (PGlite) calistirilir; Supabase'in "anon", "authenticated" rolleri ve
 * auth.uid() fonksiyonu taklit edilir. Bir kullanicinin baskasinin verisini
 * okuyup okuyamadigi, deneme / abonelik tarihini degistirip degistiremedigi
 * ve hesap silip yeniden acarak tekrar deneme alip alamadigi denenir.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRATION = readFileSync(
  fileURLToPath(new URL('../supabase/migrations/20261129000000_kalem_init.sql', import.meta.url)),
  'utf8',
);

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

let db: PGlite;

async function as<T = Record<string, unknown>>(role: 'anon' | 'authenticated' | 'postgres', uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec('reset role');
  if (role !== 'postgres') {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
    await db.exec(`set role ${role}`);
  }
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

beforeAll(async () => {
  db = new PGlite();
  // Supabase ortaminin asgari taklidi
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema public to anon, authenticated;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  await db.exec(MIGRATION);
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'ali@example.com', '{"full_name":"Ali"}'), ($2, 'ayse@example.com', '{"name":"Ayşe"}')`, [A, B]);
});

afterAll(async () => {
  await db.close();
});

describe('profiller ve deneme', () => {
  it('kayit olunca 30 gunluk denemeyle profil olusur', async () => {
    const r = await as<{ full_name: string; days: number }>('postgres', null, `select full_name, round(extract(epoch from (trial_ends_at - now())) / 86400)::int as days from public.profiles where id = $1`, [A]);
    expect(r.rows[0]).toEqual({ full_name: 'Ali', days: 30 });
  });

  it('kullanici yalnizca kendi profilini gorur', async () => {
    const r = await as<{ id: string }>('authenticated', A, 'select id from public.profiles');
    expect(r.rows.map((x) => x.id)).toEqual([A]);
  });

  it('giris yapmamis kullanici profilleri hic okuyamaz', async () => {
    await expect(as('anon', null, 'select * from public.profiles')).rejects.toThrow(/permission denied/);
  });

  it('kullanici adini degistirebilir', async () => {
    await as('authenticated', A, `update public.profiles set full_name = 'Ali Veli' where id = $1`, [A]);
    const r = await as<{ full_name: string }>('postgres', null, 'select full_name from public.profiles where id = $1', [A]);
    expect(r.rows[0].full_name).toBe('Ali Veli');
  });

  it('baskasinin adini degistiremez (satir gorunmez)', async () => {
    const r = await as('authenticated', A, `update public.profiles set full_name = 'hack' where id = $1`, [B]);
    expect(r.affectedRows).toBe(0);
    const chk = await as<{ full_name: string }>('postgres', null, 'select full_name from public.profiles where id = $1', [B]);
    expect(chk.rows[0].full_name).toBe('Ayşe');
  });

  it('deneme suresini uzatamaz', async () => {
    await expect(as('authenticated', A, `update public.profiles set trial_ends_at = now() + interval '10 years' where id = $1`, [A])).rejects.toThrow(/permission denied/);
  });

  it('kendine abonelik veremez', async () => {
    await expect(as('authenticated', A, `update public.profiles set pro_expires_at = now() + interval '10 years' where id = $1`, [A])).rejects.toThrow(/permission denied/);
  });

  it('profil ekleyemez ve silemez', async () => {
    await expect(as('authenticated', A, `insert into public.profiles (id) values ($1)`, ['33333333-3333-4333-8333-333333333333'])).rejects.toThrow(/permission denied/);
    await expect(as('authenticated', A, `delete from public.profiles where id = $1`, [A])).rejects.toThrow(/permission denied/);
  });

  it('deneme kayitlarini (e-posta ozetleri) goremez', async () => {
    await expect(as('authenticated', A, 'select * from public.trial_ledger')).rejects.toThrow(/permission denied/);
  });

  it('cok uzun ad reddedilir', async () => {
    await expect(as('authenticated', A, `update public.profiles set full_name = repeat('x', 101) where id = $1`, [A])).rejects.toThrow(/check constraint/);
  });
});

describe('tekrar deneme suistimali', () => {
  it('hesap silinip ayni e-postayla yeniden acilinca deneme verilmez', async () => {
    await as('postgres', null, 'delete from auth.users where id = $1', [B]);
    const gone = await as('postgres', null, 'select 1 from public.profiles where id = $1', [B]);
    expect(gone.rows).toHaveLength(0); // cascade ile silindi
    const B2 = '44444444-4444-4444-8444-444444444444';
    // Buyuk harf ve bosluk farki da ayni kisi sayilir
    await as('postgres', null, `insert into auth.users (id, email) values ($1, '  AYSE@Example.com ')`, [B2]);
    const r = await as<{ trial_left: number }>('postgres', null, `select extract(epoch from (trial_ends_at - now()))::int as trial_left from public.profiles where id = $1`, [B2]);
    expect(r.rows[0].trial_left).toBeLessThanOrEqual(1);
  });

  it('e-posta acik metin olarak saklanmaz', async () => {
    const r = await as<{ email_hash: string }>('postgres', null, 'select email_hash from public.trial_ledger');
    for (const row of r.rows) {
      expect(row.email_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.email_hash).not.toContain('@');
    }
  });
});
