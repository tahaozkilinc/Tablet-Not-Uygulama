-- Hatt: referans (davet) kodlari.
--
-- Amac: YouTuber / icerik ureticilere ozel kodlar verip, kimin uzerinden kac
-- kayit ve kac Pro abonelik geldigini olcmek. Odeme henuz kapali olsa bile kod
-- BUGUNDEN toplanir; boylece ileride odeme acilinca gecmise donuk atif yapilir.
--
-- Guvenlik ilkeleri (profiles tablosundaki abonelik alanlariyla ayni mantik):
-- * referral_codes tablosunu istemciler HIC goremez (politika yok). Kodlari
--   yalnizca sahip (service_role / SQL editor) ekler.
-- * profiles.referral_code istemciden DOGRUDAN yazilamaz: sutun yetkisi
--   verilmez. Yalnizca asagidaki guvenlik-tanimli (security definer) fonksiyon
--   ve kayit tetikleyicisi yazar.
-- * Kod kullaniciya bir kez baglanir (tek sefer); sonradan degistirilemez.
-- * Kod bicimi hem istemcide hem burada ayni kurala uyar: A-Z 0-9, 3-24 karakter.

-- ---------------------------------------------------------------- kodlar
create table if not exists public.referral_codes (
  code text primary key check (code = upper(code) and code ~ '^[A-Z0-9]{3,24}$'),
  owner_name text not null check (char_length(owner_name) <= 120),
  note text check (char_length(note) <= 500),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.referral_codes is 'Referans/davet kodlari. Yalnizca sahip ekler; istemciler goremez.';

alter table public.referral_codes enable row level security;
alter table public.referral_codes force row level security;
revoke all on public.referral_codes from anon, authenticated;
-- Politika yok: istemciler bu tabloyu okuyamaz/yazamaz. Dogrulama
-- yalnizca asagidaki security-definer fonksiyonlar uzerinden yapilir.

-- ---------------------------------------------------------------- profil alanlari
alter table public.profiles
  add column if not exists referral_code text
    check (referral_code is null or referral_code ~ '^[A-Z0-9]{3,24}$'),
  add column if not exists referred_at timestamptz;

comment on column public.profiles.referral_code is 'Kullaniciyi getiren referans kodu. Yalnizca sunucu/fonksiyon yazar; tek sefer.';

-- referral_code sutunu istemciye YAZMA yetkisiyle verilmez. Mevcut yetkiyi
-- (full_name, ai_own, ai_provider) oldugu gibi birakiyoruz; burada bilerek
-- bir grant eklenmez.

create index if not exists profiles_referral_code_idx
  on public.profiles (referral_code) where referral_code is not null;

-- ---------------------------------------------------------------- kod kaydetme (RPC)
-- Oturum acmis kullanici kendi referans kodunu bir kez kaydeder.
-- Doner: 'ok' (kaydedildi), 'already' (zaten kodu var), 'invalid' (gecersiz/pasif kod).
create or replace function public.set_referral_code(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_current text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if v_code = '' or v_code !~ '^[A-Z0-9]{3,24}$' then
    return 'invalid';
  end if;
  if not exists (select 1 from public.referral_codes where code = v_code and active) then
    return 'invalid';
  end if;
  select referral_code into v_current from public.profiles where id = v_uid;
  if v_current is not null then
    return 'already';
  end if;
  update public.profiles
    set referral_code = v_code, referred_at = now()
    where id = v_uid and referral_code is null;
  return 'ok';
end;
$$;

revoke all on function public.set_referral_code(text) from public, anon;
grant execute on function public.set_referral_code(text) to authenticated;

-- ---------------------------------------------------------------- kayit tetikleyicisi
-- Mevcut handle_new_user'in TAMAMI korunur; yalnizca kayit sirasinda gelen
-- (dogrulanmis) referans kodu da profile yazilir.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_used boolean := false;
  v_ref text := upper(btrim(coalesce(new.raw_user_meta_data ->> 'referral_code', '')));
begin
  if new.email is not null and new.email <> '' then
    v_hash := encode(pg_catalog.sha256(pg_catalog.convert_to(lower(trim(new.email)), 'UTF8')), 'hex');
    select exists (select 1 from public.trial_ledger where email_hash = v_hash) into v_used;
    if not v_used then
      insert into public.trial_ledger (email_hash) values (v_hash) on conflict do nothing;
    end if;
  end if;

  -- Referans kodu: bicim + etkin kod kontrolu. Gecersizse sessizce null.
  if v_ref = '' or v_ref !~ '^[A-Z0-9]{3,24}$'
     or not exists (select 1 from public.referral_codes where code = v_ref and active) then
    v_ref := null;
  end if;

  insert into public.profiles (id, full_name, avatar_url, trial_ends_at, referral_code, referred_at)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 100),
    left(new.raw_user_meta_data ->> 'avatar_url', 500),
    case when v_used then now() else now() + interval '30 days' end,
    v_ref,
    case when v_ref is null then null else now() end
  );
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------- sahibin raporu
-- Kod basina kac kayit ve kac etkin Pro geldigi. Yalnizca sahip (service_role)
-- calistirabilir; SQL editorunde "select * from public.referral_stats();".
create or replace function public.referral_stats()
returns table (code text, owner_name text, signups bigint, active_pro bigint)
language sql
security definer
set search_path = ''
as $$
  select rc.code, rc.owner_name,
         count(p.id) as signups,
         count(p.id) filter (where p.pro_expires_at is not null and p.pro_expires_at > now()) as active_pro
  from public.referral_codes rc
  left join public.profiles p on p.referral_code = rc.code
  group by rc.code, rc.owner_name
  order by active_pro desc, signups desc, rc.code;
$$;

revoke all on function public.referral_stats() from public, anon, authenticated;
grant execute on function public.referral_stats() to service_role;

-- ---------------------------------------------------------------- ornek kod ekleme
-- Sahip, her YouTuber icin boyle bir satir ekler (kod BUYUK harf olmali):
--   insert into public.referral_codes (code, owner_name, note)
--   values ('AHMET10', 'Ahmet (YouTube)', 'Ocak kampanyasi');
-- Pasiflestirmek icin: update public.referral_codes set active = false where code = 'AHMET10';
