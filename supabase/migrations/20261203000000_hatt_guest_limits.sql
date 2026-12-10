-- Hatt: misafir (anonim) hesaplarin veritabaninda yapabilecekleri daraltilir.
--
-- Misafir yalnizca kisa bir deneme yapar (3 soru, sunucu uzerinden). Bulut
-- notlarina yazmasi, profilini degistirmesi ya da yapay zeka anahtari
-- saklamasi gerekmez; bunlara kapali olmasi kotuye kullanimi (cok sayida
-- anonim hesapla veritabanina yazma) onler. Uye olunca (hesap kalici olunca)
-- bu sinirlar kendiliginden kalkar, cunku oturum artik anonim degildir.

-- Bulut notlari: misafir okuyamaz, yazamaz.
drop policy if exists notes_no_guest on public.notes;
create policy notes_no_guest on public.notes
  as restrictive for all to authenticated
  using (not coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false))
  with check (not coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false));

drop policy if exists chunks_no_guest on public.note_chunks;
create policy chunks_no_guest on public.note_chunks
  as restrictive for all to authenticated
  using (not coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false))
  with check (not coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false));

-- Profil: misafir kendi profilini gorebilir (deneme hakki icin) ama degistiremez.
drop policy if exists profiles_update_no_guest on public.profiles;
create policy profiles_update_no_guest on public.profiles
  as restrictive for update to authenticated
  using (not coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false))
  with check (not coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false));

-- Kullanicinin kendi yapay zeka anahtari: misafir saklayamaz; okursa bos liste doner.
create or replace function public.get_ai_keys()
returns table(provider text, api_key text)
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
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return;
  end if;
  return query
    select split_part(s.name, ':', 3), s.decrypted_secret
    from vault.decrypted_secrets s
    where s.name like 'hatt_ai_key:' || v_uid::text || ':%';
end;
$$;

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
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'guests cannot store keys' using errcode = '42501';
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

revoke all on function public.get_ai_keys() from public, anon;
revoke all on function public.set_ai_key(text, text) from public, anon;
grant execute on function public.get_ai_keys() to authenticated;
grant execute on function public.set_ai_key(text, text) to authenticated;
