-- Hatt: kullanicinin kendi yapay zeka anahtarlari ve ucretsiz plan sayaci.
--
-- 1) Her kullanici kendi Gemini / Claude / ChatGPT anahtarini girer. Anahtar
--    hesaba SIFRELI olarak (Supabase Vault) kaydedilir; boylece baska cihazda
--    giris yapinca da gelir, ayni cihazi kullanan baska biri goremez.
--    Tabloya dogrudan erisim yoktur: yalnizca oturum sahibinin kendi
--    anahtarlarini okuyup yazan fonksiyonlar vardir.
-- 2) Ucretsiz plan (Hatt'in Gemini anahtari) icin kalici gunluk sayac. Sunucu
--    (Edge Function) birden cok kopyada calistigi icin sayac veritabanindadir.

-- ---------------------------------------------------------------- tercih

alter table public.profiles
  add column if not exists ai_own boolean not null default false,
  add column if not exists ai_provider text not null default 'gemini';

alter table public.profiles drop constraint if exists profiles_ai_provider_check;
alter table public.profiles
  add constraint profiles_ai_provider_check check (ai_provider in ('gemini', 'claude', 'openai'));

-- Kullanici yalnizca adini ve yapay zeka tercihini degistirebilir (plan alanlari sunucuda).
revoke update on public.profiles from authenticated;
grant update (full_name, ai_own, ai_provider) on public.profiles to authenticated;

-- ---------------------------------------------------------------- anahtarlar

create or replace function public.set_ai_key(p_provider text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_id uuid;
  v_key text := btrim(coalesce(p_key, ''));
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_provider not in ('gemini', 'claude', 'openai') then
    raise exception 'invalid provider' using errcode = '22023';
  end if;
  if length(v_key) > 512 or v_key ~ '[^\x21-\x7E]' then
    raise exception 'invalid key' using errcode = '22023';
  end if;
  v_name := 'hatt_ai_key:' || v_uid::text || ':' || p_provider;
  select id into v_id from vault.secrets where name = v_name;
  if v_key = '' then
    if v_id is not null then
      delete from vault.secrets where id = v_id;
    end if;
    return;
  end if;
  if v_id is null then
    perform vault.create_secret(v_key, v_name, 'Hatt: kullanicinin kendi yapay zeka anahtari');
  else
    perform vault.update_secret(v_id, v_key);
  end if;
end;
$$;

create or replace function public.get_ai_keys()
returns table (provider text, api_key text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  return query
    select split_part(s.name, ':', 3), s.decrypted_secret
    from vault.decrypted_secrets s
    where s.name like 'hatt_ai_key:' || v_uid::text || ':%';
end;
$$;

revoke all on function public.set_ai_key(text, text) from public, anon;
revoke all on function public.get_ai_keys() from public, anon;
grant execute on function public.set_ai_key(text, text) to authenticated;
grant execute on function public.get_ai_keys() to authenticated;

-- Hesap silinince anahtarlari da silinir.
create or replace function public.hatt_delete_user_secrets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where name like 'hatt_ai_key:' || old.id::text || ':%';
  return old;
end;
$$;

revoke all on function public.hatt_delete_user_secrets() from public, anon, authenticated;

drop trigger if exists hatt_delete_user_secrets on auth.users;
create trigger hatt_delete_user_secrets
  after delete on auth.users
  for each row execute function public.hatt_delete_user_secrets();

-- ---------------------------------------------------------------- gunluk sayac

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('analyze', 'answer')),
  count integer not null default 0,
  primary key (user_id, day, kind)
);

comment on table public.ai_usage is 'Ucretsiz plan gunluk kullanim sayaci. Yalnizca sunucu (service_role) yazar.';

alter table public.ai_usage enable row level security;
alter table public.ai_usage force row level security;
revoke all on public.ai_usage from anon, authenticated;

-- Sayaci atomik olarak artirir; sinir asildiysa artirmaz ve false doner.
create or replace function public.bump_ai_usage(p_user uuid, p_kind text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_kind not in ('analyze', 'answer') or p_limit < 1 then
    return false;
  end if;
  insert into public.ai_usage as u (user_id, day, kind, count)
  values (p_user, v_day, p_kind, 1)
  on conflict (user_id, day, kind) do update
    set count = u.count + 1
    where u.count < p_limit
  returning u.count into v_count;
  -- Eski gunlerin kayitlari ara sira temizlenir.
  if random() < 0.01 then
    delete from public.ai_usage where day < v_day - 7;
  end if;
  return v_count is not null;
end;
$$;

revoke all on function public.bump_ai_usage(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.bump_ai_usage(uuid, text, integer) to service_role;
