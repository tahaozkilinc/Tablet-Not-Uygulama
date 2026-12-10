/**
 * Bulut notlari ve arama: Supabase goci gercek PostgreSQL uzerinde (PGlite,
 * pgvector ve pg_trgm eklentileriyle) Supabase rolleri taklit edilerek denenir.
 * - Bir kullanici baskasinin notunu goremez, degistiremez, silemez, aramada bulamaz.
 * - Eski surum yenisinin uzerine yazilamaz; silinen notun icerigi temizlenir.
 * - Arama Turkce harf, ek ve yazim farklarina dayanikli; anlamsal eslesme calisir.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { chunkNote, queryTerms } from '@/lib/searchCore';

const read = (f: string) => readFileSync(fileURLToPath(new URL(`../supabase/migrations/${f}`, import.meta.url)), 'utf8');
const INIT = read('20261129000000_hatt_init.sql');
const NOTES = read('20261130000000_hatt_notes_search.sql');
const GUEST = read('20261203000000_hatt_guest_limits.sql');
const GUEST_ID = '33333333-3333-4333-8333-333333333333';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

let db: PGlite;

async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec('reset role');
  if (uid !== 'postgres') {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, is_anonymous: uid === GUEST_ID })]);
    await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  }
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

/** 1024 boyutlu vektor: verilen eksenlerde agirlik, gerisi sifir. */
function vec(weights: Record<number, number>): string {
  const v = new Array(1024).fill(0);
  for (const [i, w] of Object.entries(weights)) v[Number(i)] = w;
  return `[${v.join(',')}]`;
}

async function putNote(uid: string, id: string, title: string, text: string, opts: { at?: number; embedAxis?: number; insights?: unknown[] } = {}) {
  const at = opts.at ?? Date.now();
  const note = { id, title, createdAt: at, updatedAt: at, analysis: { text, summary: '' }, insights: opts.insights ?? [], meeting: null };
  await as(uid, `insert into public.notes (id, title, body, search_text, client_updated_at, created_at) values ($1, $2, $3, $4, $5, $5)
    on conflict (user_id, id) do update set title = excluded.title, body = excluded.body, search_text = excluded.search_text, client_updated_at = excluded.client_updated_at`,
  [id, title, JSON.stringify(note), text, at]);
  const { rows } = await as<{ server_updated_at: string }>(uid, `select server_updated_at from public.notes where id = $1`, [id]);
  const chunks = chunkNote(note as never).map((c) => ({
    ...c,
    embedding: opts.embedAxis != null ? JSON.parse(vec({ [opts.embedAxis]: 1, 1000: 0.05 })) : null,
  }));
  await as(uid, `select public.replace_note_chunks($1, $2::jsonb, $3)`, [id, JSON.stringify(chunks), rows[0].server_updated_at]);
}

async function search(uid: string, q: string, embedding: string | null = null) {
  const { rows } = await as<{ note_id: string; title: string; snippet: string; lexical: boolean; semantic: boolean; score: number }>(
    uid,
    `select * from public.search_notes($1::text[], $2::extensions.vector, 20, 0.3)`,
    [queryTerms(q), embedding],
  );
  return rows;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { vector, pg_trgm } });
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
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    grant execute on function auth.uid() to anon, authenticated;
    grant execute on function auth.jwt() to anon, authenticated;
  `);
  await db.exec(INIT);
  await db.exec(NOTES);
  await db.exec(GUEST);
  await db.exec(`grant usage on schema extensions to anon, authenticated;`);
  await db.query(`insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com'), ($3, null)`, [A, B, GUEST_ID]);

  await putNote(A, 'n1', 'Bütçe toplantısı', 'Q1 bütçesi onaylandı.\nPazarlama harcamaları azaltılacak.', {
    embedAxis: 1,
    insights: [{ kind: 'question', text: 'KDV ne demek?', answer: 'Katma Değer Vergisi.', status: 'answered' }],
  });
  await putNote(A, 'n2', 'Satış planı', 'İstanbul bayileriyle Toplantısında fiyat konuşuldu.', { embedAxis: 2 });
  await putNote(A, 'n3', 'Kişisel', 'Hafta sonu bisiklet turu.', { embedAxis: 3 });
  // B'nin notu A'nin sorgusuna cok iyi uyar ama A asla gormemeli.
  await putNote(B, 'n1', 'Gizli bütçe raporu', 'Bütçe bütçe bütçe pazarlama.', { embedAxis: 1 });
});

