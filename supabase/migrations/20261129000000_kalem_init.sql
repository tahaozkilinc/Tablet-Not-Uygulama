-- Kalem: hesaplar, 1 aylik deneme ve abonelik durumu.
--
-- Guvenlik ilkeleri:
-- * Notlar sunucuya HIC gelmez; cihazda kalir. Burada sadece hesap ve abonelik bilgisi var.
-- * Satir duzeyi guvenlik (RLS) acik: herkes yalnizca KENDI profilini okuyabilir.
-- * Deneme ve abonelik tarihleri istemciden DEGISTIRILEMEZ (sutun yetkileri).
--   Bunlari sadece sunucu (service_role) yazar: RevenueCat'ten dogrulanmis bilgiyle.
-- * Ayni e-postayla hesap silip yeniden acarak tekrar deneme alinamaz (trial_ledger).

-- ---------------------------------------------------------------- profiller
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) <= 100),
  avatar_url text check (char_length(avatar_url) <= 500),
  created_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default (now() + interval '30 days'),
  pro_expires_at timestamptz,
  pro_product_id text,
  pro_store text,
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Kullanici profili ve abonelik durumu. Deneme/abonelik alanlarini yalnizca sunucu yazar.';

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

-- Varsayilan genis yetkileri kaldir, sadece gerekenleri ver.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- INSERT ve DELETE icin politika yok: istemci profil olusturamaz / silemez.
-- Profil, kayit olunca asagidaki tetikleyiciyle olusur; hesap silinince cascade ile silinir.

-- ---------------------------------------------------------------- deneme kaydi
-- Deneme kullanmis e-postalarin SHA-256 ozeti (e-postanin kendisi saklanmaz).
create table public.trial_ledger (
  email_hash text primary key,
  first_trial_at timestamptz not null default now()
);

alter table public.trial_ledger enable row level security;
alter table public.trial_ledger force row level security;
revoke all on public.trial_ledger from anon, authenticated;
-- Politika yok: istemciler bu tabloyu hic goremez.

-- ---------------------------------------------------------------- yeni kullanici
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_used boolean := false;
begin
  if new.email is not null and new.email <> '' then
    v_hash := encode(pg_catalog.sha256(pg_catalog.convert_to(lower(trim(new.email)), 'UTF8')), 'hex');
    select exists (select 1 from public.trial_ledger where email_hash = v_hash) into v_used;
    if not v_used then
      insert into public.trial_ledger (email_hash) values (v_hash) on conflict do nothing;
    end if;
  end if;

  insert into public.profiles (id, full_name, avatar_url, trial_ends_at)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 100),
    left(new.raw_user_meta_data ->> 'avatar_url', 500),
    case when v_used then now() else now() + interval '30 days' end
  );
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- updated_at otomatik
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
