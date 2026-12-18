-- Hatt: hesap silme TALEPLERI.
--
-- Uygulamanin icinde hesap silme dugmesi yoktur (urun karari). Google Play,
-- hesap acilabilen uygulamalarda kullanicinin silme talep edebilecegi bir web
-- sayfasi ister: public/legal/delete-account.html bu tabloya talep yazar.
-- Talepler aninda bir sey silmez; uygulama sahibi kimligi dogrular ve hesabi
-- Supabase panelinden (Authentication > Users) siler.
--
-- Herkes (oturumsuz) talep yazabilir ama hicbir talebi okuyamaz. Kotuye
-- kullanima karsi: e-posta basina gunde 3, toplamda saatte 100 talep.

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null
    check (length(email) between 5 and 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  reason text check (reason is null or length(reason) <= 1000),
  lang text not null default 'tr' check (lang in ('tr', 'en')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);

comment on table public.account_deletion_requests is
  'Hesap silme talepleri (web sayfasindan). Islenince handled_at doldurulur; hesap Authentication > Users bolumunden silinir.';

create index if not exists account_deletion_requests_email_time
  on public.account_deletion_requests (lower(email), created_at desc);

alter table public.account_deletion_requests enable row level security;
alter table public.account_deletion_requests force row level security;

revoke all on public.account_deletion_requests from anon, authenticated;
grant insert (email, reason, lang) on public.account_deletion_requests to anon, authenticated;

drop policy if exists deletion_requests_insert on public.account_deletion_requests;
create policy deletion_requests_insert on public.account_deletion_requests
  for insert to anon, authenticated
  with check (handled_at is null);

create or replace function public.hatt_deletion_request_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.email := lower(btrim(new.email));
  new.reason := nullif(btrim(coalesce(new.reason, '')), '');
  new.created_at := now();
  new.handled_at := null;
  if (select count(*) from public.account_deletion_requests
      where lower(email) = new.email and created_at > now() - interval '1 day') >= 3 then
    raise exception 'too many requests' using errcode = 'P0001';
  end if;
  if (select count(*) from public.account_deletion_requests
      where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too many requests' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.hatt_deletion_request_guard() from public, anon, authenticated;

drop trigger if exists hatt_deletion_request_guard on public.account_deletion_requests;
create trigger hatt_deletion_request_guard
  before insert on public.account_deletion_requests
  for each row execute function public.hatt_deletion_request_guard();

-- Saklama: talepler 1 yil tutulur (Gizlilik Politikasi, bolum 6).
create or replace function public.hatt_retention_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7;
  delete from public.content_reports where created_at < now() - interval '1 year';
  delete from public.account_deletion_requests where created_at < now() - interval '1 year';
$$;

revoke all on function public.hatt_retention_cleanup() from public, anon, authenticated;