afterAll(async () => {
  await db.close();
});

describe('notlar: sahiplik ve gizlilik', () => {
  it('kullanici yalnizca kendi notlarini ve parcalarini gorur', async () => {
    const a = await as<{ id: string; title: string }>(A, `select id, title from public.notes order by id`);
    expect(a.rows.map((r) => r.title)).toEqual(['Bütçe toplantısı', 'Satış planı', 'Kişisel']);
    const b = await as<{ title: string }>(B, `select title from public.notes`);
    expect(b.rows.map((r) => r.title)).toEqual(['Gizli bütçe raporu']);
    const chunksB = await as<{ c: number }>(B, `select count(*)::int as c from public.note_chunks where note_id = 'n2'`);
    expect(chunksB.rows[0].c).toBe(0);
  });
  it('ayni kimlikli not baska kullanicinin notunun uzerine yazilmaz', async () => {
    const { rows } = await as<{ user_id: string; title: string }>('postgres', `select user_id, title from public.notes where id = 'n1' order by title`);
    expect(rows).toEqual([
      { user_id: A, title: 'Bütçe toplantısı' },
      { user_id: B, title: 'Gizli bütçe raporu' },
    ]);
  });
  it('sahiplik istemciden belirlenemez ve degistirilemez', async () => {
    await expect(as(A, `insert into public.notes (user_id, id, client_updated_at, created_at) values ($1, 'x1', 1, 1)`, [B])).rejects.toThrow(/permission denied/);
    await expect(as(A, `update public.notes set user_id = $1 where id = 'n2'`, [B])).rejects.toThrow(/permission denied/);
  });
  it('baskasinin notunu degistiremez ve silemez', async () => {
    const u = await as(B, `update public.notes set title = 'ele gecirildi', client_updated_at = 9e15 where id = 'n2'`);
    expect(u.affectedRows).toBe(0);
    const d = await as(B, `delete from public.notes where id = 'n2'`);
    expect(d.affectedRows).toBe(0);
    const del = await as(B, `delete from public.note_chunks where note_id = 'n2'`);
    expect(del.affectedRows).toBe(0);
    const { rows } = await as<{ title: string }>(A, `select title from public.notes where id = 'n2'`);
    expect(rows[0].title).toBe('Satış planı');
  });
  it('giris yapmamis kullanici hicbir sey goremez ve arama yapamaz', async () => {
    await expect(as(null, `select * from public.notes`)).rejects.toThrow(/permission denied/);
    await expect(as(null, `select * from public.search_notes(array['butce'])`)).rejects.toThrow(/permission denied/);
  });
  it('gecersiz kimlik ve asiri buyuk not reddedilir', async () => {
    await expect(as(A, `insert into public.notes (id, client_updated_at, created_at) values ('../x', 1, 1)`)).rejects.toThrow(/check constraint/);
    await expect(as(A, `insert into public.notes (id, title, client_updated_at, created_at) values ('t1', repeat('a', 400), 1, 1)`)).rejects.toThrow(/check constraint/);
  });
});

