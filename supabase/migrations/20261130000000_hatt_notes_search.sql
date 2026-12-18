-- Hatt: notlarin bulutta saklanmasi (telefon, tablet ve web ayni notlari gorur)
-- ve yapay zekali arama.
--
-- Guvenlik ilkeleri:
-- * Satir duzeyi guvenlik (RLS) zorunlu: herkes yalnizca KENDI notlarini ve
--   arama parcalarini gorur, yazar, siler. Sunucu da kullanicinin kendi
--   oturumuyla calisir (service_role kullanmaz); RLS ona da uygulanir.
-- * Not kimligi kullanici kimligiyle birlikte birincil anahtardir: bir kullanici
--   baskasinin notunun uzerine yazamaz, sahipligi degistiremez.
-- * Eski bir surum yeni olanin uzerine yazilamaz (son yazan kazanir).
-- * Silinen not "mezar tasi" olarak kalir (diger cihazlar silindigini ogrensin);
--   icerigi hemen temizlenir. Hesap silinince her sey cascade ile silinir.

create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------- Turkce sadelestirme
-- Uygulamadaki fold() ile ayni: buyuk/kucuk, noktali/noktasiz I ve sapkali
-- harfler tek bicime iner ("İSTANBUL", "istanbul", "Istanbul" ayni).
create or replace function public.hatt_fold(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select pg_catalog.lower(pg_catalog.translate(coalesce(t, ''),
    'ÇĞİIÖŞÜÂÎÛçğıöşüâîûÉéÈèÁáÀàÄäÓóÒòÚúÙùÑñ',
    'cgiiosuaiucgiosuaiueeeeaaaaaaoooouuuunn'))
$$;

-- ---------------------------------------------------------------- notlar
create table public.notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  title text not null default '' check (char_length(title) <= 300),
  -- Notun tamami (kalem darbeleri, metin, gorevler). Liste icin cekilmez.
  body jsonb check (body is null or pg_column_size(body) <= 5000000),
  -- Aranabilir duz metin (baslik, ozet, metin, sorular, gorevler).
  search_text text not null default '' check (char_length(search_text) <= 200000),
  -- Istemcinin son degisiklik zamani (ms). Cakismada buyuk olan kazanir.
  client_updated_at bigint not null check (client_updated_at > 0),
  created_at bigint not null check (created_at > 0),
  deleted boolean not null default false,
  -- Sunucunun degisiklik zamani: diger cihazlar "bundan sonra ne degisti" diye sorar.
  server_updated_at timestamptz not null default now(),
  -- Arama parcalari en son ne zaman olusturuldu (server_updated_at'ten eskiyse yenilenir).
  indexed_at timestamptz,
  primary key (user_id, id)
);

comment on table public.notes is 'Kullanicinin notlari. Yalnizca sahibi okur ve yazar (RLS).';

create index notes_user_changes on public.notes (user_id, server_updated_at);

alter table public.notes enable row level security;
alter table public.notes force row level security;
revoke all on public.notes from anon, authenticated;
grant select on public.notes to authenticated;
-- user_id istemciden alinmaz: varsayilan deger (auth.uid()) kullanilir.
grant insert (id, title, body, search_text, client_updated_at, created_at, deleted) on public.notes to authenticated;
grant update (title, body, search_text, client_updated_at, created_at, deleted, indexed_at) on public.notes to authenticated;
grant delete on public.notes to authenticated;

create policy notes_select_own on public.notes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy notes_insert_own on public.notes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy notes_update_own on public.notes
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy notes_delete_own on public.notes
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.notes_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Eski surum yeni olanin uzerine yazilamaz: degisiklik sessizce atlanir,
    -- istemci bir sonraki esitlemede yeni surumu indirir.
    if new.client_updated_at < old.client_updated_at then
      return null;
    end if;
    new.user_id := old.user_id;
    new.id := old.id;
    if new.title is distinct from old.title
      or new.body is distinct from old.body
      or new.search_text is distinct from old.search_text
      or new.deleted is distinct from old.deleted
      or new.client_updated_at is distinct from old.client_updated_at then
      new.server_updated_at := pg_catalog.clock_timestamp();
    else
      new.server_updated_at := old.server_updated_at;
    end if;
  else
    new.server_updated_at := pg_catalog.clock_timestamp();
    new.indexed_at := null;
  end if;
  if new.deleted then
    -- Silinen notun icerigi tutulmaz; yalnizca "silindi" bilgisi kalir.
    new.title := '';
    new.body := null;
    new.search_text := '';
  end if;
  return new;
end;
$$;

create trigger notes_before_write before insert or update on public.notes
  for each row execute function public.notes_before_write();

-- ---------------------------------------------------------------- arama parcalari
create table public.note_chunks (
  user_id uuid not null default auth.uid(),
  note_id text not null,
  idx integer not null check (idx between 0 and 199),
  kind text not null default 'text' check (kind in ('title', 'question', 'tasks', 'decisions', 'text')),
  content text not null check (char_length(content) <= 2000),
  folded text generated always as (public.hatt_fold(content)) stored,
  tsv tsvector generated always as (to_tsvector('simple'::regconfig, public.hatt_fold(content))) stored,
  -- Anlamsal arama icin metin vektoru (1024 boyut). Yapay zeka saglayicisi
  -- ayarlanmamissa bos kalir; arama kelime eslesmesiyle calismaya devam eder.
  embedding extensions.vector(1024),
  primary key (user_id, note_id, idx),
  foreign key (user_id, note_id) references public.notes (user_id, id) on delete cascade
);

comment on table public.note_chunks is 'Notlarin aranabilir parcalari. Yalnizca sahibi okur ve yazar (RLS).';

create index note_chunks_tsv on public.note_chunks using gin (tsv);
create index note_chunks_trgm on public.note_chunks using gin (folded extensions.gin_trgm_ops);
-- Not: anlamsal arama kullanicinin kendi parcalari icinde tam taramayla yapilir
-- (RLS filtresiyle yaklasik dizin birlikte kullanilinca sonuc kacirabilir).
-- Kullanici basina parca sayisi cok buyurse HNSW dizini + iterative scan eklenebilir.

alter table public.note_chunks enable row level security;
alter table public.note_chunks force row level security;
revoke all on public.note_chunks from anon, authenticated;
grant select on public.note_chunks to authenticated;
grant insert (note_id, idx, kind, content, embedding) on public.note_chunks to authenticated;
grant update (kind, content, embedding) on public.note_chunks to authenticated;
grant delete on public.note_chunks to authenticated;

create policy chunks_select_own on public.note_chunks
  for select to authenticated using ((select auth.uid()) = user_id);
create policy chunks_insert_own on public.note_chunks
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy chunks_update_own on public.note_chunks
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy chunks_delete_own on public.note_chunks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- dizinleme yardimcilari
-- Hepsi "security invoker": cagiranin yetkisiyle calisir, RLS uygulanir.

-- Arama parcalari eskimis notlar.
create or replace function public.notes_to_index(max_count integer default 20)
returns table (id text, title text, body jsonb, deleted boolean, created_at bigint, client_updated_at bigint, server_updated_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select n.id, n.title, n.body, n.deleted, n.created_at, n.client_updated_at, n.server_updated_at
  from public.notes n
  where n.indexed_at is null or n.indexed_at < n.server_updated_at
  order by n.server_updated_at
  limit least(greatest(coalesce(max_count, 20), 1), 50)
$$;

-- Notun parcalarini tek islemde yeniler ve notu "dizinlendi" isaretler.
-- seen_at: not okunurken gorulen server_updated_at. Not bu arada degistiyse
-- isaret eski kalir ve bir sonraki dizinlemede yeniden islenir.
create or replace function public.replace_note_chunks(p_note_id text, p_chunks jsonb, p_seen_at timestamptz)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if jsonb_typeof(p_chunks) is distinct from 'array' or jsonb_array_length(p_chunks) > 200 then
    raise exception 'invalid chunks';
  end if;
  delete from public.note_chunks where note_id = p_note_id;
  insert into public.note_chunks (note_id, idx, kind, content, embedding)
  select p_note_id, (c ->> 'idx')::integer, c ->> 'kind', c ->> 'content',
    case when jsonb_typeof(c -> 'embedding') = 'array' then (c ->> 'embedding')::extensions.vector else null end
  from jsonb_array_elements(p_chunks) as c;
  update public.notes set indexed_at = p_seen_at where id = p_note_id;
end;
$$;

-- Anlamsal vektoru eksik parcalar (yapay zeka saglayicisi sonradan acildiysa).
create or replace function public.chunks_missing_embeddings(max_count integer default 64)
returns table (note_id text, idx integer, content text)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.note_id, c.idx, c.content
  from public.note_chunks c
  where c.embedding is null
  order by c.note_id, c.idx
  limit least(greatest(coalesce(max_count, 64), 1), 128)
$$;

create or replace function public.set_chunk_embeddings(p_items jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.note_chunks c
  set embedding = (i ->> 'embedding')::extensions.vector
  from jsonb_array_elements(p_items) as i
  where c.note_id = i ->> 'note_id' and c.idx = (i ->> 'idx')::integer
$$;

-- ---------------------------------------------------------------- arama
-- Uc sinyal birlestirilir (Reciprocal Rank Fusion):
--   1) Kelime: tam metin aramasi, ek almis kelimeler icin onek eslesmesi
--   2) Yaklasik: yazim farklari icin trigram benzerligi
--   3) Anlam: soru vektoru ile parca vektorlerinin yakinligi (varsa)
-- terms: sadelestirilmis sorgu kelimeleri (cagiran hazirlar; burada da temizlenir).
create or replace function public.search_notes(
  terms text[],
  q_embedding extensions.vector(1024) default null,
  match_count integer default 20,
  min_similarity double precision default 0.3
)
returns table (
  note_id text,
  title text,
  snippet text,
  kind text,
  score double precision,
  lexical boolean,
  semantic boolean,
  client_updated_at bigint
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_catalog
as $$
declare
  clean text[];
  q_text text;
  tsq_and tsquery;
  tsq_or tsquery;
begin
  select coalesce(array_agg(t), '{}') into clean
  from (
    select distinct hatt_fold(x) as t
    from unnest(coalesce(terms, '{}')) as x
    where hatt_fold(x) ~ '^[a-z0-9]{1,40}$'
    limit 10
  ) s;
  if cardinality(clean) = 0 and q_embedding is null then
    return;
  end if;
  q_text := array_to_string(clean, ' ');
  if cardinality(clean) > 0 then
    tsq_and := to_tsquery('simple', array_to_string(array(select t || ':*' from unnest(clean) t), ' & '));
    tsq_or := to_tsquery('simple', array_to_string(array(select t || ':*' from unnest(clean) t), ' | '));
  end if;
  perform set_config('pg_trgm.word_similarity_threshold', '0.5', true);

  return query
  with lex as (
    select c.note_id, c.idx, c.content, c.kind,
      (case when c.tsv @@ tsq_and then 1.0 else 0.0 end
        + ts_rank_cd(c.tsv, tsq_or)
        + word_similarity(q_text, c.folded))
      * (case c.kind when 'title' then 2.0 when 'question' then 1.3 when 'text' then 1.0 else 1.2 end) as s
    from note_chunks c
    join notes n on n.user_id = c.user_id and n.id = c.note_id and not n.deleted
    where q_text <> '' and (c.tsv @@ tsq_or or q_text <% c.folded)
    order by s desc
    limit 60
  ),
  sem_all as (
    select c.note_id, c.idx, c.content, c.kind, 1 - (c.embedding <=> q_embedding) as sim
    from note_chunks c
    join notes n on n.user_id = c.user_id and n.id = c.note_id and not n.deleted
    where q_embedding is not null and c.embedding is not null
    order by c.embedding <=> q_embedding
    limit 60
  ),
  sem as (
    -- Zayif ya da en iyiye gore cok uzak anlamsal eslesmeler atilir (gurultu olmasin).
    select * from (select a.*, max(a.sim) over () as top from sem_all a) x
    where x.sim >= min_similarity and x.sim >= x.top * 0.8
  ),
  rl as (select l.*, row_number() over (order by l.s desc) as r from lex l),
  rs as (select s.*, row_number() over (order by s.sim desc) as r from sem s),
  fused as (
    select coalesce(rl.note_id, rs.note_id) as f_note, coalesce(rl.idx, rs.idx) as f_idx,
      coalesce(rl.content, rs.content) as f_content, coalesce(rl.kind, rs.kind) as f_kind,
      coalesce(1.0 / (60 + rl.r), 0) + coalesce(0.9 / (60 + rs.r), 0) as f_score,
      rl.note_id is not null as f_lex, rs.note_id is not null as f_sem
    from rl full outer join rs on rl.note_id = rs.note_id and rl.idx = rs.idx
  ),
  per_note as (
    select distinct on (f.f_note) f.*,
      sum(f.f_score) over (partition by f.f_note) as total,
      bool_or(f.f_lex) over (partition by f.f_note) as any_lex,
      bool_or(f.f_sem) over (partition by f.f_note) as any_sem
    from fused f
    order by f.f_note, f.f_score desc
  )
  select p.f_note, n.title, p.f_content, p.f_kind,
    (p.f_score + 0.3 * (p.total - p.f_score))::double precision,
    p.any_lex, p.any_sem, n.client_updated_at
  from per_note p
  join notes n on n.id = p.f_note and not n.deleted
  order by 5 desc, n.client_updated_at desc
  limit least(greatest(coalesce(match_count, 20), 1), 50);
end;
$$;

revoke all on function public.notes_to_index(integer) from public, anon;
revoke all on function public.replace_note_chunks(text, jsonb, timestamptz) from public, anon;
revoke all on function public.chunks_missing_embeddings(integer) from public, anon;
revoke all on function public.set_chunk_embeddings(jsonb) from public, anon;
revoke all on function public.search_notes(text[], extensions.vector, integer, double precision) from public, anon;
grant execute on function public.notes_to_index(integer) to authenticated;
grant execute on function public.replace_note_chunks(text, jsonb, timestamptz) to authenticated;
grant execute on function public.chunks_missing_embeddings(integer) to authenticated;
grant execute on function public.set_chunk_embeddings(jsonb) to authenticated;
grant execute on function public.search_notes(text[], extensions.vector, integer, double precision) to authenticated;
