-- Hatt: misafir denemesine saatlik kuresel tavan (ani kotuye kullanimi onler).
--
-- Misafir hesap olusturmak serbesttir (anonim giris) ve her yeni misafir kendi
-- omur boyu hakkini (3 soru, 25 okuma) bastan alir. Tek kuresel koruma gunluk
-- tavandi (guest_daily). Bu yalniz basina bir aciktir: betikle saniyede yuzlerce
-- anonim hesap acan biri, gunluk butun ucretsiz kotayi dakikalar icinde tuketip
-- hem Hatt'in ucretsiz yapay zeka butcesini bosaltabilir hem de o gun gelen
-- gercek misafirleri disarida birakabilir (hepsine "su an yogun" dondurur).
--
-- Cozum: gunluk tavana ek olarak SAATLIK kuresel bir tavan. Saatlik sinir gunluk
-- tavandan turetilir (~gunluk/6), boylece ani bir yuklenme gunluk butceyi bir
-- kerede degil ancak birkac saate yayarak tuketebilir. Tipik mesru misafir yuku
-- (gunluk tavanin esit dagilimi ~saatte 1/24) bu sinirin cok altindadir; yani
-- gercek kullanimi asla zorlastirmaz, yalnizca ani saldiriyi korler.
--
-- Not: bump_guest_usage'in IMZASI degismez; saatlik sinir fonksiyonun icinde
-- p_global'den hesaplanir. Boylece sunucuda (server/) hicbir degisiklik gerekmez
-- ve bu goc tek basina uygulandiginda korumayi hemen devreye sokar.

create table if not exists public.guest_hourly (
  hour timestamptz not null,
  kind text not null check (kind in ('analyze', 'answer')),
  count integer not null default 0,
  primary key (hour, kind)
);

comment on table public.guest_hourly is 'Butun misafirlerin saatlik toplam kullanimi (ani kotuye kullanima karsi). Yalnizca sunucu.';

alter table public.guest_hourly enable row level security;
alter table public.guest_hourly force row level security;
revoke all on public.guest_hourly from anon, authenticated;

-- Misafir kullanimini sayar. p_delta = -1: istek basarisiz oldu, hak geri verilir.
-- Donen deger: 'ok' | 'user_limit' (misafirin omur boyu hakki bitti)
--            | 'global_limit' (saatlik ya da gunluk kuresel tavan doldu -> "su an yogun").
-- Siralama kuresel -> kisisel: once saatlik, sonra gunluk, en son kisisel sayac
-- artirilir; bir ust sinir dolarsa o cagri icinde yapilmis artislar geri alinir.
create or replace function public.bump_guest_usage(p_user uuid, p_kind text, p_limit integer, p_global integer, p_delta integer default 1)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_hour timestamptz := date_trunc('hour', now() at time zone 'utc');
  -- Saatlik kuresel tavan: gunluk tavanin ~1/6'si (en az 1, en fazla gunluk kadar).
  v_hour_limit integer := least(greatest(p_global, 1), greatest(1, (p_global + 5) / 6));
  v integer;
begin
  if p_kind not in ('analyze', 'answer') then
    return 'user_limit';
  end if;
  if p_delta < 0 then
    update public.guest_usage set count = greatest(0, count - 1) where user_id = p_user and kind = p_kind;
    update public.guest_daily set count = greatest(0, count - 1) where day = v_day and kind = p_kind;
    update public.guest_hourly set count = greatest(0, count - 1) where hour = v_hour and kind = p_kind;
    return 'ok';
  end if;

  -- 1) Saatlik kuresel tavan.
  insert into public.guest_hourly as h (hour, kind, count) values (v_hour, p_kind, 1)
  on conflict (hour, kind) do update set count = h.count + 1 where h.count < v_hour_limit
  returning h.count into v;
  if v is null then
    return 'global_limit';
  end if;

  -- 2) Gunluk kuresel tavan.
  v := null;
  insert into public.guest_daily as d (day, kind, count) values (v_day, p_kind, 1)
  on conflict (day, kind) do update set count = d.count + 1 where d.count < p_global
  returning d.count into v;
  if v is null then
    update public.guest_hourly set count = greatest(0, count - 1) where hour = v_hour and kind = p_kind;
    return 'global_limit';
  end if;

  -- 3) Misafirin kendi omur boyu hakki.
  v := null;
  insert into public.guest_usage as g (user_id, kind, count) values (p_user, p_kind, 1)
  on conflict (user_id, kind) do update set count = g.count + 1 where g.count < p_limit
  returning g.count into v;
  if v is null then
    update public.guest_daily set count = greatest(0, count - 1) where day = v_day and kind = p_kind;
    update public.guest_hourly set count = greatest(0, count - 1) where hour = v_hour and kind = p_kind;
    return 'user_limit';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.bump_guest_usage(uuid, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.bump_guest_usage(uuid, text, integer, integer, integer) to service_role;

-- Saklama: saatlik misafir sayaclari 2 gun sonra silinir (digerleri eskisi gibi).
create or replace function public.hatt_retention_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7;
  delete from public.content_reports where created_at < now() - interval '1 year';
  delete from public.account_deletion_requests where created_at < now() - interval '1 year';
  delete from public.guest_daily where day < (now() at time zone 'utc')::date - 7;
  delete from public.guest_hourly where hour < now() - interval '2 days';
  delete from auth.users where is_anonymous and created_at < now() - interval '30 days';
$$;

revoke all on function public.hatt_retention_cleanup() from public, anon, authenticated;