describe('notlar: esitleme kurallari', () => {
  it('eski surum yenisinin uzerine yazilamaz', async () => {
    const before = await as<{ title: string; client_updated_at: string }>(A, `select title, client_updated_at from public.notes where id = 'n2'`);
    const r = await as(A, `update public.notes set title = 'eski surum', client_updated_at = 1 where id = 'n2'`);
    expect(r.affectedRows).toBe(0);
    const after = await as<{ title: string }>(A, `select title from public.notes where id = 'n2'`);
    expect(after.rows[0].title).toBe(before.rows[0].title);
  });
  it('degisiklik zamani yalnizca icerik degisince ilerler; dizinleme isareti ilerletmez', async () => {
    const t0 = (await as<{ s: string }>(A, `select server_updated_at as s from public.notes where id = 'n3'`)).rows[0].s;
    await as(A, `update public.notes set indexed_at = now() where id = 'n3'`);
    const t1 = (await as<{ s: string }>(A, `select server_updated_at as s from public.notes where id = 'n3'`)).rows[0].s;
    expect(String(t1)).toBe(String(t0));
    await as(A, `update public.notes set title = 'Kişisel notlar', client_updated_at = client_updated_at + 1 where id = 'n3'`);
    const t2 = (await as<{ s: string }>(A, `select server_updated_at as s from public.notes where id = 'n3'`)).rows[0].s;
    expect(new Date(t2).getTime()).toBeGreaterThan(new Date(t0).getTime());
  });
  it('degisen not yeniden dizinlenmek uzere isaretlenir', async () => {
    const { rows } = await as<{ id: string }>(A, `select id from public.notes_to_index(20)`);
    expect(rows.map((r) => r.id)).toEqual(['n3']);
  });
  it('silinen notun icerigi temizlenir, silindi bilgisi kalir, aramada cikmaz', async () => {
    await putNote(A, 'n9', 'Silinecek gizli konu', 'zeplin projesi', {});
    expect((await search(A, 'zeplin')).map((r) => r.note_id)).toEqual(['n9']);
    await as(A, `update public.notes set deleted = true, client_updated_at = client_updated_at + 1 where id = 'n9'`);
    const { rows } = await as<{ title: string; body: unknown; search_text: string; deleted: boolean }>(A, `select title, body, search_text, deleted from public.notes where id = 'n9'`);
    expect(rows[0]).toEqual({ title: '', body: null, search_text: '', deleted: true });
    expect(await search(A, 'zeplin')).toEqual([]);
  });
});

describe('notlar: uygulamanin esitleme sorgulari', () => {
  const fields = `title = $2, body = $3::jsonb, search_text = $4, client_updated_at = $5, created_at = $5, deleted = false`;
  it('var olan not kimlik degistirilmeden guncellenir; yoksa eklenir; ikinci ekleme cakisir', async () => {
    const at = Date.now() + 10_000;
    const u = await as<{ id: string }>(A, `update public.notes set ${fields} where id = $1 returning id`, ['n2', 'Satış planı v2', '{"v":2}', 'x', at]);
    expect(u.rows).toEqual([{ id: 'n2' }]);
    const none = await as(A, `update public.notes set ${fields} where id = $1 returning id`, ['yeni1', 'Yeni', '{"v":2}', 'x', at]);
    expect(none.rows).toEqual([]);
    await as(A, `insert into public.notes (id, title, body, search_text, client_updated_at, created_at, deleted) values ($1, $2, $3::jsonb, $4, $5, $5, false)`, ['yeni1', 'Yeni', '{"v":2}', 'x', at]);
    await expect(
      as(A, `insert into public.notes (id, title, body, search_text, client_updated_at, created_at, deleted) values ($1, $2, $3::jsonb, $4, $5, $5, false)`, ['yeni1', 'Yeni', '{"v":2}', 'x', at]),
    ).rejects.toThrow(/duplicate key/);
  });
  it('misafir (anonim) hesap buluta not yazamaz ve okuyamaz', async () => {
    await expect(as(GUEST_ID, `insert into public.notes (id, client_updated_at, created_at) values ('g1', 1, 1)`)).rejects.toThrow(/row-level security/);
    expect((await as(GUEST_ID, `select id from public.notes`)).rows).toEqual([]);
  });
  it('kimligi de guncellemeye calisan toplu yazma (upsert) reddedilir; uygulama bu yuzden once gunceller', async () => {
    await expect(
      as(A, `insert into public.notes (id, title, client_updated_at, created_at) values ('n2', 'x', 9e12, 1) on conflict (user_id, id) do update set id = excluded.id, title = excluded.title`),
    ).rejects.toThrow(/permission denied/);
  });
  it('degisiklik listesi zaman ve kimlige gore sayfa sayfa okunur, yalnizca kendi notlari', async () => {
    const all = (await as<{ id: string; s: string }>(A, `select id, server_updated_at::text as s from public.notes order by server_updated_at, id`)).rows;
    const page = async (from: { s: string; id: string } | null) =>
      (
        await as<{ id: string; s: string }>(
          A,
          from
            ? `select id, server_updated_at::text as s from public.notes where server_updated_at > $1::timestamptz or (server_updated_at = $1::timestamptz and id > $2) order by server_updated_at, id limit 2`
            : `select id, server_updated_at::text as s from public.notes order by server_updated_at, id limit 2`,
          from ? [from.s, from.id] : [],
        )
      ).rows;
    const seen: string[] = [];
    let from: { s: string; id: string } | null = null;
    for (;;) {
      const rows = await page(from);
      seen.push(...rows.map((r) => r.id));
      if (rows.length < 2) break;
      from = rows[rows.length - 1];
    }
    expect(seen).toEqual(all.map((r) => r.id));
    expect((await as<{ c: number }>(B, `select count(*)::int as c from public.notes where id = 'yeni1'`)).rows[0].c).toBe(0);
  });
});

describe('arama', () => {
  it('Turkce harf yazmadan ve buyuk harfle bulur', async () => {
    expect((await search(A, 'butce'))[0].note_id).toBe('n1');
    expect((await search(A, 'ISTANBUL'))[0].note_id).toBe('n2');
  });
  it('ek almis kelimeyi koku ile bulur', async () => {
    expect((await search(A, 'toplanti')).map((r) => r.note_id)).toEqual(expect.arrayContaining(['n1', 'n2']));
    expect((await search(A, 'bayi'))[0].note_id).toBe('n2');
  });
  it('yazim farkina ragmen bulur', async () => {
    expect((await search(A, 'pazarlma'))[0]?.note_id).toBe('n1');
  });
  it('soru cevaplarinda arar ve eslesen parcayi dondurur', async () => {
    const r = await search(A, 'katma değer');
    expect(r[0].note_id).toBe('n1');
    expect(r[0].snippet).toContain('Katma Değer');
  });
  it('baska kullanicinin daha iyi eslesen notunu asla dondurmez', async () => {
    const r = await search(A, 'gizli bütçe raporu pazarlama');
    expect(r.every((x) => x.title !== 'Gizli bütçe raporu')).toBe(true);
    const rb = await search(B, 'satış planı istanbul');
    expect(rb).toEqual([]);
  });
  it('anlamca yakin notu kelime eslesmesi olmadan da bulur; zayif benzerlikleri atar', async () => {
    // Sorgu vektoru n2'ye (eksen 2) yakin, kelimeler hic gecmiyor.
    const r = await search(A, 'xyzqw', vec({ 2: 0.95, 1: 0.1 }));
    expect(r[0].note_id).toBe('n2');
    expect(r[0].semantic).toBe(true);
    expect(r[0].lexical).toBe(false);
    // n3 (eksen 3) ile benzerlik 0: listeye girmez.
    expect(r.map((x) => x.note_id)).not.toContain('n3');
  });
  it('hem kelime hem anlam eslesen not one gecer', async () => {
    const r = await search(A, 'bütçe', vec({ 1: 1 }));
    expect(r[0].note_id).toBe('n1');
    expect(r[0].lexical && r[0].semantic).toBe(true);
  });
  it('kotu niyetli arama kelimeleri temizlenir', async () => {
    const { rows } = await as<{ note_id: string }>(A, `select note_id from public.search_notes(array['butce'' | ''x', '!!', 'a:*&b'])`);
    expect(rows).toEqual([]);
  });
});

describe('hesap silme', () => {
  it('kullanici silinince notlari ve parcalari da silinir', async () => {
    await as('postgres', `delete from auth.users where id = $1`, [B]);
    const { rows } = await as<{ n: number; c: number }>('postgres', `select (select count(*)::int from public.notes where user_id = $1) as n, (select count(*)::int from public.note_chunks where user_id = $1) as c`, [B]);
    expect(rows[0]).toEqual({ n: 0, c: 0 });
  });
});
